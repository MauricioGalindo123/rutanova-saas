-- Approved commercial prices; no payment processing, access activation or historical repricing.
ALTER TABLE plans ADD COLUMN annual_price_cents INTEGER CHECK(annual_price_cents IS NULL OR annual_price_cents>=0);
UPDATE plans SET price=0,annual_price_cents=0 WHERE id='gratis';
UPDATE plans SET price=45,annual_price_cents=46500 WHERE id='pro';
UPDATE plans SET price=79,annual_price_cents=79000 WHERE id='empresa';

-- The original amount=unit_price*months constraint and all historical snapshots stay intact.
-- For new commercial requests months=1 means one purchased unit (monthly/annual).
-- duration_months stores its actual calendar duration independently from monthly usage quotas.
ALTER TABLE manual_plan_requests ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'legacy' CHECK(billing_cycle IN ('legacy','monthly','annual'));
ALTER TABLE manual_plan_requests ADD COLUMN duration_months INTEGER CHECK(duration_months IN (1,12));
CREATE TRIGGER manual_commercial_terms_guard BEFORE INSERT ON manual_plan_requests WHEN NEW.billing_cycle!='legacy' BEGIN
  SELECT CASE WHEN NEW.months!=1 OR NEW.duration_months IS NULL OR NEW.duration_months!=CASE NEW.billing_cycle WHEN 'annual' THEN 12 ELSE 1 END THEN RAISE(ABORT,'MANUAL_COMMERCIAL_TERMS_INVALID') END;
END;
CREATE TRIGGER manual_commercial_terms_immutable BEFORE UPDATE OF billing_cycle,duration_months ON manual_plan_requests BEGIN
  SELECT RAISE(ABORT,'MANUAL_SNAPSHOT_IMMUTABLE');
END;
