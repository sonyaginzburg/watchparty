## Home page

Logged in, the home page shows the queued titles of your group as cards, the first one on a
gold ticket too, ranked like the
group page (thumbs up minus thumbs down, then earliest added; the shared SQL is in `queue_rank.php`). The group is the
one in your `last_group` cookie if you are a member of it, otherwise the group you joined most
recently. Titles without a TMDB poster, or with one that doesn't load, get a box with the title instead. In no group, or
with an empty queue, you see a button for the next step instead. The Top picks box is as wide as its
cards, up to 5; with more, the row scrolls sideways. With 1 or 2 titles there is an "Add more titles" card.

Logged out, you see `home_visitor.php`: an example queue with votes you can try (jQuery only,
nothing is saved) and a three-step slideshow (ResponsiveSlides) that pauses on hover and keyboard focus. It never touches the database.

The example queue shows 5 popular movies from US theaters, rated G to PG-13, with made-up votes.
`popular_movies.php` gets them from TMDB at most once a day and saves them in
`popular_movies.cache.json` (not committed, and blocked from the web by `.htaccess`). If TMDB doesn't
answer within 2 seconds, the saved list is used until it is 7 days old, and TMDB is asked again after
30 minutes. To get a new list right away, delete that file.

With no usable list (or no TMDB token), the page shows Parasite, Everything Everywhere All at Once
and Severance instead. **Recheck by May 30, 2027:** their poster paths are written in
`home_visitor.php` and `sample_data.sql`, looked up on December 29, 2026, and TMDB data may be kept
for at most 6 months. `tmdb_refresh_stale.php` updates the database but not these two files. Look the
titles up again, change the paths in both files (and `tmdb_synced_at` in `sample_data.sql`), and
write the next date here.

## Groups

Logging in opens **Your groups** (`groups.php`): a card per group with the posters at the top of its queue,
then the forms to join or create one. The group you opened last (the `last_group` cookie) has a "Last visited" tag. The **Groups** menu lists your groups too. A group can have at most 20 members (`MAX_GROUP_MEMBERS`
in `join_code.php`); after that, joining says "This group is full." All members are equal: anyone in the group can mark titles
watched, remove them and make a new join code. The database columns `group_members.role` and
`watch_groups.owner_id` are left over from when a group had an owner, and nothing reads them.

The group page (`group.php`) shows the queue as one card per title, the top one marked "Tonight's pick",
and the watched titles in a quieter list below. Marking a title watched asks for the date. "Today" is the day in
New York (`watch_date.php`), whatever time zone PHP is set to. Its posters use the same `posterBox()` function as the
home page (in `queue_rank.php`).

**All titles** (`titles_all.php`) lists every title added to any group. Its "Your groups" column shows only
groups you are in; that query starts from your own memberships, so other groups are never read.

The site's two fonts are in `fonts/`, with their licenses.

## TMDB

Movie and show search uses [TMDB](https://www.themoviedb.org/). The API read token goes in
`config.php` as `'tmdb_token'` (that file is not committed). The browser never sees the token.

- Search shows well-known titles first: by default a result needs at least 25 TMDB votes or a
  TMDB popularity of at least 20 (`TMDB_MIN_VOTES`, `TMDB_MIN_POPULARITY` at the top of
  `tmdb.php`), and at most 10 are shown (`TMDB_MAX_RESULTS`). Results keep TMDB's order, except
  that an exact title match moves to the top. If nothing well known matches, everything TMDB
  found is shown with a note. "Show all results" (`search.php?all=1`) lists all of them (up to
  20); it counts toward the search rate limit like any search.
- Pages that call TMDB: searching (`search.php`), adding a title picked from search
  (`add_title.php?tmdb_id=...`), and the logged-out home page at most once a day (see above). When a title is picked, the server fetches its details from
  TMDB again (for the prefilled form and again on save), so only `tmdb_id` and `media_type` come
  from the browser.
- TMDB titles are stored once in `titles`, keyed on (`media_type`, `tmdb_id`), and shared by
  every group that adds them. Name, year, type, overview and poster are read-only on the form.
  The genre is a dropdown the member can change. If the title is already saved with a genre
  (say another group added it), that genre is preselected, so it only changes when someone picks
  a different one. Otherwise TMDB's genres are mapped to our 10 genres (separate maps for movies
  and TV) to suggest one, or "No genre" if nothing fits.
