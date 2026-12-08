-- New Pro offer only. Existing requests and subscription periods keep their snapshots.
UPDATE plans SET price=59,annual_price_cents=59000 WHERE id='pro';
