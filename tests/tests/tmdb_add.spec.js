// Stage 2 of TMDB: prefill the add form from a search pick, save it with
// tmdb_id / poster_path / tmdb_synced_at, and keep it fresh with
// tmdb_refresh_stale.php. All titles come from tests/fake-tmdb-server.js
// (invented data only).
const path = require('path');
const { spawnSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { login, createGroup } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const PHP_EXE = 'C:\\xampp\\php\\php.exe';

// Seeded genre ids (sample_data.sql).
const GENRE = { Action: '1', Comedy: '3', Drama: '5', Mystery: '7', SciFi: '9', Thriller: '10' };

async function pickFromSearch(page, groupId, query, cardIndex = 0) {
  await page.goto(`/search.php?group=${groupId}&q=${encodeURIComponent(query)}`);
  // With a group the button reads "Add to <group>", without one "Choose this one".
  await page.locator('.search-card .search-card-body a.btn').nth(cardIndex).click();
  await expect(page).toHaveURL(/add_title\.php\?/);
}

test.describe('prefill from a TMDB pick', () => {
  test('choosing a movie shows read-only TMDB details, the group, and a genre dropdown preselected from TMDB', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Prefill ${Date.now()}`);

    await pickFromSearch(page, groupId, 'wonderslug', 0);

    const card = page.locator('.tmdb-pick');
    await expect(card.locator('h3')).toHaveText('Wonderslug Rises');
    await expect(card).toContainText('Movie, 2021');
    await expect(card.locator('img.search-poster')).toHaveAttribute(
      'src', 'https://image.tmdb.org/t/p/w342/wonderslug-poster.jpg'
    );
    await expect(page.locator('#group_id')).toHaveValue(String(groupId));
    await expect(page.locator('input[name="tmdb_id"]')).toHaveValue('900001');
    await expect(page.locator('input[name="media_type"]')).toHaveValue('movie');
    // Name, year and type are not editable in TMDB mode...
    await expect(page.locator('#name')).toHaveCount(0);
    await expect(page.locator('#release_year')).toHaveCount(0);
    await expect(page.locator('input[type="radio"][name="media_type"]')).toHaveCount(0);
    // ...but the genre is: a dropdown of our genres plus "No genre", preselected
    // from TMDB's Action + Adventure, and optional.
    const genre = page.locator('#genre_id');
    await expect(genre).toHaveValue(GENRE.Action);
    await expect(genre.locator('option').first()).toHaveText('No genre');
    await expect(genre.locator('option')).toHaveCount(11); // "No genre" + the 10 seeded genres
    await expect(genre).not.toHaveAttribute('required', /.*/);
  });

  test('a TV pick maps the TV-only "Sci-Fi & Fantasy" genre to Sci-Fi', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Prefill TV ${Date.now()}`);

    await pickFromSearch(page, groupId, 'wonderslug', 1);

    const card = page.locator('.tmdb-pick');
    await expect(card.locator('h3')).toHaveText('The Parchment Office');
    await expect(card).toContainText('TV show, 2019');
    await expect(page.locator('#genre_id')).toHaveValue(GENRE.SciFi);
  });

  test('Crime (movie and TV) maps to Thriller, and movie Fantasy maps to Sci-Fi', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const cases = [
      ['tmdb_id=900004&media_type=movie', 'The Teaspoon Heist', GENRE.Thriller],
      ['tmdb_id=900013&media_type=show', 'Pigeon Precinct', GENRE.Thriller],
      ['tmdb_id=900005&media_type=movie', 'Dragon Tax Season', GENRE.SciFi],
    ];
    for (const [qs, name, genreId] of cases) {
      await page.goto(`/add_title.php?${qs}`);
      await expect(page.locator('.tmdb-pick h3')).toHaveText(name);
      await expect(page.locator('#genre_id')).toHaveValue(genreId);
    }
  });

  test('genres with no match preselect "No genre", and no poster shows the placeholder', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/add_title.php?tmdb_id=900003&media_type=movie'); // Western + War

    const card = page.locator('.tmdb-pick');
    await expect(card.locator('h3')).toHaveText('Tumbleweed Accountants');
    await expect(page.locator('#genre_id')).toHaveValue('');
    await expect(card.locator('.search-poster-placeholder')).toBeVisible();
  });
});

