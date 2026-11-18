-- Metadata-only, additive trial quota. No agency/catalogue rows or existing data are changed.
CREATE TABLE tracking_direct_budget (
 id INTEGER PRIMARY KEY CHECK(id=1),
 approval_id TEXT NOT NULL,
 approval_hash TEXT NOT NULL,
 approved_remaining INTEGER NOT NULL CHECK(approved_remaining>=1),
 balance_checked_at INTEGER NOT NULL,
 approval_reference TEXT NOT NULL,
 max_requests INTEGER NOT NULL CHECK(max_requests BETWEEN 1 AND 50),
 used_requests INTEGER NOT NULL DEFAULT 0 CHECK(used_requests BETWEEN 0 AND max_requests)
);
CREATE TABLE tracking_direct_gate (
 id INTEGER PRIMARY KEY CHECK(id=1),
 window_started_at INTEGER NOT NULL DEFAULT 0,
 window_used INTEGER NOT NULL DEFAULT 0 CHECK(window_used BETWEEN 0 AND 20),
 cooldown_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO tracking_direct_gate(id) VALUES(1);
CREATE TABLE tracking_direct_attempts (
 id TEXT PRIMARY KEY,
 approval_id TEXT NOT NULL,
 approval_hash TEXT NOT NULL,
 occurred_at INTEGER NOT NULL
);
CREATE TRIGGER tracking_direct_attempt_reserve BEFORE INSERT ON tracking_direct_attempts
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tracking_direct_budget WHERE id=1)
   THEN RAISE(ABORT,'DIRECT_BUDGET_UNCONFIRMED') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tracking_direct_budget WHERE id=1 AND approval_id=NEW.approval_id AND approval_hash=NEW.approval_hash)
   THEN RAISE(ABORT,'DIRECT_BUDGET_REVIEW_REQUIRED') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM tracking_direct_budget WHERE id=1 AND (NEW.occurred_at<balance_checked_at OR NEW.occurred_at-balance_checked_at>86400000))
   THEN RAISE(ABORT,'DIRECT_BUDGET_UNCONFIRMED') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM tracking_direct_budget WHERE id=1 AND used_requests>=max_requests)
   THEN RAISE(ABORT,'DIRECT_BUDGET_EXHAUSTED') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tracking_direct_gate WHERE id=1)
   THEN RAISE(ABORT,'DIRECT_BUDGET_UNCONFIRMED') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM tracking_direct_gate WHERE id=1 AND (cooldown_until>NEW.occurred_at OR NEW.occurred_at<window_started_at OR (SELECT count(*) FROM tracking_direct_attempts WHERE occurred_at>NEW.occurred_at-60000)>=20))
   THEN RAISE(ABORT,'DIRECT_RATE_LIMITED') END;
 UPDATE tracking_direct_budget SET used_requests=used_requests+1 WHERE id=1;
 UPDATE tracking_direct_gate SET
   window_used=CASE WHEN NEW.occurred_at-window_started_at>=60000 THEN 1 ELSE window_used+1 END,
   window_started_at=CASE WHEN NEW.occurred_at-window_started_at>=60000 THEN NEW.occurred_at ELSE window_started_at END
   WHERE id=1;
END;
