-- Authorized paid Basic transition: preserve the trial ledger and its immutable historical charges.
CREATE TABLE tracking_budget_transitions (
 id INTEGER PRIMARY KEY CHECK(id=1), transitioned_at TEXT NOT NULL,
 legacy_approval_id TEXT, legacy_max_requests INTEGER NOT NULL, legacy_used_requests INTEGER NOT NULL
);
INSERT INTO tracking_budget_transitions(id,transitioned_at,legacy_approval_id,legacy_max_requests,legacy_used_requests)
SELECT 1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),approval_id,max_requests,used_requests FROM tracking_direct_budget WHERE id=1;
CREATE TABLE tracking_operational_balances (
 id TEXT PRIMARY KEY, approval_hash TEXT NOT NULL, remaining INTEGER NOT NULL CHECK(remaining>0),
 checked_at INTEGER NOT NULL, month TEXT NOT NULL, reference TEXT NOT NULL
);
CREATE TRIGGER tracking_balance_immutable_update BEFORE UPDATE ON tracking_operational_balances BEGIN SELECT RAISE(ABORT,'TRACKING_BALANCE_REVIEW_REQUIRED'); END;
CREATE TRIGGER tracking_balance_immutable_delete BEFORE DELETE ON tracking_operational_balances BEGIN SELECT RAISE(ABORT,'TRACKING_BALANCE_REVIEW_REQUIRED'); END;
ALTER TABLE tracking_provider_attempts ADD COLUMN outcome TEXT NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending','success','rejected'));
ALTER TABLE tracking_provider_attempts ADD COLUMN approval_id TEXT;
ALTER TABLE tracking_provider_attempts ADD COLUMN approval_hash TEXT;
CREATE INDEX tracking_provider_billable_month ON tracking_provider_attempts(month,operation,outcome,occurred_at);
DROP TRIGGER tracking_provider_attempt_guard;
CREATE TRIGGER tracking_provider_attempt_guard BEFORE INSERT ON tracking_provider_attempts BEGIN
 SELECT CASE WHEN NEW.approval_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tracking_operational_balances b WHERE b.id=NEW.approval_id AND b.approval_hash=NEW.approval_hash AND b.month=NEW.month AND b.checked_at<=NEW.occurred_at) THEN RAISE(ABORT,'TRACKING_BALANCE_REVIEW_REQUIRED') END;
 SELECT CASE WHEN NEW.operation='query' AND (SELECT count(*) FROM tracking_provider_attempts WHERE month=NEW.month AND operation='query' AND outcome IN ('pending','success'))>=(SELECT monthlyRequests FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_MONTHLY_REQUEST_LIMIT') END;
 SELECT CASE WHEN NEW.operation='query' AND NEW.approval_id IS NOT NULL AND (SELECT count(*) FROM tracking_provider_attempts a JOIN tracking_operational_balances b ON b.id=NEW.approval_id WHERE a.month=NEW.month AND a.operation='query' AND a.outcome IN ('pending','success') AND a.occurred_at>=b.checked_at)>=(SELECT remaining FROM tracking_operational_balances WHERE id=NEW.approval_id) THEN RAISE(ABORT,'TRACKING_MONTHLY_REQUEST_LIMIT') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_provider_attempts WHERE occurred_at>NEW.occurred_at-60000)>=(SELECT requestsPerMinute FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_MINUTE_REQUEST_LIMIT') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM tracking_direct_gate WHERE id=1 AND cooldown_until>NEW.occurred_at) THEN RAISE(ABORT,'TRACKING_PROVIDER_COOLDOWN') END;
END;
DROP TRIGGER tracking_provider_attempt_alert;
CREATE TRIGGER tracking_provider_attempt_alert AFTER INSERT ON tracking_provider_attempts WHEN NEW.operation='query' BEGIN
 INSERT OR IGNORE INTO tracking_alerts(metric,period,threshold,created_at)
 SELECT 'monthly_requests',NEW.month,value,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM json_each('[50,75,90]') WHERE (SELECT count(*) FROM tracking_provider_attempts WHERE month=NEW.month AND operation='query' AND outcome IN ('pending','success'))*100>=(SELECT monthlyRequests FROM tracking_settings WHERE id=1)*value;
END;
ALTER TABLE tracking_subscriptions ADD COLUMN ended_reason TEXT;
ALTER TABLE tracking_subscriptions ADD COLUMN activation_charged INTEGER NOT NULL DEFAULT 1 CHECK(activation_charged IN (0,1));
CREATE TABLE tracking_tenant_overrides (
 tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), version INTEGER NOT NULL DEFAULT 1,
 max_active INTEGER NOT NULL CHECK(max_active BETWEEN 1 AND 240),
 max_shalom INTEGER NOT NULL CHECK(max_shalom BETWEEN 1 AND 80 AND max_shalom<=max_active),
 monthly_activations INTEGER NOT NULL CHECK(monthly_activations BETWEEN 1 AND 200),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), expires_at TEXT NOT NULL,
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 300), approved_by TEXT NOT NULL REFERENCES user(id), updated_at TEXT NOT NULL
);
DROP TRIGGER tracking_subscription_reserve;
CREATE TRIGGER tracking_subscription_reserve BEFORE INSERT ON tracking_subscriptions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM shipment_tracking g JOIN tenants t ON t.id=g.tenant_id JOIN subscriptions s ON s.tenant_id=t.id WHERE g.id=NEW.tracking_id AND g.tenant_id=NEW.tenant_id AND g.version=NEW.guide_version AND g.carrier_id=NEW.carrier_id AND g.tracking_number=NEW.tracking_number AND g.terminal=0 AND t.active=1 AND s.active=1 AND s.plan_id='pro') THEN RAISE(ABORT,'TRACKING_PRO_REQUIRED') END;
 SELECT CASE WHEN NEW.reserved_slot<>1 OR NEW.state<>'reserved' OR NEW.activation_charged<>1 THEN RAISE(ABORT,'TRACKING_INVALID_RESERVATION') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1)>=(SELECT globalActive FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_GLOBAL_ACTIVE_LIMIT') END;
 SELECT CASE WHEN NEW.carrier_id='shalom' AND (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND carrier_id='shalom')>=(SELECT shalomActive FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_SHALOM_ACTIVE_LIMIT') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM production_pilots p WHERE p.tenant_id=NEW.tenant_id AND p.trial_plan_id='pro' AND (p.active<>1 OR p.starts_at>NEW.created_at OR p.ends_at<=NEW.created_at) AND NOT EXISTS(SELECT 1 FROM manual_subscription_periods m WHERE m.tenant_id=p.tenant_id AND m.status='active' AND m.starts_at<=NEW.created_at AND m.ends_at>NEW.created_at)) THEN RAISE(ABORT,'TRACKING_PRO_REQUIRED') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND tenant_id=NEW.tenant_id)>=coalesce((SELECT min(o.max_active,c.globalActive) FROM tracking_tenant_overrides o JOIN production_pilots p ON p.tenant_id=o.tenant_id JOIN tracking_settings c ON c.id=1 WHERE o.tenant_id=NEW.tenant_id AND o.active=1 AND p.active=1 AND p.trial_plan_id='pro' AND p.starts_at<=NEW.created_at AND p.ends_at>NEW.created_at AND o.expires_at>NEW.created_at),(SELECT tenantProActive FROM tracking_settings WHERE id=1)) THEN RAISE(ABORT,'TRACKING_TENANT_ACTIVE_LIMIT') END;
 SELECT CASE WHEN NEW.carrier_id='shalom' AND (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND tenant_id=NEW.tenant_id AND carrier_id='shalom')>=coalesce((SELECT min(o.max_shalom,c.shalomActive,c.globalActive) FROM tracking_tenant_overrides o JOIN production_pilots p ON p.tenant_id=o.tenant_id JOIN tracking_settings c ON c.id=1 WHERE o.tenant_id=NEW.tenant_id AND o.active=1 AND p.active=1 AND p.trial_plan_id='pro' AND p.starts_at<=NEW.created_at AND p.ends_at>NEW.created_at AND o.expires_at>NEW.created_at),(SELECT tenantProShalomActive FROM tracking_settings WHERE id=1)) THEN RAISE(ABORT,'TRACKING_TENANT_SHALOM_LIMIT') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_subscriptions WHERE tenant_id=NEW.tenant_id AND activation_month=NEW.activation_month AND activation_charged=1)>=coalesce((SELECT o.monthly_activations FROM tracking_tenant_overrides o JOIN production_pilots p ON p.tenant_id=o.tenant_id WHERE o.tenant_id=NEW.tenant_id AND o.active=1 AND p.active=1 AND p.trial_plan_id='pro' AND p.starts_at<=NEW.created_at AND p.ends_at>NEW.created_at AND o.expires_at>NEW.created_at),(SELECT tenantMonthlyActivations FROM tracking_settings WHERE id=1)) THEN RAISE(ABORT,'TRACKING_MONTHLY_ACTIVATION_LIMIT') END;
END;
UPDATE tracking_settings SET monthlyRequests=min(monthlyRequests,4000),requestsPerMinute=min(requestsPerMinute,30),globalActive=min(globalActive,40),shalomActive=min(shalomActive,40),tenantProActive=min(tenantProActive,5),tenantMonthlyActivations=min(tenantMonthlyActivations,20),version=version+1 WHERE id=1;
