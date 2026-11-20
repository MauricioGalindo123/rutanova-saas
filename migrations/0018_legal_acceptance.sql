CREATE TABLE legal_releases (
  version TEXT PRIMARY KEY CHECK(length(version)>0),
  digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64),
  documents_json TEXT NOT NULL CHECK(json_valid(documents_json)),
  operator_json TEXT NOT NULL CHECK(json_valid(operator_json)),
  created_at TEXT NOT NULL
);
CREATE TRIGGER legal_release_immutable BEFORE UPDATE ON legal_releases
BEGIN SELECT RAISE(ABORT,'Legal releases are immutable; publish a new version'); END;
CREATE TABLE legal_acceptances (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  release_digest TEXT NOT NULL REFERENCES legal_releases(digest),
  terms_accepted INTEGER NOT NULL CHECK(terms_accepted=1),
  dpa_accepted INTEGER NOT NULL CHECK(dpa_accepted=1),
  authority_confirmed INTEGER NOT NULL CHECK(authority_confirmed=1),
  accepted_at TEXT NOT NULL,
  UNIQUE(tenant_id,user_id,release_digest)
);
CREATE TRIGGER legal_acceptance_immutable BEFORE UPDATE ON legal_acceptances
BEGIN SELECT RAISE(ABORT,'Legal acceptances are immutable'); END;
CREATE INDEX legal_acceptances_tenant ON legal_acceptances(tenant_id,accepted_at);
