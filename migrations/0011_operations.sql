-- Additive operations, tenant public contacts, and reminder outbox. No existing migration is changed.
ALTER TABLE tenants ADD COLUMN public_email TEXT NOT NULL DEFAULT '';
ALTER TABLE tenants ADD COLUMN public_address_enabled INTEGER NOT NULL DEFAULT 0 CHECK(public_address_enabled IN(0,1));
ALTER TABLE tenants ADD COLUMN reminder_settings TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(reminder_settings));
ALTER TABLE shipments ADD COLUMN reminder_revision INTEGER NOT NULL DEFAULT 0;
CREATE TABLE reminder_refresh(shipment_id TEXT PRIMARY KEY REFERENCES shipments(id) ON DELETE CASCADE,tenant_id TEXT NOT NULL REFERENCES tenants(id),revision INTEGER NOT NULL,requested_at TEXT NOT NULL);
CREATE TABLE reminder_schedule(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenants(id),shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,kind TEXT NOT NULL,notify_at TEXT NOT NULL,target_at TEXT NOT NULL,revision INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE INDEX reminder_due_idx ON reminder_schedule(active,notify_at,id);
CREATE INDEX reminder_active_target_idx ON reminder_schedule(target_at) WHERE active=1;
CREATE INDEX reminder_shipment_active_idx ON reminder_schedule(shipment_id,active);
CREATE INDEX reminder_refresh_order_idx ON reminder_refresh(requested_at,shipment_id);
CREATE TABLE notifications(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenants(id),shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,kind TEXT NOT NULL,target_at TEXT NOT NULL,created_at TEXT NOT NULL,resolved_at TEXT);
CREATE INDEX notification_tenant_idx ON notifications(tenant_id,resolved_at,created_at);
CREATE INDEX notification_target_idx ON notifications(target_at) WHERE resolved_at IS NULL;
CREATE TABLE notification_reads(notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,read_at TEXT NOT NULL,PRIMARY KEY(notification_id,user_id));
CREATE TABLE reminder_job_gate(id INTEGER PRIMARY KEY CHECK(id=1),lease_token TEXT,lease_until INTEGER NOT NULL DEFAULT 0);
INSERT INTO reminder_job_gate(id) VALUES(1);
INSERT INTO reminder_refresh(shipment_id,tenant_id,revision,requested_at) SELECT id,tenant_id,reminder_revision,created_at FROM shipments WHERE status NOT IN('despachado','cancelado');
CREATE TRIGGER reminder_insert AFTER INSERT ON shipments BEGIN
 INSERT INTO reminder_refresh VALUES(NEW.id,NEW.tenant_id,NEW.reminder_revision,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER reminder_change AFTER UPDATE OF status,scheduled_date,delivery_method ON shipments WHEN OLD.status IS NOT NEW.status OR OLD.scheduled_date IS NOT NEW.scheduled_date OR OLD.delivery_method IS NOT NEW.delivery_method BEGIN
 UPDATE shipments SET reminder_revision=OLD.reminder_revision+1 WHERE id=NEW.id;
 UPDATE reminder_schedule SET active=0 WHERE shipment_id=NEW.id AND active=1;
 UPDATE notifications SET resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE shipment_id=NEW.id AND resolved_at IS NULL;
 INSERT INTO reminder_refresh VALUES(NEW.id,NEW.tenant_id,OLD.reminder_revision+1,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(shipment_id) DO UPDATE SET revision=excluded.revision,requested_at=excluded.requested_at;
END;
CREATE TRIGGER reminder_tenant_settings AFTER UPDATE OF fulfillment_settings,reminder_settings,active ON tenants WHEN OLD.fulfillment_settings IS NOT NEW.fulfillment_settings OR OLD.reminder_settings IS NOT NEW.reminder_settings OR OLD.active IS NOT NEW.active BEGIN
 UPDATE shipments SET reminder_revision=reminder_revision+1 WHERE tenant_id=NEW.id AND status NOT IN('despachado','cancelado');
 UPDATE reminder_schedule SET active=0 WHERE tenant_id=NEW.id AND active=1;
 UPDATE notifications SET resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE tenant_id=NEW.id AND resolved_at IS NULL;
 INSERT INTO reminder_refresh SELECT id,tenant_id,reminder_revision,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM shipments WHERE tenant_id=NEW.id AND status NOT IN('despachado','cancelado') ON CONFLICT(shipment_id) DO UPDATE SET revision=excluded.revision,requested_at=excluded.requested_at;
END;
