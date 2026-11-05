-- Additive hardening: preserve all shipment rows and existing monthly consumption.
ALTER TABLE shipments ADD COLUMN carrier_name_snapshot TEXT;
ALTER TABLE shipments ADD COLUMN agency_name_snapshot TEXT;
ALTER TABLE shipments ADD COLUMN agency_address_snapshot TEXT;
ALTER TABLE shipments ADD COLUMN submission_nonce TEXT;
ALTER TABLE shipments ADD COLUMN quota_month TEXT;
ALTER TABLE shipments ADD COLUMN spam_marked_at TEXT;
UPDATE shipments SET carrier_name_snapshot=(SELECT name FROM carriers WHERE id=shipments.carrier_id), agency_name_snapshot=(SELECT name FROM agencies WHERE id=shipments.agency_id), agency_address_snapshot=(SELECT address FROM agencies WHERE id=shipments.agency_id), quota_month=strftime('%Y-%m',created_at,'-5 hours');
CREATE UNIQUE INDEX shipments_submission_nonce_idx ON shipments(tenant_id,submission_nonce) WHERE submission_nonce IS NOT NULL;
CREATE INDEX agencies_destination_idx ON agencies(carrier_id,active,department,province,district,id);
CREATE TRIGGER shipments_snapshot_insert AFTER INSERT ON shipments BEGIN
 UPDATE shipments SET carrier_name_snapshot=(SELECT name FROM carriers WHERE id=NEW.carrier_id),agency_name_snapshot=(SELECT name FROM agencies WHERE id=NEW.agency_id),agency_address_snapshot=(SELECT address FROM agencies WHERE id=NEW.agency_id),quota_month=strftime('%Y-%m','now','-5 hours') WHERE id=NEW.id;
END;
CREATE TRIGGER shipments_snapshot_reassignment AFTER UPDATE OF carrier_id,agency_id ON shipments WHEN OLD.carrier_id IS NOT NEW.carrier_id OR OLD.agency_id IS NOT NEW.agency_id BEGIN
 UPDATE shipments SET carrier_name_snapshot=(SELECT name FROM carriers WHERE id=NEW.carrier_id),agency_name_snapshot=(SELECT name FROM agencies WHERE id=NEW.agency_id),agency_address_snapshot=(SELECT address FROM agencies WHERE id=NEW.agency_id) WHERE id=NEW.id;
END;
CREATE TABLE quota_adjustments (
 shipment_id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 actor_id TEXT NOT NULL REFERENCES user(id),
 month TEXT NOT NULL,
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 300),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX quota_adjustments_tenant_month_idx ON quota_adjustments(tenant_id,month);
CREATE TRIGGER quota_adjustments_guard BEFORE INSERT ON quota_adjustments BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM memberships m WHERE m.tenant_id=NEW.tenant_id AND m.user_id=NEW.actor_id AND m.role='admin' AND m.active=1) THEN RAISE(ABORT,'SPAM_REFUND_FORBIDDEN') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM shipments s WHERE s.id=NEW.shipment_id AND s.tenant_id=NEW.tenant_id AND s.status='recibido' AND s.spam_marked_at IS NULL AND s.quota_month=NEW.month AND NEW.month=strftime('%Y-%m','now','-5 hours') AND s.created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')) THEN RAISE(ABORT,'SPAM_REFUND_INELIGIBLE') END;
 SELECT CASE WHEN (SELECT count(*) FROM quota_adjustments WHERE tenant_id=NEW.tenant_id AND month=NEW.month)>=(SELECT max(1,cast(p.monthly_limit/10 AS INTEGER)) FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id) THEN RAISE(ABORT,'SPAM_REFUND_REVIEW_REQUIRED') END;
END;
CREATE TRIGGER quota_adjustments_apply AFTER INSERT ON quota_adjustments BEGIN
 UPDATE monthly_usage SET used=max(0,used-1) WHERE tenant_id=NEW.tenant_id AND month=NEW.month;
 UPDATE shipments SET status='cancelado',spam_marked_at=NEW.created_at,updated_at=NEW.created_at WHERE id=NEW.shipment_id AND tenant_id=NEW.tenant_id;
END;
