-- Private account-creation authorizations. No user, tenant, role or acceptance is created here.
CREATE TABLE production_onboarding (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE CHECK(email=lower(trim(email)) AND length(email) BETWEEN 3 AND 254),
  created_by TEXT NOT NULL REFERENCES user(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(julianday(expires_at)>julianday(created_at) AND julianday(expires_at)<=julianday(created_at)+30)
);
CREATE UNIQUE INDEX production_onboarding_open_email ON production_onboarding(email) WHERE revoked_at IS NULL;
CREATE INDEX production_onboarding_expiry ON production_onboarding(expires_at,id);
