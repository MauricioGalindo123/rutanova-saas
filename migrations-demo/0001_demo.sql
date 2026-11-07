-- Exclusive schema for rutanova-demo-db. Never apply to staging/production SaaS databases.
PRAGMA foreign_keys=ON;
CREATE TABLE demo_meta(id INTEGER PRIMARY KEY CHECK(id=1),purpose TEXT NOT NULL CHECK(purpose='rutanova-invitation-demo-v1'));
INSERT INTO demo_meta VALUES(1,'rutanova-invitation-demo-v1');
CREATE TABLE demo_invites(
 id TEXT PRIMARY KEY CHECK(length(id)=64),
 tenant_id TEXT NOT NULL DEFAULT 'rutanova-demo' CHECK(tenant_id='rutanova-demo'),
 created_at INTEGER NOT NULL CHECK(created_at>=0),
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+86400000),
 revoked_at INTEGER,
 consumed_at INTEGER,
 session_hash TEXT UNIQUE CHECK(session_hash IS NULL OR length(session_hash)=64),
 used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 5),
 CHECK((consumed_at IS NULL AND session_hash IS NULL) OR (consumed_at IS NOT NULL AND session_hash IS NOT NULL))
);
CREATE TABLE demo_day_usage(day TEXT PRIMARY KEY,used INTEGER NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 20));
CREATE TABLE demo_limits(id TEXT PRIMARY KEY,count INTEGER NOT NULL CHECK(count>=1),expires_at INTEGER NOT NULL);
CREATE INDEX demo_limits_expiry_idx ON demo_limits(expires_at,id);
CREATE TABLE demo_shipments(
 id TEXT PRIMARY KEY,invite_id TEXT NOT NULL REFERENCES demo_invites(id),
 tenant_id TEXT NOT NULL DEFAULT 'rutanova-demo' CHECK(tenant_id='rutanova-demo'),
 reference TEXT NOT NULL UNIQUE,request_key TEXT NOT NULL,request_hash TEXT NOT NULL,
 nonce TEXT NOT NULL,profile_id TEXT NOT NULL CHECK(profile_id IN('demo-a','demo-b')),
 scheduled_date TEXT NOT NULL,created_at INTEGER NOT NULL,day TEXT NOT NULL,
 UNIQUE(invite_id,request_key),UNIQUE(invite_id,nonce)
);
CREATE INDEX demo_shipment_invite_idx ON demo_shipments(invite_id,created_at);
CREATE TRIGGER demo_shipment_quota BEFORE INSERT ON demo_shipments BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demo_invites i WHERE i.id=NEW.invite_id AND i.tenant_id=NEW.tenant_id AND i.revoked_at IS NULL AND i.consumed_at IS NOT NULL AND i.created_at<=NEW.created_at AND i.expires_at>NEW.created_at AND i.used<5) THEN RAISE(ABORT,'DEMO_INVITATION_UNAVAILABLE') END;
 SELECT CASE WHEN COALESCE((SELECT used FROM demo_day_usage WHERE day=NEW.day),0)>=20 THEN RAISE(ABORT,'DEMO_DAILY_LIMIT') END;
END;
CREATE TRIGGER demo_shipment_count AFTER INSERT ON demo_shipments BEGIN
 UPDATE demo_invites SET used=used+1 WHERE id=NEW.invite_id;
 INSERT INTO demo_day_usage(day,used) VALUES(NEW.day,1) ON CONFLICT(day) DO UPDATE SET used=used+1;
END;
