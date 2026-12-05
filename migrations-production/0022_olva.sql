-- Reference data only. Publication also requires OLVA_ENABLED=true and an authorized catalog.
-- Preserve the existing Olva carrier and every shipment/agency reference on upgrades.
INSERT OR IGNORE INTO carriers(id,name,active) VALUES ('olva','Olva Courier',1);
