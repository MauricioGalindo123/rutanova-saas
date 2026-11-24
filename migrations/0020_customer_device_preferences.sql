-- Optional, revocable device capability. No identity documents or lookup by phone alone.
CREATE TABLE customer_device_preferences (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL CHECK(length(token_hash)=64),
 phone_hash TEXT NOT NULL CHECK(length(phone_hash)=64),
 preferences_json TEXT NOT NULL CHECK(json_valid(preferences_json)),
 consent_version TEXT NOT NULL,
 consented_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(tenant_id,token_hash)
);
CREATE INDEX customer_device_preferences_expiry ON customer_device_preferences(expires_at,tenant_id);
