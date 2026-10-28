INSERT INTO plans(id,name,monthly_limit,price,max_users,features) VALUES
('gratis','Gratis',30,0,1,'[]'),
('pro','Pro',500,39,1,'["labels","exports","statistics"]'),
('empresa','Empresa',3000,79,10,'["labels","exports","statistics","collaborators"]');
INSERT INTO carriers(id,name,active) VALUES ('shalom','Shalom',1),('marvisur','Marvisur',1),('olva','Olva Courier',1);
INSERT INTO locations(id,department,province,district) VALUES ('demo-location','DEMO — departamento','DEMO — provincia','DEMO — distrito');
-- These are fictitious test records, not verified branches or carrier integrations.
INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,is_demo,source) VALUES
('demo-shalom','shalom','DEMO — agencia de prueba Shalom','demo-location','DEMO — departamento','DEMO — provincia','DEMO — distrito','Dirección ficticia para pruebas; no realizar envíos',1,'Datos ficticios de demostración RutaNova'),
('demo-marvisur','marvisur','DEMO — agencia de prueba Marvisur','demo-location','DEMO — departamento','DEMO — provincia','DEMO — distrito','Dirección ficticia para pruebas; no realizar envíos',1,'Datos ficticios de demostración RutaNova'),
('demo-olva','olva','DEMO — agencia de prueba Olva','demo-location','DEMO — departamento','DEMO — provincia','DEMO — distrito','Dirección ficticia para pruebas; no realizar envíos',1,'Datos ficticios de demostración RutaNova');
