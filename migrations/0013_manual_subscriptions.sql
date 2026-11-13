-- Manual billing only. No seed payments, plan price changes, cron or external services.
CREATE TABLE manual_plan_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  requested_by TEXT NOT NULL REFERENCES user(id),
  plan_id TEXT NOT NULL REFERENCES plans(id) CHECK(plan_id IN ('pro','empresa')),
  plan_name TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents > 0),
  months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 12),
  amount_cents INTEGER NOT NULL CHECK(amount_cents = unit_price_cents * months),
  currency TEXT NOT NULL DEFAULT 'PEN' CHECK(currency = 'PEN'),
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','payment_reported','approved','rejected')),
  idempotency_key TEXT NOT NULL,
  payment_method TEXT CHECK(payment_method IN ('yape','plin','transferencia')),
  payment_reference TEXT,
  reported_amount_cents INTEGER CHECK(reported_amount_cents > 0),
  payment_reported_at TEXT,
  reviewed_by TEXT REFERENCES user(id),
  review_note TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(tenant_id,idempotency_key),
  CHECK(status NOT IN ('payment_reported','approved') OR (payment_method IS NOT NULL AND payment_reference IS NOT NULL AND reported_amount_cents IS NOT NULL)),
  CHECK(status NOT IN ('approved','rejected') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND review_note IS NOT NULL))
);
CREATE INDEX manual_requests_tenant_idx ON manual_plan_requests(tenant_id,created_at DESC);
CREATE INDEX manual_requests_status_idx ON manual_plan_requests(status,created_at);
-- One pending request per tenant; retries/reports never provision paid access.
CREATE UNIQUE INDEX manual_requests_one_pending ON manual_plan_requests(tenant_id) WHERE status IN ('requested','payment_reported');
CREATE UNIQUE INDEX manual_payment_reference_once ON manual_plan_requests(payment_method,payment_reference COLLATE NOCASE) WHERE payment_reference IS NOT NULL AND status!='rejected';
CREATE TABLE manual_subscription_periods (
  id TEXT PRIMARY KEY REFERENCES manual_plan_requests(id),
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  plan_id TEXT NOT NULL REFERENCES plans(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK(ends_at > starts_at),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
  activated_by TEXT NOT NULL REFERENCES user(id),
  suspension_note TEXT,
  suspended_by TEXT REFERENCES user(id),
  suspended_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK(status != 'suspended' OR (suspension_note IS NOT NULL AND suspended_by IS NOT NULL AND suspended_at IS NOT NULL))
);
CREATE INDEX manual_periods_tenant_idx ON manual_subscription_periods(tenant_id,ends_at);
CREATE TRIGGER manual_period_guard BEFORE INSERT ON manual_subscription_periods BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM manual_plan_requests r JOIN user u ON u.id=NEW.activated_by WHERE r.id=NEW.id AND r.tenant_id=NEW.tenant_id AND r.plan_id=NEW.plan_id AND r.status='approved' AND r.reviewed_by=NEW.activated_by AND u.role='superadmin') THEN RAISE(ABORT,'MANUAL_APPROVAL_REQUIRED') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM manual_subscription_periods p WHERE p.tenant_id=NEW.tenant_id AND p.starts_at<NEW.ends_at AND p.ends_at>NEW.starts_at) THEN RAISE(ABORT,'MANUAL_PERIOD_OVERLAP') END;
  SELECT CASE WHEN julianday(NEW.starts_at)>julianday('now') AND NOT EXISTS(SELECT 1 FROM manual_subscription_periods p JOIN subscriptions s ON s.tenant_id=p.tenant_id AND s.plan_id=p.plan_id AND s.active=1 WHERE p.tenant_id=NEW.tenant_id AND p.plan_id=NEW.plan_id AND p.status='active' AND julianday(p.starts_at)<=julianday('now') AND julianday(p.ends_at)>julianday('now')) THEN RAISE(ABORT,'MANUAL_CURRENT_PERIOD_REQUIRED') END;
END;
CREATE TRIGGER manual_request_review_guard BEFORE UPDATE OF status ON manual_plan_requests WHEN NEW.status IN ('approved','rejected') BEGIN
  SELECT CASE WHEN OLD.status NOT IN ('requested','payment_reported') OR NOT EXISTS(SELECT 1 FROM user u WHERE u.id=NEW.reviewed_by AND u.role='superadmin') THEN RAISE(ABORT,'MANUAL_REVIEW_FORBIDDEN') END;
  SELECT CASE WHEN NEW.status='approved' AND (OLD.status!='payment_reported' OR NEW.reported_amount_cents!=NEW.amount_cents) THEN RAISE(ABORT,'MANUAL_PAYMENT_NOT_CONFIRMED') END;
END;
CREATE TRIGGER manual_request_snapshot_immutable BEFORE UPDATE OF tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,currency,idempotency_key ON manual_plan_requests BEGIN
  SELECT RAISE(ABORT,'MANUAL_SNAPSHOT_IMMUTABLE');
END;
CREATE TRIGGER manual_payment_report_guard BEFORE UPDATE OF status ON manual_plan_requests WHEN NEW.status='payment_reported' BEGIN
  SELECT CASE WHEN OLD.status!='requested' THEN RAISE(ABORT,'MANUAL_PAYMENT_STATE_CHANGED') END;
END;
CREATE TRIGGER manual_period_suspension_guard BEFORE UPDATE OF status ON manual_subscription_periods WHEN NEW.status='suspended' BEGIN
  SELECT CASE WHEN OLD.status!='active' OR NOT EXISTS(SELECT 1 FROM user u WHERE u.id=NEW.suspended_by AND u.role='superadmin') THEN RAISE(ABORT,'MANUAL_SUSPENSION_STATE_CHANGED') END;
END;
CREATE TRIGGER manual_period_immutable BEFORE UPDATE OF id,tenant_id,plan_id,starts_at,ends_at,activated_by ON manual_subscription_periods BEGIN
  SELECT RAISE(ABORT,'MANUAL_PERIOD_IMMUTABLE');
END;
-- Expiry/suspension are checked by effectiveManualSubscription in authenticated
-- access and public shipment validation. No alteration of quota triggers/history.
