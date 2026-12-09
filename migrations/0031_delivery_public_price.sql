-- Existing amounts were private. Only new buyer-facing prices populate this snapshot.
ALTER TABLE shipments ADD COLUMN delivery_public_fee_cents INTEGER
  CHECK(delivery_public_fee_cents IS NULL OR delivery_public_fee_cents BETWEEN 0 AND 10000000);
