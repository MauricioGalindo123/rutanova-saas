-- Also guard catalog association at the persistence boundary.
CREATE TRIGGER shipments_agency_insert BEFORE INSERT ON shipments BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=NEW.agency_id AND a.carrier_id=NEW.carrier_id AND a.active=1 AND c.active=1 AND a.department=NEW.department AND a.province=NEW.province AND a.district=NEW.district) THEN RAISE(ABORT,'INVALID_AGENCY') END;
END;
CREATE TRIGGER shipments_agency_update BEFORE UPDATE OF carrier_id,agency_id,department,province,district ON shipments BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=NEW.agency_id AND a.carrier_id=NEW.carrier_id AND a.active=1 AND c.active=1 AND a.department=NEW.department AND a.province=NEW.province AND a.district=NEW.district) THEN RAISE(ABORT,'INVALID_AGENCY') END;
END;
CREATE TRIGGER membership_limit_insert BEFORE INSERT ON memberships WHEN NEW.active=1 BEGIN
  SELECT CASE WHEN (SELECT COUNT(*) FROM memberships WHERE tenant_id=NEW.tenant_id AND active=1)>=(SELECT p.max_users FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id) THEN RAISE(ABORT,'USER_LIMIT_REACHED') END;
END;
CREATE TRIGGER membership_limit_update BEFORE UPDATE OF active ON memberships WHEN NEW.active=1 AND OLD.active=0 BEGIN
  SELECT CASE WHEN (SELECT COUNT(*) FROM memberships WHERE tenant_id=NEW.tenant_id AND active=1)>=(SELECT p.max_users FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=NEW.tenant_id) THEN RAISE(ABORT,'USER_LIMIT_REACHED') END;
END;