test.describe('saving a TMDB pick', () => {
  test('saves tmdb_id, poster_path, mapped genre and tmdb_synced_at, and shows the confirmation', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Save ${Date.now()}`);

    await pickFromSearch(page, groupId, 'wonderslug', 0);
    await page.check('input[name="services[]"][value="1"]'); // Netflix
    await page.fill('#reason', 'Mollusk heroics, obviously.');
    await page.click('input[value="Add to the list"]');

    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText('Wonderslug Rises');
    await expect(page.locator('.summary')).toContainText('Action');
    await expect(page.locator('img.confirm-poster')).toHaveAttribute(
      'src', 'https://image.tmdb.org/t/p/w342/wonderslug-poster.jpg'
    );

    const rows = queryTestDb(
      `SELECT t.tmdb_id, t.media_type, t.name, t.release_year, t.poster_path, gt.genre_id,
              t.tmdb_synced_at IS NOT NULL AS synced,
              TIMESTAMPDIFF(SECOND, t.tmdb_synced_at, NOW()) AS age
         FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id
        WHERE gt.group_id = ${groupId}`
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tmdb_id: '900001', media_type: 'movie', name: 'Wonderslug Rises', release_year: '2021',
      poster_path: '/wonderslug-poster.jpg', genre_id: GENRE.Action, synced: '1',
    });
    expect(Number(rows[0].age)).toBeLessThan(300);
  });

  test('a title with no matching genre is saved with genre unset', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB No Genre ${Date.now()}`);

    await page.goto(`/add_title.php?tmdb_id=900003&media_type=movie&group=${groupId}`);
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText('Not set');

    const rows = queryTestDb(
      `SELECT gt.genre_id, t.poster_path FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id WHERE gt.group_id = ${groupId}`
    );
    expect(rows).toEqual([{ genre_id: 'NULL', poster_path: 'NULL' }]);
  });

  test('the member can change the suggested genre, and it is saved', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Genre Change ${Date.now()}`);

    await page.goto(`/add_title.php?tmdb_id=900004&media_type=movie&group=${groupId}`); // suggests Thriller
    await page.selectOption('#genre_id', GENRE.Comedy);
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText('Comedy');

    const rows = queryTestDb(
      `SELECT gt.genre_id FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id WHERE gt.group_id = ${groupId}`
    );
    expect(rows).toEqual([{ genre_id: GENRE.Comedy }]);
  });

  test('the member can choose "No genre" over the suggestion', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Genre None ${Date.now()}`);

    await page.goto(`/add_title.php?tmdb_id=900005&media_type=movie&group=${groupId}`); // suggests Sci-Fi
    await page.selectOption('#genre_id', '');
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText('Not set');

    const rows = queryTestDb(
      `SELECT gt.genre_id FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id WHERE gt.group_id = ${groupId}`
    );
    expect(rows).toEqual([{ genre_id: 'NULL' }]);
  });

  test('a title in another of my groups preselects the genre saved there, and saving untouched keeps it', async ({ page }) => {
    // sam saves the title as Comedy in one group, overriding TMDB's Thriller suggestion.
    await login(page, 'sam', 'popcorn42');
    const groupA = await createGroup(page, `TMDB Saved Genre A ${Date.now()}`);
    await page.goto(`/add_title.php?tmdb_id=900006&media_type=movie&group=${groupA}`);
    await expect(page.locator('#genre_id')).toHaveValue(GENRE.Thriller); // not saved yet: TMDB suggestion
    await page.selectOption('#genre_id', GENRE.Comedy);
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);

    // sam opens the same title from another group: the saved genre is shown.
    // (A group sam is not in never counts: see privacy.spec.js.)
    const groupB = await createGroup(page, `TMDB Saved Genre B ${Date.now()}`);
    await page.goto(`/add_title.php?tmdb_id=900006&media_type=movie&group=${groupB}`);
    await expect(page.locator('#genre_id')).toHaveValue(GENRE.Comedy);

    // Saving without touching the dropdown leaves Comedy in place.
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText('Comedy');

    const catalog = queryTestDb(
      "SELECT title_id FROM titles WHERE media_type = 'movie' AND tmdb_id = 900006"
    );
    expect(catalog).toHaveLength(1);
    const entries = queryTestDb(
      `SELECT title_id, genre_id FROM group_titles WHERE group_id IN (${groupA}, ${groupB})`
    );
    const entry = { title_id: catalog[0].title_id, genre_id: GENRE.Comedy };
    expect(entries).toEqual([entry, entry]);
  });

  test('a title saved with no genre falls back to the TMDB suggestion', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Saved No Genre ${Date.now()}`);
    await page.goto(`/add_title.php?tmdb_id=900002&media_type=show&group=${groupId}`);
    await page.selectOption('#genre_id', ''); // save The Parchment Office with "No genre"
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);

    await page.goto('/add_title.php?tmdb_id=900002&media_type=show');
    await expect(page.locator('#genre_id')).toHaveValue(GENRE.SciFi); // TMDB's "Sci-Fi & Fantasy"
  });

  test('a forged genre_id that is not in the genres table is rejected and nothing is saved', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Genre Forged ${Date.now()}`);

    await page.goto(`/add_title.php?tmdb_id=900001&media_type=movie&group=${groupId}`);
    await page.evaluate(() => {
      const select = document.querySelector('#genre_id');
      const option = document.createElement('option');
      option.value = '999';
      option.textContent = 'Forged genre';
      select.appendChild(option);
      select.value = '999';
    });
    await page.click('input[value="Add to the list"]');

    await expect(page.locator('.error-box')).toContainText('Please choose a genre from the list');
    await expect(page.locator('.tmdb-pick h3')).toHaveText('Wonderslug Rises'); // still in TMDB mode
    expect(queryTestDb(`SELECT 1 FROM group_titles WHERE group_id = ${groupId}`)).toHaveLength(0);
  });

  test('the same TMDB title added to two groups reuses one catalog row', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupA = await createGroup(page, `TMDB Reuse A ${Date.now()}`);
    const groupB = await createGroup(page, `TMDB Reuse B ${Date.now()}`);

    for (const groupId of [groupA, groupB]) {
      await pickFromSearch(page, groupId, 'parchment', 1); // The Parchment Office (TV)
      await page.click('input[value="Add to the list"]');
      await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    }

    const catalog = queryTestDb(
      "SELECT title_id FROM titles WHERE media_type = 'show' AND tmdb_id = 900002"
    );
    expect(catalog).toHaveLength(1);

    const entries = queryTestDb(
      `SELECT group_id, title_id FROM group_titles WHERE group_id IN (${groupA}, ${groupB}) ORDER BY group_id`
    );
    expect(entries).toEqual([
      { group_id: String(groupA), title_id: catalog[0].title_id },
      { group_id: String(groupB), title_id: catalog[0].title_id },
    ]);
  });

  test('adding the same TMDB title twice to one group is refused', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Twice ${Date.now()}`);

    for (let i = 0; i < 2; i++) {
      await page.goto(`/add_title.php?tmdb_id=900001&media_type=movie&group=${groupId}`);
      await page.click('input[value="Add to the list"]');
    }
    await expect(page.locator('.error-box')).toContainText("already on this group's list");
    // The TMDB form is shown again (re-fetched), not the typed-in one.
    await expect(page.locator('.tmdb-pick h3')).toHaveText('Wonderslug Rises');
  });

  // genre_id is not in this list: it is a real, member-editable field now and
  // has its own "forged genre_id is rejected" test above.
  test('forged title fields in the POST are ignored: everything is re-fetched from TMDB', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    // (The group name must not contain "Forged": the confirmation page shows it.)
    const groupId = await createGroup(page, `TMDB Tamper Check ${Date.now()}`);

    await pickFromSearch(page, groupId, 'wonderslug', 0);
    await page.evaluate(() => {
      const form = document.querySelector('form.form[method="post"]');
      const forged = {
        name: 'Forged Name', release_year: '1999',
        poster_path: '/evil.jpg', overview: 'Forged overview', tmdb_synced_at: '2000-01-01',
      };
      for (const [name, value] of Object.entries(forged)) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
    });
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText('Wonderslug Rises');
    await expect(page.locator('.summary')).not.toContainText('Forged');

    const rows = queryTestDb(
      `SELECT t.name, t.release_year, gt.genre_id, t.poster_path, t.overview,
              TIMESTAMPDIFF(SECOND, t.tmdb_synced_at, NOW()) AS age
         FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id
        WHERE gt.group_id = ${groupId}`
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'Wonderslug Rises', release_year: '2021', genre_id: GENRE.Action,
      poster_path: '/wonderslug-poster.jpg',
      overview: 'A reluctant mollusk discovers extraordinary powers and must save its tide pool.',
    });
    expect(Number(rows[0].age)).toBeLessThan(300);
  });
});

test.describe('TMDB re-fetch failure falls back to the manual form', () => {
  test('at prefill: friendly message and the typed-in form, group kept', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Prefill Fail ${Date.now()}`);

    await page.goto(`/add_title.php?tmdb_id=900500&media_type=movie&group=${groupId}`); // fake 500
    await expect(page.locator('.notice-warn')).toContainText("couldn't load that title from TMDB");
    await expect(page.locator('.tmdb-pick')).toHaveCount(0);
    await expect(page.locator('#name')).toBeVisible();
    await expect(page.locator('#name')).toHaveValue('');
    await expect(page.locator('#group_id')).toHaveValue(String(groupId));
    await expect(page.locator('input[name="tmdb_id"]')).toHaveCount(0);
  });

  test('at prefill: a title TMDB does not have, or a junk id, also falls back', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    for (const qs of ['tmdb_id=900404&media_type=movie', 'tmdb_id=abc&media_type=movie', 'tmdb_id=900001&media_type=book']) {
      await page.goto(`/add_title.php?${qs}`);
      await expect(page.locator('.notice-warn')).toContainText("couldn't load that title from TMDB");
      await expect(page.locator('#name')).toBeVisible();
    }
  });

  test('at save: nothing is saved, the manual form keeps group, services and note', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `TMDB Save Fail ${Date.now()}`);

    await pickFromSearch(page, groupId, 'wonderslug', 0);
    await page.check('input[name="services[]"][value="3"]'); // Hulu
    await page.fill('#reason', 'Keep this note.');
    // Simulate TMDB failing between the prefill and the save: point the
    // hidden tmdb_id at the id the fake server answers with HTTP 500.
    await page.evaluate(() => { document.querySelector('input[name="tmdb_id"]').value = '900500'; });
    await page.click('input[value="Add to the list"]');

    await expect(page).toHaveURL(/add_title\.php$/);
    await expect(page.locator('.notice-warn')).toContainText("couldn't load that title from TMDB");
    await expect(page.locator('.error-box')).toHaveCount(0);
    await expect(page.locator('#name')).toBeVisible();
    await expect(page.locator('#group_id')).toHaveValue(String(groupId));
    await expect(page.locator('input[name="services[]"][value="3"]')).toBeChecked();
    await expect(page.locator('#reason')).toHaveValue('Keep this note.');

    expect(queryTestDb(`SELECT 1 FROM group_titles WHERE group_id = ${groupId}`)).toHaveLength(0);
    expect(queryTestDb("SELECT 1 FROM titles WHERE tmdb_id = 900500")).toHaveLength(0);
  });
});

