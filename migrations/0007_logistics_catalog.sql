-- Additive catalogue provenance; existing IDs, shipments and snapshots remain untouched.
ALTER TABLE agencies ADD COLUMN external_provider TEXT;
ALTER TABLE agencies ADD COLUMN external_id TEXT;
ALTER TABLE agencies ADD COLUMN locality TEXT NOT NULL DEFAULT '';
ALTER TABLE agencies ADD COLUMN latitude REAL CHECK(latitude BETWEEN -90 AND 90);
ALTER TABLE agencies ADD COLUMN longitude REAL CHECK(longitude BETWEEN -180 AND 180);
ALTER TABLE agencies ADD COLUMN services TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(services));
ALTER TABLE agencies ADD COLUMN upstream_synced_at TEXT;
ALTER TABLE agencies ADD COLUMN synced_at TEXT;
CREATE UNIQUE INDEX agencies_external_idx ON agencies(external_provider,carrier_id,external_id) WHERE external_provider IS NOT NULL AND external_id IS NOT NULL;
CREATE TABLE catalog_sync_runs (
 id TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider='tracking-peru'), carrier_id TEXT NOT NULL REFERENCES carriers(id),
 status TEXT NOT NULL CHECK(status IN ('pending','running','retrying','completed','failed')),
 next_page INTEGER NOT NULL DEFAULT 1, total_pages INTEGER, expected_total INTEGER, received INTEGER NOT NULL DEFAULT 0,
 unique_count INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, error_code TEXT,
 lease_id TEXT, lease_until TEXT, next_attempt_at TEXT, source_version TEXT,
 started_at TEXT NOT NULL, completed_at TEXT, actor_id TEXT REFERENCES user(id),
 license_reference TEXT NOT NULL
);
CREATE UNIQUE INDEX catalog_sync_active_idx ON catalog_sync_runs(provider,carrier_id) WHERE status IN ('pending','running','retrying');
CREATE TABLE catalog_sync_items (
 run_id TEXT NOT NULL REFERENCES catalog_sync_runs(id) ON DELETE CASCADE,
 external_id TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload)),
 PRIMARY KEY(run_id,external_id)
);

CREATE TABLE catalog_provider_gate(provider TEXT PRIMARY KEY,next_request_at TEXT NOT NULL);
