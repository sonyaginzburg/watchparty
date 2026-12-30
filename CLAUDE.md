# WatchParty: rules for Claude Code

WatchParty is a group watchlist site (members add movies and shows, vote +1/-1, the top title rises).
It is a college PHP/MySQL/jQuery final project that is also a portfolio piece on GitHub.
Read `spec.md` first: it is the plan. `schema.sql` is the database design. `sample_data.sql` is the demo data.

## Stack and setup
- PHP 8.2, procedural pages in one flat folder, MariaDB 10.4 (XAMPP on Windows), `http://localhost/watchparty`.
- Shared includes: `header.php`, `menu.php`, `footer.php`. Database connection: `db.php` (PDO, `$pdo`).
- ONE stylesheet: `style.css`. jQuery plugins already in use: responsiveslides (home slideshow), slimmenu (menu).
- Login: `users` table, `password_hash` / `password_verify`. Session keys: `LoggedIn`, `user_id`, `username`, `csrf`.
- `auth.php` is included at the top of any members-only page. It also defines the `e()` output-escaping helper.

## Rules (always)
1. NEVER read, print, edit or commit `config.php` (it holds the Gmail app password). Do not ask me to paste it.
2. Work only on the current feature branch, never on `main`. Do not run git push, git reset --hard, or delete branches.
3. Use PDO prepared statements for every query. Never put user input into SQL text.
4. Escape every value printed in HTML with `e()` (htmlspecialchars).
5. Every POST form gets the CSRF token check (`hash_equals`), and is followed by a redirect (Post/Redirect/Get).
6. Validate on the server: required fields, lengths, allowed values. Members-only pages check login; group pages check membership.
7. Keep the existing look: reuse the classes in `style.css`; add new CSS to the end of `style.css` only. No other stylesheet.
8. Do NOT restructure folders, rename files, or add frameworks/Composer packages. Keep the flat layout.
9. Do not change the database design without telling me first. If a schema change is needed, write it as a SQL snippet I can run and also update `schema.sql`.
10. Make the smallest change that does the job. No unrelated refactors.
11. Every new feature must add or extend the Playwright tests under `tests/`, and you must run them (and have them passing) before telling me the feature is done. Tests only ever run against `watchparty_test`, never the real `watchparty` database.

## How we work
- One feature at a time. Start by showing a short plan and the list of files you will create or change; wait for my OK.
- When the feature is built, STOP. Give me numbered test steps I can run in the browser (logged in as maya / watchparty123, jordan / movienight, sam / popcorn42).
- I test it, then I commit. Do not commit for me unless I ask.
- Run `npm test` in `tests/` before reporting a feature done; tell me the result either way.
- Explain new ideas briefly in plain language: I am a student and want to understand the code.

## Build order (from spec.md)
register (done) -> groups.php -> group.php + voting -> add-title wired to groups + last_group cookie ->
owner actions + Watched history -> carousel from DB -> TMDB search with manual fallback (last).
