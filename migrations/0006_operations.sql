-- No existing tenant opts into deletion. An administrator must approve its policy explicitly.
ALTER TABLE tenants ADD COLUMN retention_enabled INTEGER NOT NULL DEFAULT 0 CHECK(retention_enabled IN (0,1));
ALTER TABLE tenants ADD COLUMN retention_approved_at TEXT;

CREATE TABLE maintenance_runs (
 run_key TEXT PRIMARY KEY, run_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('dry-run','delete')),
 status TEXT NOT NULL CHECK(status IN ('running','completed','failed')), attempts INTEGER NOT NULL DEFAULT 1,
 lease_expires_at TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT,
 scanned INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, error_code TEXT
);
CREATE INDEX maintenance_runs_started_idx ON maintenance_runs(started_at);

CREATE TABLE privacy_requests (
 id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, tenant_id TEXT NOT NULL REFERENCES tenants(id),
 type TEXT NOT NULL CHECK(type IN ('access','rectification','erasure','objection','information')),
 email TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', shipment_reference TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL, consent_version TEXT NOT NULL, accepted_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending_verification' CHECK(status IN ('pending_verification','in_progress','completed','rejected')),
 identity_verified_at TEXT, reviewed_by TEXT REFERENCES user(id), review_notes TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 CHECK(status NOT IN ('in_progress','completed') OR (identity_verified_at IS NOT NULL AND reviewed_by IS NOT NULL))
);
CREATE INDEX privacy_requests_tenant_created_idx ON privacy_requests(tenant_id,created_at DESC);
CREATE INDEX privacy_requests_tenant_status_idx ON privacy_requests(tenant_id,status,created_at DESC);
