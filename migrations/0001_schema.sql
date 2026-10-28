PRAGMA foreign_keys = ON;
CREATE TABLE user (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, email_verified INTEGER NOT NULL DEFAULT 0, image TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','superadmin')));
CREATE TABLE session (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, token TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ip_address TEXT, user_agent TEXT, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE);
CREATE INDEX session_user_idx ON session(user_id);
CREATE TABLE account (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, provider_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, access_token TEXT, refresh_token TEXT, id_token TEXT, access_token_expires_at INTEGER, refresh_token_expires_at INTEGER, scope TEXT, password TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(provider_id,account_id));
CREATE INDEX account_user_idx ON account(user_id);
CREATE TABLE verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX verification_identifier_idx ON verification(identifier);
CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, ruc TEXT, sender_address TEXT NOT NULL DEFAULT '', legal_name TEXT NOT NULL DEFAULT '', logo_key TEXT, retention_days INTEGER NOT NULL DEFAULT 365 CHECK(retention_days BETWEEN 30 AND 1825), enabled_carriers TEXT NOT NULL DEFAULT '["shalom","marvisur","olva"]', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), terms_version TEXT NOT NULL DEFAULT '2026-10-28-draft', terms_accepted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE memberships (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), user_id TEXT NOT NULL UNIQUE REFERENCES user(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role IN ('admin','collaborator')), permissions TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)));
CREATE INDEX memberships_tenant_idx ON memberships(tenant_id);
CREATE TABLE plans (id TEXT PRIMARY KEY CHECK(id IN ('gratis','pro','empresa')), name TEXT NOT NULL, monthly_limit INTEGER NOT NULL CHECK(monthly_limit BETWEEN 1 AND 1000000), price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 100000), max_users INTEGER NOT NULL CHECK(max_users BETWEEN 1 AND 1000), features TEXT NOT NULL DEFAULT '[]');
CREATE TABLE subscriptions (tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), plan_id TEXT NOT NULL DEFAULT 'gratis' REFERENCES plans(id), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE carriers (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)));
CREATE TABLE locations (id TEXT PRIMARY KEY, department TEXT NOT NULL, province TEXT NOT NULL, district TEXT NOT NULL, UNIQUE(department,province,district));
CREATE TABLE agencies (id TEXT PRIMARY KEY, carrier_id TEXT NOT NULL REFERENCES carriers(id), name TEXT NOT NULL, location_id TEXT NOT NULL REFERENCES locations(id), department TEXT NOT NULL, province TEXT NOT NULL, district TEXT NOT NULL, address TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), is_demo INTEGER NOT NULL DEFAULT 0 CHECK(is_demo IN (0,1)), source TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX agencies_carrier_idx ON agencies(carrier_id,active);
CREATE TABLE shipments (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), reference TEXT NOT NULL UNIQUE, recipient_name TEXT NOT NULL, phone TEXT NOT NULL, document_type TEXT, document_number TEXT, department TEXT NOT NULL, province TEXT NOT NULL, district TEXT NOT NULL, carrier_id TEXT NOT NULL REFERENCES carriers(id), agency_id TEXT NOT NULL REFERENCES agencies(id), notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'recibido' CHECK(status IN ('recibido','preparacion','empaquetado','despachado','cancelado')), privacy_version TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(tenant_id,idempotency_key));
CREATE INDEX shipments_tenant_created_idx ON shipments(tenant_id,created_at DESC);
CREATE INDEX shipments_tenant_status_idx ON shipments(tenant_id,status);
CREATE TABLE monthly_usage (tenant_id TEXT NOT NULL REFERENCES tenants(id), month TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0 CHECK(used >= 0), PRIMARY KEY(tenant_id,month));
-- The check and increment execute in the same INSERT transaction. Deletion does not refund usage.
CREATE TRIGGER shipments_quota BEFORE INSERT ON shipments BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tenants t JOIN subscriptions s ON s.tenant_id=t.id WHERE t.id=NEW.tenant_id AND t.active=1 AND s.active=1) THEN RAISE(ABORT,'SUBSCRIPTION_INACTIVE') END;
  INSERT INTO monthly_usage(tenant_id,month,used) SELECT NEW.tenant_id,strftime('%Y-%m','now','-5 hours'),1 WHERE (SELECT p.monthly_limit FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id) >= 1
  ON CONFLICT(tenant_id,month) DO UPDATE SET used=used+1 WHERE used < (SELECT p.monthly_limit FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id);
  SELECT CASE WHEN changes()=0 THEN RAISE(ABORT,'MONTHLY_LIMIT_REACHED') END;
END;
CREATE TABLE audit_events (id TEXT PRIMARY KEY, tenant_id TEXT, actor_id TEXT, action TEXT NOT NULL, resource_id TEXT, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX audit_tenant_created_idx ON audit_events(tenant_id,created_at);
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX rate_limits_expiry_idx ON rate_limits(expires_at);
CREATE TABLE dev_mail (id TEXT PRIMARY KEY, recipient TEXT NOT NULL, url TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
