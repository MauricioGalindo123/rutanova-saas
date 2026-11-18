-- Production-only reference seed. No fictitious locations, agencies, accounts or payments.
-- Existing plan identifiers, limits, prices and features are preserved.
INSERT INTO plans(id,name,monthly_limit,price,max_users,features) VALUES
('gratis','Gratis',30,0,1,'[]'),
('pro','Pro',500,39,1,'["labels","exports","statistics"]'),
('empresa','Empresa',3000,79,10,'["labels","exports","statistics","collaborators"]');
INSERT INTO carriers(id,name,active) VALUES ('shalom','Shalom',1),('marvisur','Marvisur',1);
