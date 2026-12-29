-- WatchParty upgrade: limit on failed logins.
-- For an EXISTING watchparty database that was created before this change.
-- Safe to run more than once: the table is only created if it is missing.
-- Run it in phpMyAdmin (SQL tab). Until it has been run, logging in fails with an
-- error. Fresh installs don't need it: schema.sql already includes this table.

USE watchparty;

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username     VARCHAR(30) NOT NULL,
  ip_address   VARCHAR(45) NOT NULL,
  attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (attempt_id),
  KEY idx_login_attempts_user_ip (username, ip_address, attempted_at),
  KEY idx_login_attempts_ip (ip_address, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
