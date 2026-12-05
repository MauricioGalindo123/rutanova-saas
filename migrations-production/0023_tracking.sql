-- Additive preparation only. No provider calls, flags, existing budget resets or shipment status changes.
CREATE TABLE tracking_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL DEFAULT 1,
 monthlyRequests INTEGER NOT NULL DEFAULT 20000 CHECK(monthlyRequests BETWEEN 1 AND 20000),
 requestsPerMinute INTEGER NOT NULL DEFAULT 60 CHECK(requestsPerMinute BETWEEN 1 AND 60),
 globalActive INTEGER NOT NULL DEFAULT 240 CHECK(globalActive BETWEEN 1 AND 240),
 shalomActive INTEGER NOT NULL DEFAULT 80 CHECK(shalomActive BETWEEN 1 AND 80),
 tenantProActive INTEGER NOT NULL DEFAULT 10 CHECK(tenantProActive BETWEEN 1 AND 10),
 tenantProShalomActive INTEGER NOT NULL DEFAULT 3 CHECK(tenantProShalomActive BETWEEN 1 AND 3),
 tenantMonthlyActivations INTEGER NOT NULL DEFAULT 30 CHECK(tenantMonthlyActivations BETWEEN 1 AND 30),
 CHECK(shalomActive<=globalActive AND tenantProActive<=globalActive AND tenantProShalomActive<=shalomActive AND tenantProShalomActive<=tenantProActive)
);
INSERT INTO tracking_settings(id) VALUES(1);
CREATE TRIGGER tracking_settings_keep BEFORE DELETE ON tracking_settings BEGIN SELECT RAISE(ABORT,'TRACKING_SETTINGS_REQUIRED'); END;
CREATE TABLE shipment_tracking (
 id TEXT PRIMARY KEY, shipment_id TEXT NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
 tenant_id TEXT NOT NULL REFERENCES tenants(id), carrier_id TEXT NOT NULL CHECK(carrier_id IN ('shalom','marvisur','olva')),
 tracking_number TEXT NOT NULL CHECK(length(tracking_number) BETWEEN 1 AND 120), version INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL DEFAULT 'unknown' CHECK(status IN ('registered','at_origin','in_transit','at_destination','out_for_delivery','available_for_pickup','delivered','delayed','returning','returned','exception','unknown')),
 terminal INTEGER NOT NULL DEFAULT 0 CHECK(terminal IN (0,1)), delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered IN (0,1)),
 provider_occurred_at INTEGER NOT NULL DEFAULT 0, provider_seq INTEGER NOT NULL DEFAULT -1,
 public_token_hash TEXT UNIQUE, public_token_expires_at TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK(public_token_hash IS NULL OR length(public_token_hash)=64)
);
CREATE INDEX shipment_tracking_tenant ON shipment_tracking(tenant_id,shipment_id);
CREATE TRIGGER shipment_tracking_bound_insert BEFORE INSERT ON shipment_tracking BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM shipments s WHERE s.id=NEW.shipment_id AND s.tenant_id=NEW.tenant_id AND s.delivery_method='agency' AND s.carrier_id=NEW.carrier_id) THEN RAISE(ABORT,'TRACKING_SHIPMENT_MISMATCH') END;
END;
CREATE TRIGGER shipment_tracking_bound_update BEFORE UPDATE OF tenant_id,shipment_id,carrier_id ON shipment_tracking BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM shipments s WHERE s.id=NEW.shipment_id AND s.tenant_id=NEW.tenant_id AND s.delivery_method='agency' AND s.carrier_id=NEW.carrier_id) THEN RAISE(ABORT,'TRACKING_SHIPMENT_MISMATCH') END;
END;
CREATE TABLE tracking_subscriptions (
 id TEXT PRIMARY KEY, tracking_id TEXT NOT NULL REFERENCES shipment_tracking(id) ON DELETE CASCADE,
 tenant_id TEXT NOT NULL REFERENCES tenants(id), guide_version INTEGER NOT NULL, carrier_id TEXT NOT NULL,
 tracking_number TEXT NOT NULL, provider_subscription_id TEXT UNIQUE,
 state TEXT NOT NULL CHECK(state IN ('reserved','active','disabled_pending','failed_pending','terminal','expired')),
 reserved_slot INTEGER NOT NULL DEFAULT 1 CHECK(reserved_slot IN (0,1)),
 activation_month TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK((reserved_slot=0 AND state IN ('terminal','expired')) OR reserved_slot=1)
);
CREATE UNIQUE INDEX tracking_subscription_guide_reserved ON tracking_subscriptions(tracking_id) WHERE reserved_slot=1;
CREATE UNIQUE INDEX tracking_subscription_number_reserved ON tracking_subscriptions(carrier_id,tracking_number) WHERE reserved_slot=1;
CREATE INDEX tracking_subscription_tenant ON tracking_subscriptions(tenant_id,activation_month,reserved_slot);
CREATE TRIGGER tracking_subscription_reserve BEFORE INSERT ON tracking_subscriptions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM shipment_tracking g JOIN tenants t ON t.id=g.tenant_id JOIN subscriptions s ON s.tenant_id=t.id WHERE g.id=NEW.tracking_id AND g.tenant_id=NEW.tenant_id AND g.version=NEW.guide_version AND g.carrier_id=NEW.carrier_id AND g.tracking_number=NEW.tracking_number AND g.terminal=0 AND t.active=1 AND s.active=1 AND s.plan_id='pro') THEN RAISE(ABORT,'TRACKING_PRO_REQUIRED') END;
 SELECT CASE WHEN NEW.reserved_slot<>1 OR NEW.state<>'reserved' THEN RAISE(ABORT,'TRACKING_INVALID_RESERVATION') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1)>=(SELECT globalActive FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_GLOBAL_ACTIVE_LIMIT') END;
 SELECT CASE WHEN NEW.carrier_id='shalom' AND (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND carrier_id='shalom')>=(SELECT shalomActive FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_SHALOM_ACTIVE_LIMIT') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND tenant_id=NEW.tenant_id)>=(SELECT tenantProActive FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_TENANT_ACTIVE_LIMIT') END;
 SELECT CASE WHEN NEW.carrier_id='shalom' AND (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND tenant_id=NEW.tenant_id AND carrier_id='shalom')>=(SELECT tenantProShalomActive FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_TENANT_SHALOM_LIMIT') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_subscriptions WHERE tenant_id=NEW.tenant_id AND activation_month=NEW.activation_month)>=(SELECT tenantMonthlyActivations FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_MONTHLY_ACTIVATION_LIMIT') END;
END;
CREATE TRIGGER tracking_guide_reserved_identity BEFORE UPDATE OF carrier_id,tracking_number,version ON shipment_tracking
WHEN EXISTS(SELECT 1 FROM tracking_subscriptions WHERE tracking_id=OLD.id AND reserved_slot=1)
BEGIN SELECT RAISE(ABORT,'TRACKING_RECONCILIATION_REQUIRED'); END;
CREATE TABLE tracking_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT, tracking_id TEXT NOT NULL REFERENCES shipment_tracking(id) ON DELETE CASCADE,
 guide_version INTEGER NOT NULL, status TEXT NOT NULL, occurred_at TEXT NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('manual','provider')), dedup_key TEXT NOT NULL UNIQUE
);
CREATE INDEX tracking_history_page ON tracking_history(tracking_id,guide_version,occurred_at DESC,id DESC);
CREATE INDEX tracking_history_retention ON tracking_history(occurred_at);
CREATE TABLE tracking_webhook_events (
 event_id TEXT PRIMARY KEY, event_type TEXT NOT NULL, payload_hash TEXT NOT NULL,
 processing_key TEXT NOT NULL, received_at TEXT NOT NULL
);
CREATE INDEX tracking_webhook_received ON tracking_webhook_events(received_at DESC);
CREATE TABLE tracking_provider_attempts (
 id TEXT PRIMARY KEY, occurred_at INTEGER NOT NULL, month TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('query','subscribe','webhook','catalog'))
);
CREATE INDEX tracking_provider_attempt_window ON tracking_provider_attempts(occurred_at);
CREATE INDEX tracking_provider_attempt_month ON tracking_provider_attempts(month);
CREATE TRIGGER tracking_provider_attempt_guard BEFORE INSERT ON tracking_provider_attempts BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM tracking_provider_attempts WHERE month=NEW.month)>=(SELECT monthlyRequests FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_MONTHLY_REQUEST_LIMIT') END;
 SELECT CASE WHEN (SELECT count(*) FROM tracking_provider_attempts WHERE occurred_at>NEW.occurred_at-60000)>=(SELECT requestsPerMinute FROM tracking_settings WHERE id=1) THEN RAISE(ABORT,'TRACKING_MINUTE_REQUEST_LIMIT') END;
END;
-- Alerts are internal, contain no guide/customer data, and never change quotas.
CREATE TABLE tracking_alerts (metric TEXT NOT NULL, period TEXT NOT NULL, threshold INTEGER NOT NULL CHECK(threshold IN (50,75,90)), created_at TEXT NOT NULL, PRIMARY KEY(metric,period,threshold));
CREATE TRIGGER tracking_provider_attempt_alert AFTER INSERT ON tracking_provider_attempts BEGIN
 INSERT OR IGNORE INTO tracking_alerts(metric,period,threshold,created_at)
 SELECT 'monthly_requests',NEW.month,value,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM json_each('[50,75,90]') WHERE (SELECT count(*) FROM tracking_provider_attempts WHERE month=NEW.month)*100>=(SELECT monthlyRequests FROM tracking_settings WHERE id=1)*value;
END;
CREATE TRIGGER tracking_active_alert AFTER INSERT ON tracking_subscriptions BEGIN
 INSERT OR IGNORE INTO tracking_alerts(metric,period,threshold,created_at)
 SELECT 'global_active',NEW.activation_month,value,NEW.created_at FROM json_each('[50,75,90]') WHERE (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1)*100>=(SELECT globalActive FROM tracking_settings WHERE id=1)*value;
 INSERT OR IGNORE INTO tracking_alerts(metric,period,threshold,created_at)
 SELECT 'shalom_active',NEW.activation_month,value,NEW.created_at FROM json_each('[50,75,90]') WHERE (SELECT count(*) FROM tracking_subscriptions WHERE reserved_slot=1 AND carrier_id='shalom')*100>=(SELECT shalomActive FROM tracking_settings WHERE id=1)*value;
END;
