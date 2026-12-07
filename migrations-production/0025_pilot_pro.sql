-- Reuse the free pilot ledger. NULL preserves old Empresa/internal pilot behavior.
-- Development migrations did not seed this production-only ledger previously.
CREATE TABLE IF NOT EXISTS production_pilots (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK(ends_at > starts_at),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  granted_by TEXT NOT NULL REFERENCES user(id),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 300),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS production_pilots_active_expiry_idx ON production_pilots(active,ends_at);
ALTER TABLE production_pilots ADD COLUMN trial_plan_id TEXT CHECK(trial_plan_id IS NULL OR trial_plan_id='pro');
-- Enforce expiry atomically if a Pro trial expires while Turnstile is completed.
CREATE TRIGGER commercial_pro_pilot_shipments_guard BEFORE INSERT ON shipments
WHEN EXISTS(
 SELECT 1 FROM production_pilots p JOIN subscriptions s ON s.tenant_id=p.tenant_id
 WHERE p.tenant_id=NEW.tenant_id AND p.trial_plan_id='pro' AND s.plan_id='pro'
 AND (p.active!=1 OR p.starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') OR p.ends_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now'))
 AND NOT EXISTS(SELECT 1 FROM manual_subscription_periods m WHERE m.tenant_id=p.tenant_id AND m.status='active' AND m.starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') AND m.ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)
BEGIN SELECT RAISE(ABORT,'SUBSCRIPTION_INACTIVE'); END;
