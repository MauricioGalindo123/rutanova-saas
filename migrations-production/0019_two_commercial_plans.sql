-- Two plans for new contracts. Historical Empresa subscriptions and period
-- snapshots remain untouched; its original limits and access are preserved.
ALTER TABLE plans ADD COLUMN unlimited_shipments INTEGER NOT NULL DEFAULT 0 CHECK(unlimited_shipments IN (0,1));
ALTER TABLE plans ADD COLUMN commercially_available INTEGER NOT NULL DEFAULT 1 CHECK(commercially_available IN (0,1));
UPDATE plans SET commercially_available=0 WHERE id='empresa';
UPDATE plans SET monthly_limit=30,price=0,annual_price_cents=0,unlimited_shipments=0 WHERE id='gratis';
-- The old numeric monthly_limit is retained only for schema/history compatibility.
-- This explicit flag, rather than a large artificial limit, controls admission.
UPDATE plans SET price=45,annual_price_cents=46500,unlimited_shipments=1,max_users=max(max_users,10),features='["labels","exports","statistics","collaborators"]' WHERE id='pro';

-- Commercial registrations do not receive free pilot grants. The old
-- production-only beta trigger would reject every new commercial account and
-- an internal owner whose pilot expired. Runtime mode/access guards remain in
-- place; this migration is the explicit transition away from SQL pilot admission.
-- Recovery must use a compatible locked/verification Worker, not an open beta.
DROP TRIGGER IF EXISTS production_pilot_shipments_guard;

DROP TRIGGER shipments_quota;
-- Count only an inserted, valid row. Ignored duplicate/invalid INSERTs never run
-- this trigger. RAISE(ABORT) rolls back the new row and all its trigger effects.
CREATE TRIGGER shipments_quota AFTER INSERT ON shipments
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tenants t JOIN subscriptions s ON s.tenant_id=t.id WHERE t.id=NEW.tenant_id AND t.active=1 AND s.active=1) THEN RAISE(ABORT,'SUBSCRIPTION_INACTIVE') END;
 INSERT INTO monthly_usage(tenant_id,month,used) VALUES(NEW.tenant_id,strftime('%Y-%m','now','-5 hours'),1)
 ON CONFLICT(tenant_id,month) DO UPDATE SET used=used+1
 WHERE EXISTS(SELECT 1 FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id AND (p.unlimited_shipments=1 OR monthly_usage.used<p.monthly_limit));
 SELECT CASE WHEN changes()=0 THEN RAISE(ABORT,'MONTHLY_LIMIT_REACHED') END;
END;

-- Existing Empresa request snapshots can still be reviewed or retried. New
-- contracts must choose an offered plan, independent of the client UI.
CREATE TRIGGER manual_offered_plan_guard BEFORE INSERT ON manual_plan_requests
WHEN NOT EXISTS(SELECT 1 FROM plans p WHERE p.id=NEW.plan_id AND p.commercially_available=1)
BEGIN SELECT RAISE(ABORT,'PLAN_NOT_OFFERED'); END;
