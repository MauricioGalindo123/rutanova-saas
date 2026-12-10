-- Preserve the approximate hours shown at checkout; historical shipments remain unchanged.
ALTER TABLE shipments ADD COLUMN delivery_public_hours TEXT;