- Add-from-TMDB is limited to 20 requests a minute per session (page views and saves together;
  search has its own limit of 10). Over the limit you get a friendly message and the manual form.
- If TMDB is down or has no match, you can always add the title by hand.

### Keeping TMDB data fresh (run at least every 5 months)

TMDB's terms allow caching their data for at most 6 months. Each TMDB title records when it was
last fetched (`titles.tmdb_synced_at`). **At least every 5 months**, run:

```
cd C:\xampp\htdocs\watchparty
C:\xampp\php\php.exe tmdb_refresh_stale.php
```

It re-fetches every TMDB title last synced more than 5 months ago (or never), and updates its name, year, overview and poster (the genre is left as members chose it). If
TMDB no longer has a title, its TMDB fields (TMDB id, overview, poster) are cleared and it stays
on group lists as a typed-in title. Titles it could not reach TMDB for are left alone and listed
as `failed`; the script then exits with code 1, so just run it again later. It pauses briefly
between requests. It only runs from the command line: opening it in a browser gives a 403.

To check it without waiting, you can run it any time: if nothing is stale it reports
`0 stale TMDB title(s) to refresh.` and changes nothing.

### Upgrading an existing database

If your `watchparty` database was created before `tmdb_synced_at` existed, add the column once
(phpMyAdmin, SQL tab):

```sql
ALTER TABLE titles ADD COLUMN tmdb_synced_at DATETIME NULL DEFAULT NULL AFTER poster_path;
```

**UX polish (6-character join codes and the join-code guessing limit):** run
`database/upgrade_ux_polish.sql` once (phpMyAdmin, SQL tab or Import). It is safe to run again. It:

- creates the `join_attempts` table (if missing), used to allow at most 10 wrong join codes per
  user in any 10 minutes;
- sets the demo groups' join codes: **Friday Movie Night `EA7Z8J`**, **Apartment 4B `KHZ5RA`**.

Join codes are now exactly 6 characters, and the join form no longer accepts old 8-character
codes. Any other group can get a 6-character code from any member's **New join code** button.

**Failed-login limit:** run `database/upgrade_login_attempts.sql` once (phpMyAdmin, SQL tab or
Import). It is safe to run again. It creates the `login_attempts` table (if missing). Logging in
does not work until this table exists.

**Demo posters:** run `database/upgrade_demo_posters.sql` once (phpMyAdmin, SQL tab or Import) to
give the three demo titles their TMDB ids and posters. It is safe to run again: it only fills in
titles that have no TMDB id. A title you already added from TMDB yourself is skipped.

## Demo data

`sample_data.sql` creates three members (maya / watchparty123, jordan / movienight,
sam / popcorn42) and two groups:

| Group | Members | Join code |
|---|---|---|
| Friday Movie Night | maya, jordan, sam | `EA7Z8J` |
| Apartment 4B | jordan, sam | `KHZ5RA` |

## Testing

Automated browser tests live in `tests/` (Playwright) and are kept separate from the PHP app:
they never touch the real `watchparty` database, only a `watchparty_test` database that gets
rebuilt from `schema.sql` and `sample_data.sql` before each run.

First-time setup:

```
cd tests
npm install
npx playwright install chromium
```

Run the tests:

```
cd tests
npm test            # run all tests headless
npm run test:headed # same, but show the browser
npm run test:report # open the HTML report from the last run
```

The tests start their own PHP server on `http://127.0.0.1:8081` (pointed at `watchparty_test`)
and shut it down afterward. Your normal `http://localhost/watchparty` (via Apache/XAMPP) and the
real `watchparty` database are never touched.

The tests never call the real TMDB either: they start a fake TMDB server
(`tests/fake-tmdb-server.js`, on `http://127.0.0.1:8082`) that returns invented titles only, and
`tests/tmdb_add.spec.js` runs `tmdb_refresh_stale.php` against it with `WATCHPARTY_DB=watchparty_test`.
