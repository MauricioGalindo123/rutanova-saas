-- Resolve expired paid subscriptions without mutating historical plans, periods or usage.
CREATE VIEW commercial_subscription_plans AS
SELECT s.tenant_id,s.active,
  CASE WHEN s.active=1 AND s.plan_id<>'gratis'
    AND EXISTS (
      SELECT 1 FROM manual_subscription_periods p
      WHERE p.tenant_id=s.tenant_id AND p.plan_id=s.plan_id
        AND p.ends_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
    )
    AND NOT EXISTS (
      SELECT 1 FROM manual_subscription_periods p
      WHERE p.tenant_id=s.tenant_id AND p.plan_id=s.plan_id
        AND p.ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
    )
    THEN 'gratis' ELSE s.plan_id END AS plan_id
FROM subscriptions s;

-- The same effective plan is checked when a shipment is committed, including at the expiry boundary.
DROP TRIGGER shipments_quota;
CREATE TRIGGER shipments_quota AFTER INSERT ON shipments
BEGIN
  SELECT CASE WHEN NOT EXISTS(
    SELECT 1 FROM tenants t JOIN commercial_subscription_plans s ON s.tenant_id=t.id
    WHERE t.id=NEW.tenant_id AND t.active=1 AND s.active=1
      AND NOT EXISTS (
        SELECT 1 FROM manual_subscription_periods m
        WHERE m.tenant_id=s.tenant_id AND m.plan_id=s.plan_id
          AND m.status='suspended' AND m.starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
          AND m.ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
      )
  ) THEN RAISE(ABORT,'SUBSCRIPTION_INACTIVE') END;
  INSERT INTO monthly_usage(tenant_id,month,used)
  VALUES(NEW.tenant_id,strftime('%Y-%m','now','-5 hours'),1)
  ON CONFLICT(tenant_id,month) DO UPDATE SET used=used+1
  WHERE EXISTS(
    SELECT 1 FROM commercial_subscription_plans s JOIN plans p ON p.id=s.plan_id
    WHERE s.tenant_id=NEW.tenant_id AND (p.unlimited_shipments=1 OR monthly_usage.used<p.monthly_limit)
  );
  SELECT CASE WHEN changes()=0 THEN RAISE(ABORT,'MONTHLY_LIMIT_REACHED') END;
END;

-- Direct verified payments use the existing immutable amount snapshot.
CREATE TRIGGER manual_verified_insert_guard BEFORE INSERT ON manual_plan_requests
WHEN NEW.status='approved'
BEGIN
  SELECT CASE WHEN NEW.plan_id<>'pro' OR NEW.billing_cycle NOT IN ('monthly','annual')
    OR NEW.requested_by<>NEW.reviewed_by OR NEW.reported_amount_cents IS NOT NEW.amount_cents
    OR NOT EXISTS(SELECT 1 FROM user u WHERE u.id=NEW.reviewed_by AND u.role='superadmin' AND u.email_verified=1)
    THEN RAISE(ABORT,'MANUAL_PAYMENT_NOT_CONFIRMED') END;
END;