test.describe('add-from-TMDB rate limit (20 per minute per session)', () => {
  test('the 21st request in a minute, GET or POST, gets the friendly message and the manual form', async ({ page }) => {
    await login(page, 'sam', 'popcorn42'); // a fresh session starts a fresh count
    const groupId = await createGroup(page, `TMDB Rate Limit ${Date.now()}`);
    const url = `/add_title.php?tmdb_id=900001&media_type=movie&group=${groupId}`;

    // Requests 1-20 all load the TMDB form.
    for (let i = 1; i <= 20; i++) {
      await page.goto(url);
      await expect(page.locator('.tmdb-pick h3')).toHaveText('Wonderslug Rises');
    }

    // Request 21 is the save (POST): refused, nothing saved, manual form keeps the choices.
    await page.check('input[name="services[]"][value="2"]'); // Max
    await page.fill('#reason', 'Rate limit note.');
    await page.click('input[value="Add to the list"]');
    await expect(page.locator('.notice-warn')).toContainText('adding from TMDB too fast');
    await expect(page.locator('.tmdb-pick')).toHaveCount(0);
    await expect(page.locator('#name')).toBeVisible();
    await expect(page.locator('#group_id')).toHaveValue(String(groupId));
    await expect(page.locator('#genre_id')).toHaveValue(GENRE.Action); // kept from the POST
    await expect(page.locator('input[name="services[]"][value="2"]')).toBeChecked();
    await expect(page.locator('#reason')).toHaveValue('Rate limit note.');
    expect(queryTestDb(`SELECT 1 FROM group_titles WHERE group_id = ${groupId}`)).toHaveLength(0);

    // Request 22 (a GET) is refused the same way.
    await page.goto(url);
    await expect(page.locator('.notice-warn')).toContainText('adding from TMDB too fast');
    await expect(page.locator('#name')).toBeVisible();

    // Typing a title in by hand still works while rate-limited.
    await page.goto(`/add_title.php?group=${groupId}`);
    await expect(page.locator('.notice-warn')).toHaveCount(0);
    await page.fill('#name', `Rate Limit Manual ${Date.now()}`);
    await page.selectOption('#genre_id', GENRE.Drama);
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
  });
});

