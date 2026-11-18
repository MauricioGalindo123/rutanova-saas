-- Settings are scoped to the tenant. Empty JSON uses application defaults.
ALTER TABLE tenants ADD COLUMN fulfillment_settings TEXT NOT NULL DEFAULT '{}';
PRAGMA defer_foreign_keys = ON;
CREATE TABLE shipments_v2 (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), reference TEXT NOT NULL UNIQUE,
 recipient_name TEXT NOT NULL, phone TEXT NOT NULL, document_type TEXT, document_number TEXT,
 department TEXT NOT NULL, province TEXT NOT NULL, district TEXT NOT NULL,
 carrier_id TEXT REFERENCES carriers(id), agency_id TEXT REFERENCES agencies(id), notes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'recibido' CHECK(status IN ('recibido','preparacion','empaquetado','despachado','cancelado')),
 privacy_version TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 delivery_method TEXT NOT NULL DEFAULT 'agency' CHECK(delivery_method IN ('agency','delivery')),
 scheduled_date TEXT, delivery_zone_id TEXT, delivery_address TEXT, delivery_reference TEXT,
 delivery_fee_cents INTEGER CHECK(delivery_fee_cents IS NULL OR delivery_fee_cents>=0),
 CHECK((delivery_method='agency' AND carrier_id IS NOT NULL AND agency_id IS NOT NULL AND delivery_zone_id IS NULL AND delivery_address IS NULL)
 OR (delivery_method='delivery' AND carrier_id IS NULL AND agency_id IS NULL AND delivery_zone_id IS NOT NULL AND length(delivery_address)>=5)),
 UNIQUE(tenant_id,idempotency_key)
);
-- Historical rows are copied before quota triggers, preserving rows and monthly usage.
INSERT INTO shipments_v2(id,tenant_id,reference,recipient_name,phone,document_type,document_number,department,province,district,carrier_id,agency_id,notes,status,privacy_version,idempotency_key,request_hash,created_at,updated_at)
 SELECT id,tenant_id,reference,recipient_name,phone,document_type,document_number,department,province,district,carrier_id,agency_id,notes,status,privacy_version,idempotency_key,request_hash,created_at,updated_at FROM shipments;
DROP TABLE shipments;
ALTER TABLE shipments_v2 RENAME TO shipments;
CREATE INDEX shipments_tenant_created_idx ON shipments(tenant_id,created_at DESC);
CREATE INDEX shipments_tenant_status_idx ON shipments(tenant_id,status);
CREATE INDEX shipments_tenant_scheduled_idx ON shipments(tenant_id,scheduled_date,delivery_method);
CREATE TRIGGER shipments_quota BEFORE INSERT ON shipments BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tenants t JOIN subscriptions s ON s.tenant_id=t.id WHERE t.id=NEW.tenant_id AND t.active=1 AND s.active=1) THEN RAISE(ABORT,'SUBSCRIPTION_INACTIVE') END;
 INSERT INTO monthly_usage(tenant_id,month,used) SELECT NEW.tenant_id,strftime('%Y-%m','now','-5 hours'),1 WHERE (SELECT p.monthly_limit FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id)>=1
 ON CONFLICT(tenant_id,month) DO UPDATE SET used=used+1 WHERE used<(SELECT p.monthly_limit FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id);
 SELECT CASE WHEN changes()=0 THEN RAISE(ABORT,'MONTHLY_LIMIT_REACHED') END;
END;
CREATE TRIGGER shipments_agency_insert BEFORE INSERT ON shipments WHEN NEW.delivery_method='agency' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=NEW.agency_id AND a.carrier_id=NEW.carrier_id AND a.active=1 AND c.active=1 AND a.department=NEW.department AND a.province=NEW.province AND a.district=NEW.district) THEN RAISE(ABORT,'INVALID_AGENCY') END;
END;
CREATE TRIGGER shipments_agency_update BEFORE UPDATE OF delivery_method,carrier_id,agency_id,department,province,district ON shipments WHEN NEW.delivery_method='agency' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=NEW.agency_id AND a.carrier_id=NEW.carrier_id AND a.active=1 AND c.active=1 AND a.department=NEW.department AND a.province=NEW.province AND a.district=NEW.district) THEN RAISE(ABORT,'INVALID_AGENCY') END;
END;
