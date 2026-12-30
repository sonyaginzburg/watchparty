# WatchParty

**A shared watchlist that settles "what should we watch?"** Friends, roommates or family make a
group, everyone adds movies and shows, everyone votes, and the top title is tonight's pick.

WatchParty is my final project for **MCON 358** (PHP, MySQL and jQuery). It is built with PHP 8.2,
MariaDB, jQuery and plain CSS, with no framework, and it runs locally on XAMPP. Movie and show search
comes from [TMDB](https://www.themoviedb.org/).

![The logged-out home page: a gold ticket with tonight's pick, and an example queue to vote on](docs/screenshots/home-logged-out.png)

## Contents

- [Main features](#main-features)
- [Screenshots](#screenshots)
- [Setup on XAMPP](#setup-on-xampp)
- [Running the tests](#running-the-tests)
- [How it works](#how-it-works)
- [Maintenance](#maintenance)
- [Upgrading an existing database](#upgrading-an-existing-database)
- [Credits](#credits)

## Main features

- **Groups with join codes.** Create a group and share its 6-character code. You can be in several
  groups, and all members are equal.
- **Search real movies and shows** through TMDB, with posters, or type a title in by hand.
- **Vote** thumbs up or down. The queue is ranked by votes, and the top title gets the "Tonight's pick" label.
- **Watched history.** Mark a title watched with the date you saw it.
- **A home page for your group**, with its top picks. Visitors get an example queue they can try without an account.
- **Contact form** that saves each message and emails it.
- **Private groups.** You only ever see titles from groups you are in.
- **Works on phones and with the keyboard.**
- **Security basics:** hashed passwords, prepared statements for user input, escaped output, a CSRF
  token on every form that changes data or logs in, group membership checked on the server, and limits on password and join-code guessing.

## Screenshots

The groups, titles and posters in these pictures are invented.

**Home page, logged in**

![The logged-in home page: a greeting, the group's top title on a gold ticket, and four top picks](docs/screenshots/home-logged-in.png)

**Group page**

![A group page: members, join code, the ranked queue with vote buttons, and the watched list](docs/screenshots/group-page.png)

**Your groups**

![Your groups: a card for each group with fanned posters, and forms to join or create a group](docs/screenshots/your-groups.png)

## Setup on XAMPP

You need [XAMPP](https://www.apachefriends.org/) for Windows with PHP 8.2, and an internet connection
(jQuery and the posters load from the web).

### 1. Get the files

Put the project in `C:\xampp\htdocs\watchparty`, then start **Apache** and **MySQL** in the XAMPP
Control Panel.

### 2. Create the database

> **Warning: `schema.sql` deletes every WatchParty table and all the data in it, then makes empty
> ones.** Only run it for a new install, or when you want to start over. If you already have a
> database you want to keep, see [Upgrading an existing database](#upgrading-an-existing-database).

In phpMyAdmin (`http://localhost/phpmyadmin`), use the **Import** tab to run these in order:

1. `schema.sql` creates the `watchparty` database and its tables.
2. `sample_data.sql` adds the genres, streaming services and demo data. Run it once, right after
   `schema.sql`. The site needs the genres, so don't skip it.

`db.php` connects as `root` with no password, which is XAMPP's default. Change it there if yours is different.

### 3. Create `config.php`

Make a file named `config.php` in the project folder. These are placeholders, so put in your own values:

```php
<?php
return [
    // Contact form email (these are Gmail's server settings)
    'smtp_host'      => 'smtp.gmail.com',
    'smtp_port'      => 587,
    'smtp_secure'    => 'tls',                       // 'tls' for port 587, 'ssl' for port 465
    'smtp_user'      => 'YOUR_EMAIL_ADDRESS',
    'smtp_pass'      => 'YOUR_GMAIL_APP_PASSWORD',   // an app password, not your normal one
    'mail_from'      => 'YOUR_EMAIL_ADDRESS',
    'mail_from_name' => 'WatchParty',
    'mail_to'        => 'WHERE_MESSAGES_SHOULD_GO',

    // TMDB search
    'tmdb_token'     => 'YOUR_TMDB_API_READ_ACCESS_TOKEN',
];
```

- **Never commit this file.** `.gitignore` already skips it, and `.htaccess` blocks it from the web.
- The TMDB token is the "API Read Access Token" in your TMDB account's API settings. With no token
  (`''`), search is unavailable, but you can still add titles by hand.
- The Contact page needs `config.php` to open. If the email can't be sent, the message is still
  saved in the database.

### 4. Open the site

Go to `http://localhost/watchparty` and log in with a demo account:

| Username | Password | Groups |
|---|---|---|
| maya | watchparty123 | Friday Movie Night |
| jordan | movienight | Friday Movie Night, Apartment 4B |
| sam | popcorn42 | Friday Movie Night, Apartment 4B |

| Group | Join code |
|---|---|
| Friday Movie Night | `EA7Z8J` |
| Apartment 4B | `KHZ5RA` |

These accounts are public, so remove them before putting the site anywhere other people can reach it.

## Running the tests

The browser tests are in `tests/` and use [Playwright](https://playwright.dev/). You need
[Node.js](https://nodejs.org/), XAMPP in `C:\xampp`, and MySQL running.

First time only:

```
cd tests
npm install
npx playwright install chromium
```

Then, in `tests`:

```
npm test              # run all the tests (takes several minutes)
npm run test:headed   # the same, but show the browser
npm run test:report   # open the report from the last run
```

- **Your data is safe.** The tests only use a separate database, `watchparty_test`, which they
  rebuild from `schema.sql` and `sample_data.sql` before each run. They never touch `watchparty`.
- They start their own servers on `127.0.0.1` (ports 8081, 8082 and 8083) and stop them afterward.
- They never call the real TMDB. A fake server (`tests/fake-tmdb-server.js`) returns invented titles.
- They never send real email. Tests that open the Contact page need a `config.php` to
  exist (without it, two are skipped and others fail). The placeholder version above is enough.

## How it works

[`spec.md`](spec.md) has the full details: every page, the database tables and the rules.

### Home page

- **Logged in:** the queued titles of one group, ranked like the group page. The group is the one you
  opened last (the `last_group` cookie, if you are still a member), otherwise the one you joined most recently.
- **Logged out:** `home_visitor.php`, an example queue with votes you can try (jQuery only, nothing
  is saved) and a three-step slideshow. It never opens the database.
- The example queue shows 5 popular movies from US theaters, rated G to PG-13, with made-up votes.
  `popular_movies.php` gets them from TMDB at most once a day and saves them in
  `popular_movies.cache.json` (not committed, and blocked from the web by `.htaccess`). If TMDB doesn't
  answer within 2 seconds, the saved list is used until it is 7 days old, and TMDB is asked again after
  30 minutes. To get a new list right away, delete that file.
- With no usable list or no TMDB token, it shows Parasite, Everything Everywhere All at Once and
  Severance instead. Their posters must be [rechecked by May 30, 2027](#recheck-the-demo-posters-by-may-30-2027).

### Groups and voting

- The queue is ranked by thumbs up minus thumbs down, then by which title was added first. The shared
  SQL is in `queue_rank.php`, so every page agrees on the order.
- Any member can mark titles watched, remove them, or make a new join code. The columns
  `group_members.role` and `watch_groups.owner_id` are left over from when a group had an owner, and
  nothing reads them.
- A group can have at most 20 members (`MAX_GROUP_MEMBERS` in `join_code.php`).
- "Today" in the watched-date field is the day in New York (`watch_date.php`), whatever time zone PHP uses.
- **My titles** (`titles_all.php`) lists the titles in your groups, queued or watched, and which of your
  groups have each one. Titles that only other groups have never show, and neither does how many there are.
- A title without a poster, or with one that doesn't load, gets a box with its name.

### TMDB search

- The token stays on the server. The browser never sees it.
- Search shows well-known titles first: a result needs at least 25 TMDB votes or a popularity of at
  least 20, and at most 10 are shown. An exact title match moves to the top. "Show all results" lists
  everything TMDB returned (up to 20). The limits are at the top of `tmdb.php`.
- When you pick a title, only its TMDB id and type come from the browser. The server fetches the rest
  from TMDB again, for the form and again on save.
- TMDB's own details for a title are stored once. Everything members choose (genre, streaming services,
  note) is saved per group, so adding a title never shows whether another group has it. The form suggests
  the genre saved in one of your groups, or else one based on TMDB's.
- Limits per session: 10 searches a minute, and 20 add-from-TMDB requests a minute.
- If TMDB is down or has no match, you can always add the title by hand.

## Maintenance

### Refresh TMDB data at least every 5 months

TMDB's terms allow keeping their data for at most 6 months. **At least every 5 months**, run:

```
cd C:\xampp\htdocs\watchparty
C:\xampp\php\php.exe tmdb_refresh_stale.php
```

It updates the name, year, overview and poster of every TMDB title last fetched more than 5 months ago
(`titles.tmdb_synced_at`). Genres stay as members chose them.

- If TMDB no longer has a title, its TMDB id, overview and poster are cleared, and it stays on group
  lists as a typed-in title.
- If TMDB can't be reached for a title, it is left alone and listed as `failed`, and the script exits
  with code 1. Run it again later.
- It is safe to run any time. If nothing is old, it says `0 stale TMDB title(s) to refresh.`
- It only works from the command line. In a browser it gives a 403.

### Recheck the demo posters by May 30, 2027

The poster paths of the three demo titles are written in `home_visitor.php` and `sample_data.sql`. They
were looked up on December 29, 2026, and `tmdb_refresh_stale.php` updates the database but **not these
two files**. By **May 30, 2027**:

1. Look up Parasite, Everything Everywhere All at Once and Severance on TMDB again.
2. Change the poster paths in both files, and `tmdb_synced_at` in `sample_data.sql`.
3. Write the next date here and in the comment in `home_visitor.php`.

## Upgrading an existing database

A new install doesn't need any of this. If your `watchparty` database is older, run the steps it is
missing in phpMyAdmin (SQL tab or Import), in this order. **Don't run `schema.sql`: it would delete your data.**

**1. TMDB refresh date.** Run this once, only if `titles` has no `tmdb_synced_at` column:

```sql
ALTER TABLE titles ADD COLUMN tmdb_synced_at DATETIME NULL DEFAULT NULL AFTER poster_path;
```

The next four files are safe to run more than once.

**2. Join codes: `database/upgrade_ux_polish.sql`.** Creates the `join_attempts` table, which allows at
most 10 wrong join codes per user in 10 minutes, and sets the demo groups' codes to the ones above.
Join codes are now exactly 6 characters, and old 8-character codes no longer work. Any member can make
a new one with **Get a new code** on the group page.

**3. Failed-login limit: `database/upgrade_login_attempts.sql`.** Creates the `login_attempts` table.
**Logging in does not work until this table exists.**

**4. Demo posters: `database/upgrade_demo_posters.sql`.** Gives the three demo titles their TMDB ids and
posters. It only fills in titles that have no TMDB id, and skips a title you already added from TMDB.

**5. Private titles: `database/upgrade_private_titles.sql`.** Saves genres and streaming services per
group (`group_titles.genre_id` and the `group_title_services` table), and copies the current ones to every
group that has the title. It deletes nothing. **The group page, the home page, My titles and adding a title
don't work until this has been run.** For titles that several groups already shared, nobody recorded which
group picked which service, so each group gets all of them.

## Credits

- This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
- [PHPMailer](https://github.com/PHPMailer/PHPMailer) sends the contact form email (license in `PHPMailer/LICENSE`).
- [jQuery](https://jquery.com/), [slimMenu](http://adnantopal.github.io/slimmenu/) (the menu) and
  [ResponsiveSlides](http://responsiveslides.com) (the slideshow).
- Fonts: Bricolage Grotesque and Figtree, with their licenses in `fonts/`.
