-- Independent, free pilot grants. This ledger is not a payment or an invoice.
-- Plan prices and the existing manual payment tables remain unchanged.
CREATE TABLE production_pilots (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK(ends_at > starts_at),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  granted_by TEXT NOT NULL REFERENCES user(id),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 300),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX production_pilots_active_expiry_idx ON production_pilots(active,ends_at);

-- Enforce the free pilot window atomically even if it expires during Turnstile.
CREATE TRIGGER production_pilot_shipments_guard BEFORE INSERT ON shipments BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM production_pilots p WHERE p.tenant_id=NEW.tenant_id AND p.active=1
   AND p.starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
   AND p.ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
 ) THEN RAISE(ABORT,'SUBSCRIPTION_INACTIVE') END;
END;
