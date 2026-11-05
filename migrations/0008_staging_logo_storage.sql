-- Additive storage for the explicitly restricted, R2-free staging environment.
-- Normal production continues using R2; the adapter opts in only with STAGING_FILES_MODE=d1.
CREATE TABLE staging_logo_objects (
  object_key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL CHECK(content_type IN ('image/png','image/jpeg','image/webp')),
  byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 2097152),
  chunk_count INTEGER NOT NULL CHECK(chunk_count BETWEEN 1 AND 16),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE staging_logo_chunks (
  object_key TEXT NOT NULL REFERENCES staging_logo_objects(object_key) ON DELETE CASCADE,
  part INTEGER NOT NULL CHECK(part BETWEEN 0 AND 15),
  body BLOB NOT NULL CHECK(length(body) BETWEEN 1 AND 131072),
  PRIMARY KEY(object_key,part)
) WITHOUT ROWID;
