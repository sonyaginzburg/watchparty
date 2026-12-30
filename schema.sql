-- WatchParty database schema (Assignment 1)
-- Run this in phpMyAdmin (SQL tab or Import). Safe to re-run: it rebuilds the tables from scratch.

-- this is for reading he design 
CREATE DATABASE IF NOT EXISTS watchparty
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE watchparty;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS login_attempts, contact_messages, join_attempts, votes, group_title_services, group_titles, title_services, titles,
  streaming_services, genres, group_members, watch_groups, users;
SET FOREIGN_KEY_CHECKS = 1;

-- 1. users: login and account information. `role` is the site-wide admin / regular user marker.
CREATE TABLE users (
  user_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(30)  NOT NULL,
  email         VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('user','admin') NOT NULL DEFAULT 'user',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. watch_groups (user-entered). Named watch_groups because GROUPS is reserved in MySQL 8.
--    owner_id is who created the group. The site no longer reads it: all members are equal.
CREATE TABLE watch_groups (
  group_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(60)  NOT NULL,
  join_code  VARCHAR(12)  NOT NULL,
  owner_id   INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id),
  UNIQUE KEY uq_groups_join_code (join_code),
  CONSTRAINT fk_groups_owner FOREIGN KEY (owner_id)
    REFERENCES users (user_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. group_members: links users and groups (many-to-many). `role` is no longer used
--    (all members are equal): new rows keep the default, and old 'owner' values mean nothing.
CREATE TABLE group_members (
  group_id  INT UNSIGNED NOT NULL,
  user_id   INT UNSIGNED NOT NULL,
  role      ENUM('owner','member') NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id, user_id),
  CONSTRAINT fk_members_group FOREIGN KEY (group_id)
    REFERENCES watch_groups (group_id) ON DELETE CASCADE,
  CONSTRAINT fk_members_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. genres: drop-down source.
CREATE TABLE genres (
  genre_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name     VARCHAR(40) NOT NULL,
  PRIMARY KEY (genre_id),
  UNIQUE KEY uq_genres_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. streaming_services: drop-down and checkbox source.
CREATE TABLE streaming_services (
  service_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name       VARCHAR(40) NOT NULL,
  PRIMARY KEY (service_id),
  UNIQUE KEY uq_services_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. titles: shared catalog of movies and shows (each real title stored once).
--    tmdb_id is NULL for titles entered by hand (a unique key allows many NULLs).
--    tmdb_synced_at is when the TMDB-sourced fields were last fetched from TMDB
--    (NULL for typed-in titles). tmdb_refresh_stale.php re-fetches rows older than 5 months.
--    genre_id is no longer used: each group's genre is in group_titles (see 8).
CREATE TABLE titles (
  title_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  tmdb_id        INT UNSIGNED NULL,
  media_type     ENUM('movie','show') NOT NULL,
  name           VARCHAR(200) NOT NULL,
  release_year   SMALLINT UNSIGNED NULL,
  overview       TEXT NULL,
  poster_path    VARCHAR(255) NULL,
  tmdb_synced_at DATETIME NULL DEFAULT NULL,
  genre_id       INT UNSIGNED NULL,
  PRIMARY KEY (title_id),
  UNIQUE KEY uq_titles_tmdb (media_type, tmdb_id),
  CONSTRAINT fk_titles_genre FOREIGN KEY (genre_id)
    REFERENCES genres (genre_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. title_services: no longer used. It was shared by every group, so one group could see
--    what another had picked. Each group's services are in group_title_services (see 13).
CREATE TABLE title_services (
  title_id   INT UNSIGNED NOT NULL,
  service_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (title_id, service_id),
  CONSTRAINT fk_ts_title FOREIGN KEY (title_id)
    REFERENCES titles (title_id) ON DELETE CASCADE,
  CONSTRAINT fk_ts_service FOREIGN KEY (service_id)
    REFERENCES streaming_services (service_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. group_titles (user-entered): one title on one group's list. genre_id is the genre this
--    group's member chose (NULL = no genre), so no group sees another's choice.
CREATE TABLE group_titles (
  group_title_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_id       INT UNSIGNED NOT NULL,
  title_id       INT UNSIGNED NOT NULL,
  added_by       INT UNSIGNED NOT NULL,
  reason         VARCHAR(500) NULL,
  genre_id       INT UNSIGNED NULL,
  status         ENUM('queued','watched') NOT NULL DEFAULT 'queued',
  added_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  watched_at     TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (group_title_id),
  UNIQUE KEY uq_group_title (group_id, title_id),
  KEY idx_group_status (group_id, status),
  CONSTRAINT fk_gt_group FOREIGN KEY (group_id)
    REFERENCES watch_groups (group_id) ON DELETE CASCADE,
  CONSTRAINT fk_gt_title FOREIGN KEY (title_id)
    REFERENCES titles (title_id) ON DELETE RESTRICT,
  CONSTRAINT fk_gt_user FOREIGN KEY (added_by)
    REFERENCES users (user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_gt_genre FOREIGN KEY (genre_id)
    REFERENCES genres (genre_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. votes (user-entered): one vote per member per list entry. value is +1 (up) or -1 (down).
CREATE TABLE votes (
  vote_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  group_title_id INT UNSIGNED NOT NULL,
  user_id        INT UNSIGNED NOT NULL,
  `value`        TINYINT NOT NULL,
  voted_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (vote_id),
  UNIQUE KEY uq_one_vote (group_title_id, user_id),
  CONSTRAINT chk_vote_value CHECK (`value` IN (-1, 1)),
  CONSTRAINT fk_votes_gt FOREIGN KEY (group_title_id)
    REFERENCES group_titles (group_title_id) ON DELETE CASCADE,
  CONSTRAINT fk_votes_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- 10. join_attempts: one row per FAILED join-code attempt (a code that matched no
--     group), used to limit guessing: 10 failures per user in any 10 minutes.
--     Kept in the database (not the session) so logging in again does not reset it.
--     groups.php deletes a user's rows older than 10 minutes, so the table stays tiny.
CREATE TABLE join_attempts (
  attempt_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      INT UNSIGNED NOT NULL,
  attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (attempt_id),
  KEY idx_join_attempts_user_time (user_id, attempted_at),
  CONSTRAINT fk_join_attempts_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. contact_messages (user-entered): every Contact Us message, saved by contact.php
--     before it is emailed. user_id is NULL for visitors who are not logged in.
--     email_sent becomes 1 once the email has gone out.
CREATE TABLE contact_messages (
  message_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NULL DEFAULT NULL,
  name       VARCHAR(80)  NOT NULL,
  email      VARCHAR(255) NOT NULL,
  subject    VARCHAR(150) NOT NULL,
  message    TEXT NOT NULL,
  email_sent TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (message_id),
  CONSTRAINT fk_contact_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. login_attempts: one row per FAILED login, used to limit password guessing
--     (login_response.php): 10 per username + IP address, and 50 per IP address, in
--     any 10 minutes. No foreign key: the username typed may not exist.
--     Rows older than 10 minutes are deleted at the next failed login.
CREATE TABLE login_attempts (
  attempt_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username     VARCHAR(30) NOT NULL,
  ip_address   VARCHAR(45) NOT NULL,
  attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (attempt_id),
  KEY idx_login_attempts_user_ip (username, ip_address, attempted_at),
  KEY idx_login_attempts_ip (ip_address, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. group_title_services: links one entry on a group's list and streaming services
--     (many-to-many). Per group, so no group sees which services another picked.
CREATE TABLE group_title_services (
  group_title_id INT UNSIGNED NOT NULL,
  service_id     INT UNSIGNED NOT NULL,
  PRIMARY KEY (group_title_id, service_id),
  CONSTRAINT fk_gts_group_title FOREIGN KEY (group_title_id)
    REFERENCES group_titles (group_title_id) ON DELETE CASCADE,
  CONSTRAINT fk_gts_service FOREIGN KEY (service_id)
    REFERENCES streaming_services (service_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
