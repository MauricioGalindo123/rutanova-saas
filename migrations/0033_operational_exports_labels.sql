CREATE TABLE tenant_shalom_export_defaults (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL CHECK (json_valid(settings_json)),
  updated_at TEXT NOT NULL
);

CREATE TABLE shipment_public_tracking (
  shipment_id TEXT PRIMARY KEY REFERENCES shipments(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  seed TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL
);

CREATE TRIGGER shipment_public_tracking_guide_corrected
AFTER UPDATE OF version ON shipment_tracking WHEN NEW.version <> OLD.version
BEGIN
  DELETE FROM shipment_public_tracking WHERE shipment_id=NEW.shipment_id AND tenant_id=NEW.tenant_id;
END;
