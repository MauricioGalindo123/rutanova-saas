-- Keep existing single-buyer capabilities valid and allow independent profiles on the same device.
ALTER TABLE customer_device_preferences ADD COLUMN device_hash TEXT CHECK(length(device_hash)=64);
CREATE UNIQUE INDEX customer_device_preferences_device_phone
ON customer_device_preferences(tenant_id,device_hash,phone_hash) WHERE device_hash IS NOT NULL;