test.describe('tmdb_refresh_stale.php', () => {
  test('refuses a web request', async ({ page }) => {
    const response = await page.request.get('/tmdb_refresh_stale.php');
    expect(response.status()).toBe(403);
    expect(await response.text()).toContain('command line');
  });

  test('refreshes stale rows, clears titles TMDB no longer has, skips fresh ones and leaves failures alone', async () => {
    execTestDb(`
      DELETE FROM titles WHERE tmdb_id IN (900010, 900011, 900404, 900500);
      INSERT INTO titles (tmdb_id, media_type, name, release_year, overview, poster_path, genre_id, tmdb_synced_at) VALUES
        (900010, 'movie', 'Lighthouse of Spoons',      2011, 'Old overview.', '/old-spoons.jpg', 3,    NOW() - INTERVAL 6 MONTH),
        (900011, 'show',  'Moss Detectives (old name)', 2020, 'Old overview.', '/old-moss.jpg',   NULL, NOW() - INTERVAL 1 MONTH),
        (900404, 'movie', 'Vanished Picture',          2001, 'Gone soon.',    '/vanished.jpg',   5,    NOW() - INTERVAL 7 MONTH),
        (900500, 'movie', 'Flaky Feature',             2003, 'Flaky.',        '/flaky.jpg',      NULL, NOW() - INTERVAL 8 MONTH);
    `);

    const started = Date.now();
    const run = spawnSync(PHP_EXE, ['tmdb_refresh_stale.php'], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        WATCHPARTY_DB: 'watchparty_test',
        WATCHPARTY_TMDB_BASE: 'http://127.0.0.1:8082',
        WATCHPARTY_TMDB_TOKEN: 'dummy-test-token-123',
      },
    });
    const elapsed = Date.now() - started;

    expect(run.stdout).toContain('3 stale TMDB title(s) to refresh.');
    expect(run.stdout).toContain('Done: 1 updated, 1 cleared, 1 failed.');
    expect(run.status).toBe(1); // a failure means "run me again"
    expect(elapsed).toBeGreaterThanOrEqual(450); // two 0.25 s pauses between three requests

    const byName = (name) => queryTestDb(
      `SELECT tmdb_id, name, release_year, overview, poster_path, genre_id,
              tmdb_synced_at IS NULL AS never_synced,
              TIMESTAMPDIFF(DAY, tmdb_synced_at, NOW()) AS age_days
         FROM titles WHERE name = '${name}'`
    )[0];

    // Stale and still on TMDB: updated to TMDB's current data, synced now. The
    // genre (Comedy) was chosen by a member, so it is kept, not replaced by
    // TMDB's Mystery.
    expect(byName('Lighthouse of Spoons (Restored)')).toMatchObject({
      tmdb_id: '900010', release_year: '2012', poster_path: '/lighthouse-spoons.jpg',
      overview: 'A keeper collects cutlery washed ashore and finds a map in the patterns.',
      genre_id: GENRE.Comedy, age_days: '0',
    });

    // Fresh (1 month old): not re-fetched at all.
    expect(byName('Moss Detectives (old name)')).toMatchObject({ tmdb_id: '900011', poster_path: '/old-moss.jpg' });

    // TMDB says 404: TMDB-sourced fields cleared; name/year/genre kept so group lists still work.
    expect(byName('Vanished Picture')).toMatchObject({
      tmdb_id: 'NULL', overview: 'NULL', poster_path: 'NULL', never_synced: '1',
      release_year: '2001', genre_id: GENRE.Drama,
    });

    // TMDB errored: left exactly as it was, so the next run retries it.
    expect(byName('Flaky Feature')).toMatchObject({
      tmdb_id: '900500', poster_path: '/flaky.jpg', never_synced: '0',
    });
    expect(Number(byName('Flaky Feature').age_days)).toBeGreaterThan(200);
  });
});
