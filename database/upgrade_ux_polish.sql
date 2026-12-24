-- WatchParty upgrade: UX polish (6-character join codes + join-code guessing limit).
-- For an EXISTING watchparty database that was created before this change.
-- Safe to run more than once: the table is only created if it is missing, and the
-- two UPDATEs just set the same codes again.
-- Run it in phpMyAdmin (SQL tab). Fresh installs don't need it: schema.sql and
-- sample_data.sql already include all of this.

USE watchparty;

-- 1. One row per failed join-code attempt (10 failures per user per 10 minutes).
CREATE TABLE IF NOT EXISTS join_attempts (
  attempt_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NOT NULL,
  attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (attempt_id),
  KEY idx_join_attempts_user_time (user_id, attempted_at),
  CONSTRAINT fk_join_attempts_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. The demo groups' new 6-character join codes (matched by group name).
UPDATE watch_groups SET join_code = 'EA7Z8J' WHERE name = 'Friday Movie Night';
UPDATE watch_groups SET join_code = 'KHZ5RA' WHERE name = 'Apartment 4B';

-- Other groups keep their old 8-character codes, which the join form no longer
-- accepts. Their owners can click "New join code" on the group page to get a
-- 6-character one.
