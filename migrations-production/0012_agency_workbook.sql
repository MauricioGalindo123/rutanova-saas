-- Additive source facts. Existing agencies/history retain their identifiers and snapshots.
ALTER TABLE agencies ADD COLUMN source_metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(source_metadata));
ALTER TABLE agencies ADD COLUMN source_published INTEGER CHECK(source_published IS NULL OR source_published IN(0,1));
ALTER TABLE agencies ADD COLUMN destination_suggested INTEGER CHECK(destination_suggested IS NULL OR destination_suggested IN(0,1));
ALTER TABLE agencies ADD COLUMN requires_review INTEGER CHECK(requires_review IS NULL OR requires_review IN(0,1));
