-- Business-supplied catalogues are independent of the global historical file.
-- No carrier permissions, verification claims or existing records are granted.
CREATE TABLE tenant_catalog_grants (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 permission_reference TEXT NOT NULL CHECK(length(permission_reference) BETWEEN 10 AND 500),
 storage_approved INTEGER NOT NULL CHECK(storage_approved=1),
 public_display_approved INTEGER NOT NULL CHECK(public_display_approved=1),
 declared_by TEXT NOT NULL REFERENCES user(id),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
 expires_on TEXT,
 created_at TEXT NOT NULL,
 revoked_at TEXT
);
CREATE INDEX tenant_catalog_grants_scope_idx ON tenant_catalog_grants(tenant_id,active,id);
CREATE TABLE tenant_catalog_state (
 tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
 revision INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE agencies ADD COLUMN catalog_tenant_id TEXT REFERENCES tenants(id);
ALTER TABLE agencies ADD COLUMN tenant_catalog_grant_id TEXT REFERENCES tenant_catalog_grants(id);
ALTER TABLE catalog_csv_imports ADD COLUMN tenant_id TEXT REFERENCES tenants(id);
CREATE INDEX agencies_tenant_carrier_idx ON agencies(catalog_tenant_id,carrier_id,active,department,province,district,id);
CREATE INDEX tenant_catalog_imports_scope_idx ON catalog_csv_imports(tenant_id,revision);
CREATE TABLE catalog_publication_runs (
 id TEXT PRIMARY KEY,digest TEXT NOT NULL UNIQUE,revision INTEGER NOT NULL,
 actor_id TEXT NOT NULL REFERENCES user(id),record_count INTEGER NOT NULL,
 active_count INTEGER NOT NULL,created_at TEXT NOT NULL
);
-- Preserve original source identifiers, independently within each business.
DROP INDEX agencies_external_idx;
CREATE UNIQUE INDEX agencies_external_idx ON agencies(external_provider,carrier_id,external_id,COALESCE(catalog_tenant_id,'')) WHERE external_provider IS NOT NULL AND external_id IS NOT NULL;
CREATE TRIGGER tenant_agency_scope_insert BEFORE INSERT ON agencies WHEN NEW.catalog_tenant_id IS NOT NULL OR NEW.external_provider='tenant-csv' BEGIN
 SELECT CASE WHEN NEW.catalog_tenant_id IS NULL OR NEW.external_provider IS NOT 'tenant-csv' OR NOT EXISTS(SELECT 1 FROM tenant_catalog_grants g WHERE g.id=NEW.tenant_catalog_grant_id AND g.tenant_id=NEW.catalog_tenant_id) THEN RAISE(ABORT,'TENANT_CATALOG_SCOPE_INVALID') END;
END;
CREATE TRIGGER tenant_agency_scope_update BEFORE UPDATE OF catalog_tenant_id,tenant_catalog_grant_id,external_provider ON agencies BEGIN
 SELECT CASE WHEN OLD.catalog_tenant_id IS NOT NEW.catalog_tenant_id THEN RAISE(ABORT,'TENANT_CATALOG_SCOPE_IMMUTABLE') END;
 SELECT CASE WHEN (NEW.catalog_tenant_id IS NOT NULL OR NEW.external_provider='tenant-csv') AND (NEW.catalog_tenant_id IS NULL OR NEW.external_provider IS NOT 'tenant-csv' OR NOT EXISTS(SELECT 1 FROM tenant_catalog_grants g WHERE g.id=NEW.tenant_catalog_grant_id AND g.tenant_id=NEW.catalog_tenant_id)) THEN RAISE(ABORT,'TENANT_CATALOG_SCOPE_INVALID') END;
END;
