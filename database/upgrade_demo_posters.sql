-- WatchParty upgrade: TMDB ids and posters for the three demo titles.
-- For an EXISTING watchparty database that was created before this change.
-- Safe to run more than once: it only fills in a demo title that has no TMDB id
-- yet, and it never replaces a poster that is already there.
-- Run it in phpMyAdmin (SQL tab or Import). Fresh installs don't need it:
-- sample_data.sql already includes this data.
--
-- A title is skipped if you already added it from TMDB yourself: the catalog
-- allows each TMDB id only once per type. The list at the end shows the result.

USE watchparty;

-- Parasite
UPDATE titles t
  JOIN (SELECT MIN(title_id) AS title_id FROM titles
         WHERE tmdb_id IS NULL AND media_type = 'movie' AND name = 'Parasite' AND release_year = 2019) demo
    ON demo.title_id = t.title_id
  JOIN (SELECT COUNT(*) AS copies FROM titles WHERE media_type = 'movie' AND tmdb_id = 496243) saved
   SET t.tmdb_id        = 496243,
       t.poster_path    = COALESCE(t.poster_path, '/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg'),
       t.tmdb_synced_at = COALESCE(t.tmdb_synced_at, '2026-12-29 19:46:48')
 WHERE saved.copies = 0;

-- Everything Everywhere All at Once
UPDATE titles t
  JOIN (SELECT MIN(title_id) AS title_id FROM titles
         WHERE tmdb_id IS NULL AND media_type = 'movie' AND name = 'Everything Everywhere All at Once' AND release_year = 2022) demo
    ON demo.title_id = t.title_id
  JOIN (SELECT COUNT(*) AS copies FROM titles WHERE media_type = 'movie' AND tmdb_id = 545611) saved
   SET t.tmdb_id        = 545611,
       t.poster_path    = COALESCE(t.poster_path, '/u68AjlvlutfEIcpmbYpKcdi09ut.jpg'),
       t.tmdb_synced_at = COALESCE(t.tmdb_synced_at, '2026-12-29 19:46:48')
 WHERE saved.copies = 0;

-- Severance
UPDATE titles t
  JOIN (SELECT MIN(title_id) AS title_id FROM titles
         WHERE tmdb_id IS NULL AND media_type = 'show' AND name = 'Severance' AND release_year = 2022) demo
    ON demo.title_id = t.title_id
  JOIN (SELECT COUNT(*) AS copies FROM titles WHERE media_type = 'show' AND tmdb_id = 95396) saved
   SET t.tmdb_id        = 95396,
       t.poster_path    = COALESCE(t.poster_path, '/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg'),
       t.tmdb_synced_at = COALESCE(t.tmdb_synced_at, '2026-12-29 19:46:48')
 WHERE saved.copies = 0;

-- The result. A skipped row still has no TMDB id.
SELECT title_id, name, release_year, tmdb_id, poster_path,
       IF(tmdb_id IS NULL, 'skipped: already in the catalog from TMDB, or a second typed-in copy', 'has TMDB data') AS result
  FROM titles
 WHERE (media_type = 'movie' AND name = 'Parasite' AND release_year = 2019)
    OR (media_type = 'movie' AND name = 'Everything Everywhere All at Once' AND release_year = 2022)
    OR (media_type = 'show'  AND name = 'Severance' AND release_year = 2022)
 ORDER BY name, title_id;
