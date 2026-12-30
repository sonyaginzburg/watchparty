# WatchParty: Product & Technical Spec

**Course:** MCON 358 PHP/MySQL/jQuery Final Project
**Author:** Solo project
**URL (local):** `http://localhost/watchparty`
**Status:** Built. This describes the site as it is now.

## 1. Summary

Groups of friends often struggle to pick something to watch. WatchParty gives a group a shared watchlist. Members search for real movies and shows (via TMDB), add them to the group's list, and vote them up or down. The highest-scoring title rises to the top of the queue. After movie night the group marks the title as watched.

**Target audience:** young adults who watch movies and shows together (roommates, friends, family).

## 2. Goals and non-goals

**Goals**
- Let a user create or join groups, and belong to several.
- Let members add titles by TMDB search, with manual entry as a fallback.
- Let members vote +1 / -1 on each queued title, with the queue ranked by votes.
- Satisfy every item in the course requirements and submission checklist (section 9).

**Non-goals (explicitly out of scope)**
- Real-time updates (WebSockets), push notifications, mobile apps.
- Streaming playback or deep links to streaming services.
- Social features beyond groups (friends lists, comments, profiles).
- Admin back office, payments, third-party login (Google, etc.).
- Production hosting. The target is Apache/XAMPP on localhost.

## 3. Users and roles

| Role | Can do |
|---|---|
| Visitor (not logged in) | See the visitor home page (example queue to try, three-step slideshow), register, log in, use Contact Us |
| Member (logged in) | Everything below for groups they belong to: view list, add titles, vote, mark titles watched, remove titles, make a new join code, switch groups |

All members of a group are equal, including whoever created it. There is no site-wide admin role (the `users.role` column exists, but nothing reads it).

## 4. Core user flows

