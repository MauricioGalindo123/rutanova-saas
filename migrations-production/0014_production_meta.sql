-- Environment identity. Applied only to the independent production D1.
CREATE TABLE production_meta (
  id INTEGER PRIMARY KEY CHECK(id=1),
  purpose TEXT NOT NULL CHECK(purpose='rutanova-production-v1')
);
INSERT INTO production_meta(id,purpose) VALUES(1,'rutanova-production-v1');
