-- Additive only. No automatic purge, suspension, email or change to an existing tenant.
ALTER TABLE privacy_requests ADD COLUMN assigned_to TEXT REFERENCES user(id);
ALTER TABLE privacy_requests ADD COLUMN due_date TEXT;
ALTER TABLE privacy_requests ADD COLUMN deadline_confirmed_at TEXT;
ALTER TABLE privacy_requests ADD COLUMN deadline_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE privacy_requests ADD COLUMN response_at TEXT;
ALTER TABLE privacy_requests ADD COLUMN response_channel TEXT CHECK(response_channel IN ('email','postal','other'));
ALTER TABLE privacy_requests ADD COLUMN response_reference TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX privacy_requests_identity_tenant ON privacy_requests(id,tenant_id);
CREATE TABLE privacy_actions (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), request_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES user(id), kind TEXT NOT NULL CHECK(kind IN ('review','response')),
 status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL,
 FOREIGN KEY(request_id,tenant_id) REFERENCES privacy_requests(id,tenant_id)
);
CREATE INDEX privacy_actions_case ON privacy_actions(tenant_id,request_id,created_at);
CREATE TABLE account_closure_requests (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), reference TEXT NOT NULL UNIQUE,
 requested_by TEXT NOT NULL REFERENCES user(id), reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','in_review','suspended','cancelled')),
 authority_verified_at TEXT, export_disposition TEXT CHECK(export_disposition IN ('not_needed','delivered')),
 export_reference TEXT NOT NULL DEFAULT '', retention_decision TEXT NOT NULL DEFAULT '',
 backup_decision TEXT NOT NULL DEFAULT '', review_notes TEXT NOT NULL DEFAULT '',
 reviewed_by TEXT REFERENCES user(id), reviewed_at TEXT, suspended_at TEXT,
 last_operation_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX account_closure_one_open ON account_closure_requests(tenant_id) WHERE status IN ('requested','in_review');
CREATE INDEX account_closure_tenant ON account_closure_requests(tenant_id,created_at);
CREATE TABLE privacy_incidents (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), reference TEXT NOT NULL UNIQUE,
 reported_by TEXT NOT NULL REFERENCES user(id), summary TEXT NOT NULL,
 severity TEXT NOT NULL CHECK(severity IN ('low','medium','high','critical')),
 status TEXT NOT NULL DEFAULT 'reported' CHECK(status IN ('reported','reviewing','escalated','closed')),
 assigned_to TEXT REFERENCES user(id), detected_at TEXT NOT NULL, review_due_at TEXT NOT NULL,
 authority_notification TEXT NOT NULL DEFAULT 'pending' CHECK(authority_notification IN ('pending','required','not_required')),
 notification_reason TEXT NOT NULL DEFAULT '', communication_reference TEXT NOT NULL DEFAULT '',
 reviewed_by TEXT REFERENCES user(id), reviewed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX privacy_incidents_tenant ON privacy_incidents(tenant_id,created_at);
