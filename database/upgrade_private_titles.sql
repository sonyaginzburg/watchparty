-- WatchParty upgrade: genre and streaming services per group, so no group can see what
-- another group chose for the same title.
-- For an EXISTING watchparty database that was created before this change.
-- Run it in phpMyAdmin (SQL tab or Import). Until it has been run, the group page, the
-- home page, My titles and adding a title fail with an error. Fresh installs don't need
-- it: schema.sql and sample_data.sql already include all of this.
--
-- Safe to run more than once: values are copied only the first time, so later choices are
-- never overwritten. Nothing is deleted: titles.genre_id and title_services stay as they
-- are, but the site no longer uses them.
--
-- A title that several groups already share: nobody recorded which group picked which
-- service, so each of those groups gets a copy of all of them.

USE watchparty;

-- Is this the first time? (1 = yes)
SET @copy_genres = (SELECT COUNT(*) = 0 FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'group_titles' AND COLUMN_NAME = 'genre_id');
SET @copy_services = (SELECT COUNT(*) = 0 FROM information_schema.TABLES
                       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'group_title_services');

-- 1. The genre each group chose.
ALTER TABLE group_titles ADD COLUMN IF NOT EXISTS genre_id INT UNSIGNED NULL AFTER reason;
ALTER TABLE group_titles ADD CONSTRAINT fk_gt_genre FOREIGN KEY IF NOT EXISTS (genre_id)
  REFERENCES genres (genre_id) ON DELETE SET NULL;

UPDATE group_titles gt
  JOIN titles t ON t.title_id = gt.title_id
   SET gt.genre_id = t.genre_id
 WHERE @copy_genres = 1;

-- 2. The streaming services each group ticked.
CREATE TABLE IF NOT EXISTS group_title_services (
  group_title_id INT UNSIGNED NOT NULL,
  service_id     INT UNSIGNED NOT NULL,
  PRIMARY KEY (group_title_id, service_id),
  CONSTRAINT fk_gts_group_title FOREIGN KEY (group_title_id)
    REFERENCES group_titles (group_title_id) ON DELETE CASCADE,
  CONSTRAINT fk_gts_service FOREIGN KEY (service_id)
    REFERENCES streaming_services (service_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO group_title_services (group_title_id, service_id)
SELECT gt.group_title_id, ts.service_id
  FROM group_titles gt
  JOIN title_services ts ON ts.title_id = gt.title_id
 WHERE @copy_services = 1;

-- The result, for you to check.
SELECT (SELECT COUNT(*) FROM group_titles) AS titles_on_lists,
       (SELECT COUNT(*) FROM group_titles WHERE genre_id IS NOT NULL) AS with_a_genre,
       (SELECT COUNT(*) FROM group_title_services) AS services_saved;
