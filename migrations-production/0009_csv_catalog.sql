-- Additive CSV provenance and import revision. No existing agency or shipment is removed.
ALTER TABLE agencies ADD COLUMN source_url TEXT;
ALTER TABLE agencies ADD COLUMN consulted_at TEXT;
ALTER TABLE agencies ADD COLUMN agency_reference TEXT NOT NULL DEFAULT '';
ALTER TABLE agencies ADD COLUMN catalog_verification TEXT NOT NULL DEFAULT 'legacy' CHECK(catalog_verification IN ('legacy','pendiente','verificada','descartada'));
ALTER TABLE agencies ADD COLUMN operational_status TEXT NOT NULL DEFAULT 'desconocido' CHECK(operational_status IN ('activa','cerrada','desconocido'));
ALTER TABLE agencies ADD COLUMN license_reference TEXT;
ALTER TABLE agencies ADD COLUMN identifier_origin TEXT;
ALTER TABLE agencies ADD COLUMN service_type TEXT;
ALTER TABLE agencies ADD COLUMN csv_notes TEXT NOT NULL DEFAULT '';
CREATE TABLE catalog_csv_state(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 0);
INSERT INTO catalog_csv_state(id,revision) VALUES(1,0);
CREATE TABLE catalog_csv_imports(
 id TEXT PRIMARY KEY,digest TEXT NOT NULL,is_demo INTEGER NOT NULL CHECK(is_demo IN(0,1)),
 revision INTEGER NOT NULL,actor_id TEXT NOT NULL REFERENCES user(id),
 record_count INTEGER NOT NULL,active_count INTEGER NOT NULL,
 license_references TEXT NOT NULL CHECK(json_valid(license_references)),
 created_at TEXT NOT NULL,UNIQUE(digest,is_demo)
);
CREATE INDEX catalog_csv_imports_created_idx ON catalog_csv_imports(created_at DESC);
