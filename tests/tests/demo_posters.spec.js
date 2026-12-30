// The demo titles' TMDB data: sample_data.sql, database/upgrade_demo_posters.sql
// and the home page. Only watchparty_test is used, and TMDB is never contacted.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');
const { rewriteForTestDb, runSql, FAKE_DEMO_TITLES_SQL } = require('../global-setup');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8');

// Runs the script the way phpMyAdmin would, but on watchparty_test.
function runUpgrade() {
  const sql = rewriteForTestDb(read('database/upgrade_demo_posters.sql'), 'upgrade_demo_posters.sql');
  expect(sql.match(/\bUSE\s+\w+/g)).toEqual(['USE watchparty_test']);
  expect(sql).not.toMatch(/\bwatchparty\s*\./);
  return runSql(sql, 'upgrade_demo_posters.sql (on watchparty_test)');
}
const allTitles = () => queryTestDb('SELECT * FROM titles ORDER BY title_id');
const demoTitles = () => allTitles().slice(0, 3);
const emptyDemoTitles = () => execTestDb(
  'UPDATE titles SET tmdb_id = NULL, poster_path = NULL, tmdb_synced_at = NULL WHERE title_id IN (1, 2, 3);');

test.describe('upgrade_demo_posters.sql', () => {
  test.afterEach(() => {
    execTestDb(`DELETE FROM titles WHERE name = 'Parasite' AND title_id > 3; ${FAKE_DEMO_TITLES_SQL}`);
  });

  test('fills in the three demo titles with the same data as sample_data.sql, and changes nothing else', () => {
    emptyDemoTitles();
    const before = allTitles();
    runUpgrade();
    const after = allTitles();

    expect(after.slice(3)).toEqual(before.slice(3));
    const sample = read('sample_data.sql');
    for (const [i, row] of after.slice(0, 3).entries()) {
      expect(row).toEqual({ ...before[i], tmdb_id: row.tmdb_id, poster_path: row.poster_path, tmdb_synced_at: row.tmdb_synced_at });
      expect(row.poster_path).toMatch(/^\/[A-Za-z0-9_-]+\.jpg$/);
      const line = sample.split(/\r?\n/).find((l) => l.startsWith(`(${row.title_id}, ${row.tmdb_id}, '${row.media_type}'`));
      expect(line).toContain(`'${row.name}', ${row.release_year}`);
      expect(line).toContain(`'${row.poster_path}', '${row.tmdb_synced_at}'`);
    }
  });

  test('running it twice changes nothing the second time', () => {
    emptyDemoTitles();
    runUpgrade();
    const once = allTitles();
    runUpgrade();
    expect(allTitles()).toEqual(once);
  });

  test('titles that already have TMDB data are left alone, and an existing poster is kept', () => {
    execTestDb("UPDATE titles SET tmdb_id = NULL, poster_path = '/my-own.jpg', tmdb_synced_at = NULL WHERE title_id = 1;");
    const [, two, three] = demoTitles();
    runUpgrade();
    const after = demoTitles();
    expect(after[0].tmdb_id).not.toBe('NULL');
    expect(after[0].poster_path).toBe('/my-own.jpg');
    expect(after.slice(1)).toEqual([two, three]);
  });

  test('a demo title that was already added from TMDB is skipped without an error; the others are filled in', () => {
    emptyDemoTitles();
    runUpgrade();
    const realId = demoTitles()[0].tmdb_id;
    emptyDemoTitles();
    execTestDb(`INSERT INTO titles (tmdb_id, media_type, name, release_year) VALUES (${realId}, 'movie', 'Parasite', 2019);`);

    const output = runUpgrade();
    const after = demoTitles();
    expect(after.map((t) => t.tmdb_id === 'NULL')).toEqual([true, false, false]);
    expect(output.match(/skipped/g)).toHaveLength(1); // the list phpMyAdmin shows at the end
  });

  test('two typed-in copies: only the first is filled in', () => {
    emptyDemoTitles();
    execTestDb("INSERT INTO titles (media_type, name, release_year) VALUES ('movie', 'Parasite', 2019);");
    runUpgrade();
    const copies = queryTestDb("SELECT tmdb_id FROM titles WHERE name = 'Parasite' ORDER BY title_id");
    expect(copies.map((t) => t.tmdb_id === 'NULL')).toEqual([false, true]);
  });
});

test('the demo group shows posters, not boxes, on the home page', async ({ page, context }) => {
  // A local picture answers for TMDB: a poster that doesn't load would remove itself.
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ path: require('path').resolve(__dirname, '..', '..', 'logo.png') }));
  await login(page, 'maya', 'watchparty123');
  await context.addCookies([{ name: 'last_group', value: '1', domain: '127.0.0.1', path: '/' }]);
  await page.goto('/index.php');
  const src = (file) => `https://image.tmdb.org/t/p/w342/${file}.jpg`; // the invented paths from global-setup.js
  await expect(page.locator('#ticket img')).toHaveAttribute('src', src('demo-one'));
  for (const [title, file] of [['Parasite', 'demo-one'], ['Everything Everywhere All at Once', 'demo-two'], ['Severance', 'demo-three']]) {
    const card = page.locator('.demo-card', { hasText: title });
    await expect(card.locator('.demo-poster img')).toHaveAttribute('src', src(file));
    await expect(card.locator('.demo-poster img')).toBeVisible(); // it covers the box with the title
  }
});
