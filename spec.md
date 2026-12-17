# WatchParty: Product & Technical Spec

**Course:** MCON 358 PHP/MySQL/jQuery Final Project
**Author:** Solo project
**URL (local):** `http://localhost/watchparty`
**Status:** Draft v1

## 1. Summary

Groups of friends often struggle to pick something to watch. WatchParty gives a group a shared watchlist. Members search for real movies and shows (via TMDB), add them to the group's list, and vote them up or down. The highest-scoring title rises to the top of the queue. After movie night the group marks the title as watched.

**Target audience:** young adults who watch movies and shows together (roommates, friends, family).

## 2. Goals and non-goals

**Goals**
- Let a user create or join groups, and belong to several.
- Let members add titles by TMDB search, with manual entry as a fallback.
- Let members vote +1 / -1 on each queued title, with a live ranking.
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
| Visitor (not logged in) | See home page and carousel, read About info, register, log in, use Contact Us |
| Member (logged in) | Everything below for groups they belong to: view list, add titles, vote, switch groups |
| Group owner (a member) | Everything a member can do, plus mark titles watched, remove titles, regenerate join code |

There is no site-wide admin role. "Owner" is per group.

## 4. Core user flows

1. **Register / log in.** Username, email, password. Passwords stored hashed.
2. **Create a group.** Name it; the system generates a join code. The creator becomes owner and a member.
3. **Join a group.** Enter a join code. The user becomes a member.
4. **Add a title.**
   a. Search TMDB by name and see results with posters.
   b. Pick one, then fill in the add form (group, type, streaming services, "why should we watch it?").
   c. If TMDB has no match or is unreachable, use manual entry (name, year, type, genre, and so on).
   d. A confirmation page shows the saved data.
5. **Vote.** On the group's queue each member can vote +1 or -1 per title, change their vote, or clear it. The queue is sorted by score (sum of votes), ties broken by earliest added.
6. **Watch.** The owner marks the top title as watched. It leaves the queue and appears in the group's Watched history.
7. **Home carousel.** A jQuery carousel shows the top-voted titles of the user's active group.
8. **Contact Us.** Any visitor can send a message. It is emailed via PHPMailer and also saved to the database.

## 5. Pages

| File | Auth | Purpose |
|---|---|---|
| `index.php` | public | Home page: logo, what the site is, top-picks carousel |
| `register.php` | public | Create account |
| `login.php` / `logout.php` | public / member | Session login/logout |
| `contact.php` | public | Contact Us form, sends email (PHPMailer) |
| `groups.php` | member | List my groups; create or join a group |
| `group.php?id=` | member of group | The queue, ranked by votes, with vote buttons; Watched history |
| `search.php` | member | TMDB search results |
| `add_title.php` | member | Add-title form (DB-driven dropdown and checkboxes) |
| `add_title_confirm.php` | member | Confirmation page that displays saved data |
| `vote.php` | member | POST endpoint for voting (AJAX or form) |
| `includes/` | n/a | `header.php`, `footer.php`, `menu.php`, `db.php`, `auth.php`, `config.php` |
| `css/style.css` | n/a | The single stylesheet |
| `js/` | n/a | jQuery, carousel plugin, menu script |

## 6. Data model

MySQL, InnoDB, utf8mb4. All relations enforced with foreign keys.

> Note: `groups` is a reserved word in MySQL 8, so the table is named `watch_groups`.

| Table | Key columns | Notes |
|---|---|---|
| `users` | `user_id` PK, `username` UNIQUE, `email` UNIQUE, `password_hash`, `created_at` | Login store |
| `watch_groups` | `group_id` PK, `name`, `join_code` UNIQUE, `owner_id` FK users, `created_at` | |
| `group_members` | PK (`group_id`, `user_id`), `role` ENUM(owner, member), `joined_at` | Many-to-many users and groups |
| `genres` | `genre_id` PK, `name` | **Lookup table** feeding the genre dropdown |
| `streaming_services` | `service_id` PK, `name` | **Lookup table** feeding the checkboxes |
| `titles` | `title_id` PK, `tmdb_id` NULL UNIQUE, `media_type` ENUM(movie, show), `name`, `release_year`, `overview`, `poster_path`, `genre_id` FK genres | Shared catalog; one row per real title |
| `title_services` | PK (`title_id`, `service_id`), both FK | Which services carry a title |
| `group_titles` | `group_title_id` PK, `group_id` FK, `title_id` FK, `added_by` FK users, `reason`, `status` ENUM(queued, watched), `added_at`, `watched_at`, UNIQUE (`group_id`, `title_id`) | A title on a specific group's list |
| `votes` | `vote_id` PK, `group_title_id` FK, `user_id` FK, `value` TINYINT (+1/-1), `voted_at`, UNIQUE (`group_title_id`, `user_id`) | One vote per member per list entry |
| `contact_messages` | `message_id` PK, `user_id` NULL FK, `name`, `email`, `subject`, `message`, `email_sent` BOOL, `created_at` | Audit trail for Contact Us |

**Ranking query (concept):** `SUM(votes.value)` grouped by `group_title_id`, where `status = 'queued'`, ordered by score descending, then `added_at` ascending.

