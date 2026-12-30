-- WatchParty sample data (Assignment 3). Run ONCE, after the tables exist and are empty.
USE watchparty;

-- Same three people as the AuthorizedUsers login table. Passwords here are hashed.
-- (maya / watchparty123, jordan / movienight, sam / popcorn42)
INSERT INTO users (user_id, username, email, password_hash, role) VALUES
(1, 'maya',   'maya@example.com',   '$2y$10$gJZB7rfkrQz1eGg2boh/wuSfGIq9zLkwQL/60GKs6bz/Dz59elOFu', 'admin'),
(2, 'jordan', 'jordan@example.com', '$2y$10$mmp0i4DymS3QRZzHzn7bkuMnhhtJ/Fth6TOnHO8eaJuNYndVtEl6G', 'user'),
(3, 'sam',    'sam@example.com',    '$2y$10$OWLZWm/I6HSk71br1HIUIePs.aDkNjpYVkkkET2IoXHF984t58OGi', 'user');

INSERT INTO genres (genre_id, name) VALUES
(1, 'Action'), (2, 'Animation'), (3, 'Comedy'), (4, 'Documentary'), (5, 'Drama'),
(6, 'Horror'), (7, 'Mystery'), (8, 'Romance'), (9, 'Sci-Fi'), (10, 'Thriller');

INSERT INTO streaming_services (service_id, name) VALUES
(1, 'Netflix'), (2, 'Max'), (3, 'Hulu'), (4, 'Disney+'),
(5, 'Prime Video'), (6, 'Apple TV+'), (7, 'Paramount+'), (8, 'Peacock');

-- Two groups. Maya is only in the first one, so she sees one group in the form;
-- jordan and sam are in both. Join codes are 6 random characters from the
-- generator's alphabet (no 0/O/1/I), picked once: EA7Z8J and KHZ5RA.
INSERT INTO watch_groups (group_id, name, join_code, owner_id) VALUES
(1, 'Friday Movie Night', 'EA7Z8J', 1),
(2, 'Apartment 4B',       'KHZ5RA', 2);

INSERT INTO group_members (group_id, user_id, role) VALUES
(1, 1, 'owner'), (1, 2, 'member'), (1, 3, 'member'),
(2, 2, 'owner'), (2, 3, 'member');

-- Sample catalog titles. The TMDB ids and poster paths were looked up on the date in
-- tmdb_synced_at. Keep that date real: tmdb_refresh_stale.php uses it to know when to refresh.
INSERT INTO titles (title_id, tmdb_id, media_type, name, release_year, overview, poster_path, tmdb_synced_at, genre_id) VALUES
(1, 496243, 'movie', 'Parasite', 2019, 'A poor family schemes its way into the lives of a wealthy household.', '/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg', '2026-12-29 19:46:48', 10),
(2, 545611, 'movie', 'Everything Everywhere All at Once', 2022, 'A laundromat owner is pulled into a chaotic multiverse adventure.', '/u68AjlvlutfEIcpmbYpKcdi09ut.jpg', '2026-12-29 19:46:48', 9),
(3, 95396, 'show',  'Severance', 2022, 'Office workers have their work and home memories surgically separated.', '/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg', '2026-12-29 19:46:48', 10);

-- Entries on the groups' lists. Severance is on both lists, which shows
-- that one catalog title can be shared by several groups. Genre and services are per group.
INSERT INTO group_titles (group_title_id, group_id, title_id, added_by, reason, genre_id, status, added_at) VALUES
(1, 1, 1, 1, 'Everyone says it is incredible and none of us have seen it.', 10, 'queued', '2026-11-01 19:00:00'),
(2, 1, 2, 2, 'Perfect for a night when we want something wild.',            9,  'queued', '2026-11-01 19:10:00'),
(3, 1, 3, 3, 'Slow burn, but we can binge two episodes.',                   10, 'queued', '2026-11-02 12:00:00'),
(4, 2, 3, 2, 'Roommate night pick.',                                        10, 'queued', '2026-11-05 17:00:00');

INSERT INTO group_title_services (group_title_id, service_id) VALUES
(1, 2), (1, 3), (2, 5), (3, 6), (4, 6);

-- Votes, so the group 1 queue has a meaningful order instead of all zeros.
-- Parasite (group_title 1): maya +1, jordan +1, sam +1  -> score 3 (top of the queue).
-- Everything Everywhere (group_title 2): maya +1, jordan +1, sam -1 -> score 1, added 19:10 on 11/01.
-- Severance in group 1 (group_title 3): maya -1, jordan +1, sam +1 -> score 1, added 12:00 on 11/02 (later),
--   so it ties with group_title 2 on score and lands after it, showing the added_at tie-break.
-- group_title 4 (Severance in Apartment 4B) is left with NO votes on purpose, so a title with
-- zero votes still appearing in the queue is covered by real seed data, not just a test fixture.
INSERT INTO votes (group_title_id, user_id, value) VALUES
(1, 1, 1), (1, 2, 1), (1, 3, 1),
(2, 1, 1), (2, 2, 1), (2, 3, -1),
(3, 1, -1), (3, 2, 1), (3, 3, 1);