1. **Register / log in.** Username, email, password. Passwords stored hashed. Logging in goes to `groups.php`.
2. **Create a group.** Name it; the system generates a join code: exactly 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I), retried on the rare duplicate. The creator becomes its first member. Any member can copy the code with a Copy button on the group page, or replace it with **Get a new code**.
3. **Join a group.** Enter a join code (trimmed, uppercased, exactly 6 letters/digits). The user becomes a member. A wrong code says only "That join code didn't work", never whether a group exists. At most 10 wrong codes per user in any 10 minutes (stored in `join_attempts`, so logging in again doesn't reset it); after that: "Too many attempts, try again in a few minutes." A group has at most 20 members (`MAX_GROUP_MEMBERS` in `join_code.php`); after that: "This group is full.", which doesn't count as a wrong code. Joining locks the group's row while it counts, so two people can't both take the last place. Someone already in the group is never blocked.
4. **Add a title.**
   a. Search TMDB by name (`search.php`, "Find a title" in the menu or "Add a title" on a group page) and see results with posters. Search is the main way to add; manual entry is a quieter "Can't find it? Add it manually." link. The page shows "Adding to: <group>": `?group=` if it is one of the member's groups, otherwise the `last_group` cookie if valid, otherwise "no group chosen yet", with a small picker to change it. A member in no group is told to join or create a group first and gets no search.
   b. "Add to <group>" (or "Choose this one" when no group is known) opens the add form prefilled from TMDB: poster, name, type, year and overview are shown read-only. The genre is a dropdown of our genres (plus "No genre"). If one of the member's own groups already has the title with a genre, that genre is preselected; otherwise it is preselected from TMDB's genres when one maps. The member picks the group, can change the genre, and fills in streaming services and "why should we watch it?".
   c. If TMDB has no match, is unreachable, or the chosen title can't be loaded, use manual entry (name, year, type, genre, and so on).
   d. A confirmation page shows the saved data (with the poster for TMDB titles).
5. **Vote.** On the group's queue each member can vote +1 or -1 per title, change their vote, or clear it. Each title shows how many voted up and how many voted down, with the member's own vote highlighted. The queue is sorted by score (ups minus downs), ties broken by earliest added. If the title was removed or marked watched in the meantime, the member goes back to the group page with a message and nothing is saved.
6. **Watch or remove.** Any member can mark a title as watched: a small step on its card asks for the date, today (in New York) by default, any day from January 1, 1970 up to today. That moves it from the queue to the group's Watched history, which shows the date without a time. Or they can remove it from the queue after a confirmation. If another member already did either, they see "That title was already removed or marked watched."
7. **Home page.** For a logged-in member, the home page shows the queued titles of their group, in ranked order (5 fit at once; more scroll sideways): the `last_group` cookie's group if it is valid and they are a member, otherwise the group they joined most recently. Members in no group, or with an empty queue, get a button for the next step instead. Visitors get their own page with a three-step slideshow.
8. **Leave a group.** Any member can leave from the group page, after a confirmation page. Their votes on queued titles are removed; their votes on watched titles and the titles they added stay. If the only member leaves, the group is deleted with its list, votes and memberships; catalog `titles` stay. All in one transaction. They can rejoin with the join code if the group isn't full.
9. **Contact Us.** Any visitor can send a message. It is emailed via PHPMailer and also saved to the database.

## 5. Pages

| File | Auth | Purpose |
|---|---|---|
| `index.php` | public | Home page. Members: greeting, buttons, a ticket with the top title and the top-pick cards. Visitors: `home_visitor.php` (included by `index.php`): hero with a "tonight's pick" ticket, an example queue to try, the three-step slideshow, a "Start or join a watchparty" button and a log-in link |
| `home_visitor.php` | n/a | The logged-out home page, included by `index.php`. Opened directly, it goes to `index.php` |
| `popular_movies.php` | n/a | The popular movies on the logged-out home page: asks TMDB at most once a day and saves the list in a file |
| `queue_rank.php` | n/a | The queue's score, order and vote counts (SQL fragments), shared by `group.php` and `index.php`, and the thumb icons and counts, also used by `home_visitor.php` |
| `register.php` | public | Create account |
| `login.php` / `logout.php` | public / member | Login form / ends the session |
| `login_response.php` | public | POST endpoint for the login form: checks the CSRF token, the failed-login limit and the password |
| `contact.php` | public | Contact Us form: saves the message, then emails it |
| `mailer.php` | n/a | Sends the Contact Us email with PHPMailer |
| `groups.php` | member | My groups as a grid of cards, each one link to its group: up to 3 fanned posters from the top of the queue (#1 in front; a box with the title if there is no poster; "Nothing queued yet" if empty), the group name and the members' usernames, and a "Last visited" tag on the group in a valid `last_group` cookie. No join codes on the cards. Below a divider, `#join-or-create`: "Join a group" (white card) and "Create a group" (navy card) side by side. In no group: a short welcome, then the forms |
| `group.php?id=` | member of group | "All your groups" button; the group name with one line of members (usernames in joining order, "(you)" after your own; never emails or joined dates); a dark invite card with the join code, Copy and "Get a new code"; "Up next" with a "+ Add a title" button (opens `search.php?group=`); the queue as one card per title, ranked by votes: rank, poster (or a box with the title), type, year, genre, who added it, streaming services, the "Why watch it" note, thumbs-up / thumbs-down buttons with counts (inline SVG; your vote is highlighted), Clear, then Watched and Remove for every member. The first card has a gold border and "Tonight's pick". Below: the Watched list with final counts, and a "Leave group" link, confirmed at `?confirm_leave=1` |
| `search.php` | member | "Find a title to add": shows which group you're adding to, TMDB search results (well-known titles by default, `?all=1` for everything), and a link to manual entry |
| `add_title.php` | member | Add-title form (DB-driven dropdown and checkboxes); `?tmdb_id=&media_type=` prefills it from TMDB. Not in the menu: reached from search results, the manual link, or by URL |
| `titles_all.php` | member | My titles: every title queued or watched in the member's own groups, once each, A-Z, with the count. "Your groups" lists which of those groups have it, each a link, with Queued or Watched. If the groups chose different genres or services, all are listed. With no titles: a short message and an "Add a title" link. Titles that only other groups have are never read |
| `tmdb.php` | n/a | Server-side TMDB helper: search, one-title details, genre mapping |
| `tmdb_refresh_stale.php` | command line only | Re-fetches TMDB titles older than 5 months (refuses web requests) |
| `add_title_confirm.php` | member | Confirmation page that displays saved data |
| `leave_group.php` | member of group | POST endpoint for leaving a group |
| `owner_action.php` | member of group | POST endpoint for marking a title watched, removing it, or making a new join code |
| `vote.php` | member of group | POST endpoint for voting (a normal form, then back to the group page) |
| `header.php`, `menu.php`, `footer.php` | n/a | Included on every page: logo and menu, the menu links, the footer and menu script |
| `db.php`, `auth.php` | n/a | Database connection (`$pdo`); login check for members-only pages, and the `e()` escaping helper |
| `flash.php`, `join_code.php`, `watch_date.php` | n/a | Shared helpers: one-time notices, join-code rules, the watched date |
| `config.php` | n/a | Mail settings and TMDB token. Not committed; see `README.md` for a version with placeholders |
| `style.css` | n/a | The site's own stylesheet |
| `slimmenu.min.css`, `jquery.slimmenu.min.js`, `responsiveslides.min.js` | n/a | The menu and slideshow plugins. jQuery itself loads from code.jquery.com |
| `PHPMailer/` | n/a | The PHPMailer library |
| `database/` | n/a | Upgrade scripts for older databases (see `README.md`) |
| `fonts/` | n/a | Bricolage Grotesque (headings) and Figtree (text), Latin letters only, with their open licenses |

## 6. Data model

MySQL, InnoDB, utf8mb4. All relations enforced with foreign keys.

> Note: `groups` is a reserved word in MySQL 8, so the table is named `watch_groups`.

| Table | Key columns | Notes |
|---|---|---|
| `users` | `user_id` PK, `username` UNIQUE, `email` UNIQUE, `password_hash`, `role` ENUM(user, admin), `created_at` | Login store. `role` is not used |
| `watch_groups` | `group_id` PK, `name`, `join_code` UNIQUE, `owner_id` FK users, `created_at` | `owner_id` is who created the group; no longer read |
| `group_members` | PK (`group_id`, `user_id`), `role` ENUM(owner, member), `joined_at` | Many-to-many users and groups. `role` is no longer used |
| `genres` | `genre_id` PK, `name` | **Lookup table** feeding the genre dropdown |
| `streaming_services` | `service_id` PK, `name` | **Lookup table** feeding the checkboxes |
| `titles` | `title_id` PK, `tmdb_id` NULL, `media_type` ENUM(movie, show), `name`, `release_year`, `overview`, `poster_path`, `tmdb_synced_at` DATETIME NULL, `genre_id` NULL FK genres, UNIQUE (`media_type`, `tmdb_id`) | Shared catalog: one row per TMDB title, holding only what TMDB tells everyone. Typed-in titles have a row per group, or one shared by groups of the person who typed it. `genre_id` is no longer used. TMDB movie and TV ids are separate number spaces, so the unique key includes `media_type`. `tmdb_synced_at` is when the TMDB fields were last fetched (NULL for typed-in titles). |
| `title_services` | PK (`title_id`, `service_id`), both FK | No longer used (it was shared by every group); see `group_title_services` |
| `group_titles` | `group_title_id` PK, `group_id` FK, `title_id` FK, `added_by` FK users, `reason`, `genre_id` NULL FK genres, `status` ENUM(queued, watched), `added_at`, `watched_at`, UNIQUE (`group_id`, `title_id`) | A title on a specific group's list, with the genre that group chose. `watched_at` holds the day the member chose, saved as noon |
| `group_title_services` | PK (`group_title_id`, `service_id`), both FK | The streaming services ticked for one entry on one group's list |
| `join_attempts` | `attempt_id` PK, `user_id` FK users, `attempted_at` DATETIME, KEY (`user_id`, `attempted_at`) | One row per failed join-code attempt; rows older than 10 minutes are deleted |
| `login_attempts` | `attempt_id` PK, `username`, `ip_address`, `attempted_at` DATETIME, KEY (`username`, `ip_address`, `attempted_at`), KEY (`ip_address`, `attempted_at`) | One row per failed login (no FK: the username may not exist); rows older than 10 minutes are deleted |
| `votes` | `vote_id` PK, `group_title_id` FK, `user_id` FK, `value` TINYINT (+1/-1), `voted_at`, UNIQUE (`group_title_id`, `user_id`) | One vote per member per list entry |
| `contact_messages` | `message_id` PK, `user_id` NULL FK, `name`, `email`, `subject`, `message`, `email_sent` BOOL, `created_at` | Audit trail for Contact Us |

**Ranking query (concept):** `SUM(votes.value)` grouped by `group_title_id`, where `status = 'queued'`, ordered by score descending, then `added_at` ascending.

**Seed data:** `genres` (about 10 rows), `streaming_services` (about 8 rows), demo users (maya, jordan, sam), two groups (Friday Movie Night, join code `EA7Z8J`; Apartment 4B, join code `KHZ5RA`) and some titles with votes so the list pages are populated on first load.

## 7. Key behaviors and rules

- **Authentication:** PHP sessions, `password_hash` / `password_verify`, session ID and CSRF token regenerated on login. The login form's token is checked before anything else: if it is missing, wrong or expired, the visitor goes back to `login.php` with "Your session expired. Please try again.", the password is not checked, nothing counts as a failed login, and a member who is already logged in stays logged in. At most 10 failed logins per username and IP address, and 50 per IP address, in any 10 minutes (stored in `login_attempts`); after that even the right password is refused with "Too many failed logins. Please wait a few minutes and try again.", whether or not the username exists. Pages marked member require login; otherwise redirect to `login.php`.
- **Authorization:** every group page and action checks that the user belongs to that group. That is the only check for mark-watched, remove and new-code: every member can do them (`owner_action.php`, named before that changed).
- **Privacy between groups:** a member never sees, and can't work out, a title that only groups they are not in have. Every list and count starts from their own memberships. Genre, services and note belong to one group's list entry. Adding a title gives the same pages whether or not another group has it. An id from another group gets the same answer as one that doesn't exist. (Ids count up across the whole site, so they hint at how busy it is, never at a title.) Tested with two separate groups in `tests/tests/privacy.spec.js`.
- **Voting:** value must be +1 or -1; a repeat vote updates the existing row (upsert on the unique key). A member can retract their vote.
- **TMDB:** the API token lives in `config.php` (not committed). PHP calls TMDB server-side; the browser never sees the token. The site shows TMDB's required attribution in the footer.
- **Search relevance:** `tmdbSearch()` reads each result's `popularity` and `vote_count`, and skips person and adult results. By default it keeps a result only if `vote_count >= TMDB_MIN_VOTES` (25) or `popularity >= TMDB_MIN_POPULARITY` (20); the constants are at the top of `tmdb.php`. Kept results stay in TMDB's own order, except that titles exactly matching the search text (case-insensitive) move to the top, still in TMDB's order. Then the list is cut to `TMDB_MAX_RESULTS` (10). If the filter would leave nothing, the unfiltered list is shown (same ordering and cap) with the note "No well-known matches, showing everything TMDB found." When results were left out, a "Show all results" link re-runs the search with `all=1`: no filter, same ordering, up to the 20 TMDB returns, with a "Show fewer results" link back. An `all=1` search counts toward the search rate limit like any other.
- **When TMDB is called:** only by search (`search.php`, rate-limited to 10 per session per minute), by add-from-TMDB (`add_title.php` with a `tmdb_id`, page views and saves together rate-limited to 20 per session per minute; over the limit the member gets a friendly message and the manual form, and nothing is saved), by `tmdb_refresh_stale.php`, and by the logged-out home page (`popular_movies.php`, at most once a day, or every 30 minutes while it fails). Other page loads read only our database.
- **Tamper-proof selection:** only `tmdb_id` and `media_type` travel through the browser. `add_title.php` re-fetches the title from TMDB on the server both when showing the prefilled form and when saving, and ignores any name, year, type, poster or overview fields in the POST. The genre is the one field the member chooses: the posted `genre_id` must be empty ("No genre") or exist in `genres`, otherwise the form is shown again with an error and nothing is saved. If the re-fetch fails (error, timeout, or TMDB no longer has the title), nothing is saved and the member sees a friendly message and the manual form (keeping their group, genre, services and note).
- **Dedupe:** TMDB titles are deduplicated on (`media_type`, `tmdb_id`): adding one that is already in the catalog reuses that row and refreshes its TMDB fields, with nothing on screen to say so. For typed-in titles, the same type and name is the same title within one group's list, unless both have a year and the years differ. An entry is reused only from one of the member's own groups, only if type, name (with the same capitals) and year are exactly the same, and it is never changed; otherwise a new row is made. A title can be on a group's list once: adding it again is refused, and the message says so if it is already under Watched.
- **Genre mapping (a suggestion only):** TMDB movie and TV genres use different ids and names, so each has its own map to our 10 genres (for example movie "Adventure" and TV "Action & Adventure" become Action; movie "Science Fiction", movie "Fantasy" and TV "Sci-Fi & Fantasy" become Sci-Fi; "Crime", in both, becomes Thriller). The first TMDB genre with a match wins and is preselected in the dropdown, but only if none of the member's own groups has the title with a genre; a genre saved in one of them takes priority. If none matches (Western, Family, War, History, Music, Reality, Kids, ...), "No genre" is preselected. Whatever the member saves is what is stored.
- **Freshness (TMDB caching rule):** TMDB data may be kept for at most 6 months. `tmdb_refresh_stale.php` (command line only) re-fetches every title with a `tmdb_id` whose `tmdb_synced_at` is older than 5 months or missing, updates its name, year, overview and poster (not the genre, which members choose) and sets `tmdb_synced_at`. If TMDB answers 404, it clears the TMDB-sourced fields (`tmdb_id`, `overview`, `poster_path`, `tmdb_synced_at`); the name, year and genre stay so the title still shows on group lists. Other errors leave the row for the next run. It pauses 0.25 s between requests. **It must be run at least every 5 months** (see `README.md`).
- **Manual fallback:** if TMDB returns no results or errors or times out, the search page offers "Add it manually", which inserts a `titles` row with `tmdb_id` NULL.
- **Validation:** server-side for all forms (required fields, lengths, year range, type and genre must exist, services must exist). Light client-side validation is allowed but never relied on.
- **Security:** PDO prepared statements everywhere, `htmlspecialchars` on output, CSRF token on every POST form, including login, no secrets in the repository (`README.md` shows `config.php` with placeholders).
- **Cookie:** `last_group` remembers the last group a user viewed (and `username` pre-fills the login form). The cookie is a convenience only. Membership is always re-checked on the server.
- **Email:** PHPMailer over SMTP; the message is saved to `contact_messages` first, then email is attempted, and `email_sent` is updated. If sending fails, the user sees a friendly message and the record still exists.

## 8. Front-end

- One stylesheet of our own, `style.css`, with shared variables for colors and type, plus the menu plugin's `slimmenu.min.css`.
- Every page includes `header.php` (logo, menu), and `footer.php` (copyright, the Contact link, TMDB attribution). Contact lives in the footer, not the main menu. The menu underlines the current page in gold (`aria-current`, set in `menu.php`); the footer is centered.
- **Home page.** The jQuery slideshow (the ResponsiveSlides plugin) is on the logged-out page only.
  - **Members:** "Hi \<username\>, what are we watching?", buttons for the group, a gold ticket with its top queued title, and "Top picks in \<group\>": one card per queued title, each linking to the group page. The box is centered and as wide as its cards: with 1 or 2 titles an "Add more titles" card (to `search.php?group=`) takes the next spot, and with more than 5 the box stays 5 cards wide and the row scrolls sideways (also with the arrow keys). On phones up to 5 titles are stacked rows and more than 5 are a swipe row. No voting here. The ranking is the same as `group.php`, from the shared `queue_rank.php`. Each card shows the rank, poster, title, type, genre and vote counts, with the member's own vote highlighted. The poster shows only if `poster_path` passes `tmdbIsPosterPathValid()` (hotlinked from `image.tmdb.org`); otherwise, or if the poster doesn't load, a dark box shows the title. Long titles are cut after 3 lines.
  - **Visitors:** the "Three steps to tonight's pick" section, one step at a time every 2.5 seconds, with dots. It pauses while the mouse is over it or the keyboard is on a dot. The plugin can't pause for keyboard focus, so it runs with `auto: false` and a small timer in `home_visitor.php` clicks the next dot. It never moves by itself when the visitor prefers reduced motion. Without JavaScript all three steps show as a list.
  - **Visitor voting demo:** 5 popular movies (or 3 backup titles) with made-up vote counts and thumbs up/down in jQuery only. Nothing is sent or saved; the cards re-sort (ties keep their original order) and the hero ticket shows the top one.
  - **Group page scroll position:** after a vote, another action, or Cancel, `group.php` opens at the same scroll position (a small script and `sessionStorage`). If you are scrolled down, the one-time message is pinned to the top of the window with a Close button. Without JavaScript the page opens at the top.
  - **Nothing to show:** a member in no group gets "Create or join a group"; with an empty queue, "Find a title" and "Open group". No ticket and no cards.
  - **Popular movies:** `popular_movies.php` asks TMDB's `/discover/movie` for US theatrical releases (limited or wide) from the last 90 days, first released within the last year, rated G to PG-13, most popular first, and keeps the first 5 with a poster. The list is saved in `popular_movies.cache.json` and refreshed at most once a day, with a 2-second limit. After a failure it waits 30 minutes, and uses the saved list until it is 7 days old. After that, or without a token, the page shows Parasite, Everything Everywhere All at Once and Severance, written in `home_visitor.php`. A poster that doesn't load leaves a box with the title.
  - **Privacy:** for visitors the page never opens the database. Posters are hotlinked, so the visitor's browser loads them from `image.tmdb.org`.
  - **Cookie:** a tampered or non-member `last_group` cookie is ignored.
- **jQuery menu:** a responsive dropdown/toggle navigation menu, made with the slimMenu plugin. Logged in, "Groups" drops down to my groups, a divider, "All groups" and "Join or create a group"; "Titles" to its two pages. A short script in `footer.php` makes the arrows and the phone "Main Menu" button work with the keyboard (Tab, Enter or Space, Escape). On a phone, Escape closes the open list first and then the menu, also when pressed again while the list is still sliding shut; holding a key down counts as one press. `menu.php` reads the groups from the database for logged-in users only.
- Table styling on My titles (`titles_all.php`: zebra rows and hover) satisfies the "experiment with formatting the table" requirement.

## 9. Rubric traceability

| # | Requirement | Where it is met |
|---|---|---|
| 0 | Project proposal | Proposal document (separate) |
| 1 | Home page + logo | `index.php`, `logo.png` |
| 2 | Menu on all pages | `menu.php`, included by `header.php` |
| 3 | Include files | `header.php`, `footer.php`, `menu.php` |
| 4 | CSS stylesheet | `style.css` |
| 5 | Email from site | `contact.php` (PHPMailer) |
| 6 | 3+ tables linked by FKs | Section 6 (13 tables, many FKs) |
| 7 | Form saving to a table, varied controls, 2+ DB-fed controls | `add_title.php` saves to `group_titles` (and `titles`, `group_title_services`). Genre dropdown from `genres`, checkboxes from `streaming_services`, group dropdown from the user's `group_members`. Includes textbox, radio, textarea, hidden fields. Confirmation page shows saved data. |
| 8 | Cookie | `last_group` set in `group.php`, used on `groups.php` ("Last visited" tag), `index.php`, `search.php` and `add_title.php` |
| 9 | List of data from a table | `titles_all.php` (table) and `group.php` (ranked queue), with preloaded seed data |
| 10 | Secure login | Login protects groups, queue, add and vote pages. Logins stored in `users` (hashed). |
| 11 | jQuery slideshow | `index.php`, ResponsiveSlides: the three steps on the logged-out home page (`home_visitor.php`). Log out to see it |
| 12 | jQuery menu | `menu.php`, the slimMenu plugin, and the script in `footer.php` |
| 13 | Extras | TMDB integration, up/down voting, join codes, CSRF protection |

## 10. Build order (finished)

1. Project folder, `config.php`, `db.php`, schema + seed SQL.
2. Header/footer/menu includes, CSS, home page, logo.
3. Register, login, logout, auth guard.
4. Groups: create, join, list.
5. Add-title form + confirmation (manual entry first).
6. Group queue page + voting.
7. TMDB search and caching.
8. Carousel, jQuery menu, cookie.
9. Contact Us with PHPMailer.
10. Polish, test, fill out the checklist, zip.

## 11. Testing

Automated browser tests (Playwright) live in `tests/`, with their own `package.json` and
`node_modules`, separate from the PHP app. They run against a dedicated `watchparty_test`
database (rebuilt from `schema.sql` and `sample_data.sql` before each run) and a throwaway
PHP server on `127.0.0.1:8081` (and a second one on 8083 with no TMDB token), so the real `watchparty` database and the Apache/XAMPP site are
never touched. `db.php` picks its database name from the `WATCHPARTY_DB` environment variable,
defaulting to `watchparty` so normal use is unaffected. See the "Testing" section of
`README.md` for the commands. Contact Us is tested with email turned off
(`WATCHPARTY_MAIL_OFF=1`), so messages are saved but never sent. Two of the tests that open that page
are skipped when `config.php` does not exist (they check for the file, never read it). TMDB is never called by the tests: a fake TMDB server (`tests/fake-tmdb-server.js`, on
`127.0.0.1:8082`) returns invented titles only, including deliberate 404s, 500s and a slow
response, and the refresh script is tested by running it against that fake server.