**Seed data:** `genres` (about 10 rows), `streaming_services` (about 8 rows), and a few demo users, one group and some titles with votes so the list pages are populated on first load.

## 7. Key behaviors and rules

- **Authentication:** PHP sessions, `password_hash` / `password_verify`, session ID regenerated on login. Pages marked member require login; otherwise redirect to `login.php`.
- **Authorization:** every group page and action checks that the user belongs to that group. The owner check is applied to mark-watched, remove and regenerate-code.
- **Voting:** value must be +1 or -1; a repeat vote updates the existing row (upsert on the unique key). A member can retract their vote.
- **TMDB:** the API key lives in `config.php` (not committed). PHP calls TMDB server-side; the browser never sees the key. Selected results are copied into `titles` (deduplicated by `tmdb_id`). The site shows TMDB's required attribution in the footer.
- **Manual fallback:** if TMDB returns no results or errors or times out, the search page offers "Add it manually", which inserts a `titles` row with `tmdb_id` NULL.
- **Validation:** server-side for all forms (required fields, lengths, year range, type and genre must exist, services must exist). Light client-side validation is allowed but never relied on.
- **Security:** PDO prepared statements everywhere, `htmlspecialchars` on output, CSRF token on every POST form, no secrets in the zip (`config.sample.php` provided).
- **Cookie:** `last_group` remembers the last group a user viewed (and `last_username` pre-fills the login form). The cookie is a convenience only. Membership is always re-checked on the server.
- **Email:** PHPMailer over SMTP; the message is saved to `contact_messages` first, then email is attempted, and `email_sent` is updated. If sending fails, the user sees a friendly message and the record still exists.

## 8. Front-end

- One stylesheet, `css/style.css`, with shared variables for colors and type.
- Every page includes `header.php` (logo, menu), and `footer.php` (copyright, TMDB attribution).
- **jQuery slideshow:** the Slick carousel plugin shows top-voted poster cards on the home page.
- **jQuery menu:** a responsive dropdown/toggle navigation menu (see ADR-0011 for the plugin decision).
- Table styling on the group queue (zebra rows, hover, rank badge) satisfies the "experiment with formatting the table" requirement.

## 9. Rubric traceability

| # | Requirement | Where it is met |
|---|---|---|
| 0 | Project proposal | Proposal document (separate) |
| 1 | Home page + logo | `index.php`, `images/logo.*` |
| 2 | Menu on all pages | `includes/menu.php`, included by `header.php` |
| 3 | Include files | `includes/header.php`, `footer.php`, `menu.php` |
| 4 | CSS stylesheet | `css/style.css` |
| 5 | Email from site | `contact.php` (PHPMailer) |
| 6 | 3+ tables linked by FKs | Section 6 (10 tables, many FKs) |
| 7 | Form saving to a table, varied controls, 2+ DB-fed controls | `add_title.php` saves to `group_titles` (and `titles`, `title_services`). Genre dropdown from `genres`, checkboxes from `streaming_services`, group dropdown from the user's `group_members`. Includes textbox, radio, textarea, hidden fields. Confirmation page shows saved data. |
| 8 | Cookie | `last_group` set in `group.php`, used on `groups.php` / `index.php` |
| 9 | List of data from a table | `group.php` (ranked queue), with preloaded seed data |
| 10 | Secure login | Login protects groups, queue, add and vote pages. Logins stored in `users` (hashed). |
| 11 | jQuery slideshow | `index.php`, Slick |
| 12 | jQuery menu | `includes/menu.php` + `js/menu.js` |
| 13 | Extras | TMDB integration, up/down voting, join codes, CSRF protection |

## 10. Build order (suggested)

1. Folder skeleton, `config.php`, `db.php`, schema + seed SQL.
2. Header/footer/menu includes, CSS, home page, logo.
3. Register, login, logout, auth guard.
4. Groups: create, join, list.
5. Add-title form + confirmation (manual entry first).
6. Group queue page + voting.
7. TMDB search and caching.
8. Carousel, jQuery menu, cookie.
9. Contact Us with PHPMailer.
10. Polish, test, fill out the checklist, zip.

Tip: the course assignment form (`add_title.html` / `response.php`) becomes the first draft of step 5.

## 11. Open questions

- Does the instructor require a named jQuery *plugin* for the menu, or is custom jQuery acceptable? (ADR-0011 assumes custom jQuery is acceptable and falls back to SmartMenus if not.)
- Does the instructor allow third-party Composer/PHPMailer and an external API (TMDB)? Confirm before building.
- What should a logged-out visitor see in the carousel? Current proposal: a static set of featured or sample posters, with no group data shown.
- Should deleting a group be supported? Currently out of scope; owner can only remove titles.

## 12. Testing

Automated browser tests (Playwright) live in `tests/`, with their own `package.json` and
`node_modules`, separate from the PHP app. They run against a dedicated `watchparty_test`
database (rebuilt from `schema.sql` and `sample_data.sql` before each run) and a throwaway
PHP server on `127.0.0.1:8081`, so the real `watchparty` database and the Apache/XAMPP site are
never touched. `db.php` picks its database name from the `WATCHPARTY_DB` environment variable,
defaulting to `watchparty` so normal use is unaffected. See the "Testing" section of
`README.md` for the commands. Contact Us is intentionally not covered yet, since it sends real
email.