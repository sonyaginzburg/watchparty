// The popular movies on the logged-out home page (popular_movies.php), using the
// fake TMDB server's invented list and test-only cache files. The backup titles'
// own page tests are in home_visitor.spec.js.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { file } = require('../helpers/movie_cache');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const PHP_EXE = 'C:\\xampp\\php\\php.exe';
const FAKE_TMDB = 'http://127.0.0.1:8082';

// Posters are hotlinked from TMDB: answer with a local picture instead.
test.beforeEach(async ({ page }) => {
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ path: path.join(PROJECT_ROOT, 'logo.png') }));
});

const BACKUP = ['Parasite', 'Everything Everywhere All at Once', 'Severance'];
const LONG = 'The Whistling Canyon and the Extraordinarily Long Way Home to Marshmallowtonshire';
const POPULAR = ['Marmalade Comet', 'The Quilted Volcano', 'Otters <b id="sneaky">& Sons</b>', 'Grandpa Submarine', LONG];
const SAVED = ['Saved One', 'Saved Two', 'Saved Three', 'Saved Four', 'Saved Five'];
const MINUTE = 60, HOUR = 3600, DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

// One visitor, one test: runs index.php from the command line with its own cache file
// and its own path on the fake server ("kind" picks the answer: ok, few, down, slow).
// The database name is wrong on purpose: this page must never open the database.
let count = 0;
function visitor(kind) {
  const name = `${kind}-${Date.now()}-${count++}`;
  const cache = file(name);
  return {
    cache,
    save: (data) => fs.writeFileSync(cache, typeof data === 'string' ? data : JSON.stringify(data)),
    saved: () => JSON.parse(fs.readFileSync(cache, 'utf8')),
    visit(env = {}) {
      const run = spawnSync(PHP_EXE, ['index.php'], {
        cwd: PROJECT_ROOT, encoding: 'utf8',
        env: {
          ...process.env, WATCHPARTY_DB: 'watchparty_test_does_not_exist', WATCHPARTY_MOVIE_CACHE: cache,
          WATCHPARTY_TMDB_BASE: `${FAKE_TMDB}/${name}`, WATCHPARTY_TMDB_TOKEN: 'dummy-test-token-123', ...env,
        },
      });
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('</html>');
      expect(run.stdout).not.toMatch(/could not connect|Warning|Notice|Deprecated|Fatal error/);
      return [...run.stdout.matchAll(/<h4 class="demo-title">(.*?)<\/h4>/g)].map((m) => m[1]);
    },
    calls: async () => (await fetch(`${FAKE_TMDB}/discover-log?prefix=${name}`)).json(),
  };
}
const list = (ageInSeconds, extra = {}) => ({
  fetched_at: now() - ageInSeconds, tried_at: now() - ageInSeconds,
  movies: SAVED.map((title, i) => ({ title, genre: 'Comedy', poster_path: `/saved-${i}.jpg` })), ...extra,
});
const escaped = (titles) => titles.map((t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));

test.afterAll(() => { // only the files made above
  for (const f of fs.readdirSync(path.dirname(file('x')))) {
    if (/^watchparty-test-movies-(ok|few|down|slow)-\d+-\d+(\.\w+)?\.json$/.test(f)) { fs.rmSync(path.join(path.dirname(file('x')), f)); }
  }
});

test.describe('asking TMDB and saving the list', () => {
  test('asks for US theatrical releases rated G to PG-13, and saves the first 5 usable movies', async () => {
    const v = visitor('ok');
    expect(v.visit()).toEqual(escaped(POPULAR));

    const calls = await v.calls();
    expect(calls).toHaveLength(1);
    const { 'release_date.gte': from, 'release_date.lte': to, 'primary_release_date.gte': firstFrom, 'primary_release_date.lte': firstTo, ...rest } = calls[0].query;
    expect(rest).toEqual({
      region: 'US', with_release_type: '2|3', certification_country: 'US', 'certification.gte': 'G', 'certification.lte': 'PG-13',
      include_adult: 'false', sort_by: 'popularity.desc', language: 'en-US', page: '1',
    });
    const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
    expect(days(from, to)).toBe(90);
    expect([365, 366]).toContain(days(firstFrom, firstTo));
    expect(firstTo).toBe(to);
    expect(Math.abs(Date.now() - Date.parse(to))).toBeLessThan(2 * DAY * 1000);

    expect(v.saved().movies.map((m) => [m.title, m.genre])).toEqual(
      POPULAR.map((title, i) => [title, ['Sci-Fi', 'Animation', 'Comedy', null, 'Action'][i]]));
  });

  test('a list under 24 hours old is used without asking; an older one is refreshed', async () => {
    const v = visitor('ok');
    v.save(list(23 * HOUR));
    expect(v.visit()).toEqual(SAVED);
    expect(await v.calls()).toHaveLength(0);

    v.save(list(25 * HOUR));
    expect(v.visit()).toEqual(escaped(POPULAR));
    v.visit();
    expect(await v.calls()).toHaveLength(1);
  });

  test('after a failed refresh it waits 30 minutes before asking again', async () => {
    const v = visitor('down');
    v.save(list(2 * DAY));
    expect(v.visit()).toEqual(SAVED);
    expect(v.visit()).toEqual(SAVED);
    expect(await v.calls()).toHaveLength(1);

    v.save(list(2 * DAY, { tried_at: now() - 29 * MINUTE }));
    v.visit();
    expect(await v.calls()).toHaveLength(1);
    v.save(list(2 * DAY, { tried_at: now() - 31 * MINUTE }));
    v.visit();
    expect(await v.calls()).toHaveLength(2);
  });
});

test.describe('the backup', () => {
  test('TMDB down: a saved list is used until it is 7 days old, then the backup titles', () => {
    const v = visitor('down');
    v.save(list(7 * DAY - HOUR));
    expect(v.visit()).toEqual(SAVED);
    v.save(list(7 * DAY + MINUTE));
    expect(v.visit()).toEqual(BACKUP);
  });

  test('nothing saved: TMDB down, too few usable movies, or no token', async () => {
    for (const kind of ['down', 'few']) {
      const v = visitor(kind);
      expect(v.visit(), kind).toEqual(BACKUP);
      expect(await v.calls(), kind).toHaveLength(1);
    }
    const noToken = visitor('ok');
    expect(noToken.visit({ WATCHPARTY_TMDB_TOKEN: '' })).toEqual(BACKUP);
    expect(await noToken.calls()).toHaveLength(0);
  });

  test('a slow TMDB is given up on: the visitor does not wait for its 6-second answer', () => {
    const v = visitor('slow');
    const started = Date.now();
    expect(v.visit()).toEqual(BACKUP);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test('a damaged or odd saved file is ignored', () => {
    const bad = {
      'not JSON': '{"movies": [',
      'only 4 movies': list(HOUR, { movies: list(0).movies.slice(1) }),
      'a poster path that is not one': list(HOUR, { movies: list(0).movies.map((m) => ({ ...m, poster_path: '../evil.jpg' })) }),
      'a title that is not text': list(HOUR, { movies: list(0).movies.map((m) => ({ ...m, title: ['x'] })) }),
      'a date in the future': list(-DAY),
    };
    for (const [what, data] of Object.entries(bad)) {
      const v = visitor('down');
      v.save(data);
      expect(v.visit(), what).toEqual(BACKUP);
    }
  });

  test('if the file cannot be written, TMDB is not asked at all', async () => {
    const v = visitor('ok');
    expect(v.visit({ WATCHPARTY_MOVIE_CACHE: path.join(path.dirname(v.cache), 'no-such-folder', 'movies.json') })).toEqual(BACKUP);
    expect(await v.calls()).toHaveLength(0);
  });
});

test.describe('the page with 5 movies', () => {
  test('cards, made-up votes and the ticket; HTML in a title is shown as text', async ({ page }) => {
    await page.goto('/index.php');
    await expect(page.locator('.demo-title')).toHaveText(POPULAR);
    await expect(page.locator('.demo-votes .vote-up')).toHaveText(['3', '2', '2', '1', '1']);
    await expect(page.locator('.demo-votes .vote-down')).toHaveText(['1', '0', '1', '0', '1']);
    await expect(page.locator('.demo-rank')).toHaveText(["Tonight's pick", '#2', '#3', '#4', '#5']);
    await expect(page.locator('.demo-meta')).toHaveText(['Movie · Sci-Fi', 'Movie · Animation', 'Movie · Comedy', 'Movie', 'Movie · Action']);
    await expect(page.locator('.demo-poster img').first()).toHaveAttribute('src', 'https://image.tmdb.org/t/p/w342/marmalade.jpg');
    await expect(page.locator('.ticket-title')).toHaveText(POPULAR[0]);
    await expect(page.locator('#sneaky')).toHaveCount(0);
  });

  test('voting reorders the 5 cards and updates the ticket, and sends nothing', async ({ page }) => {
    await page.goto('/index.php', { waitUntil: 'networkidle' });
    const sent = [];
    page.on('request', (r) => sent.push(r.url()));
    await page.getByRole('button', { name: `Vote up for ${POPULAR[2]}`, exact: true }).click();
    await page.getByRole('button', { name: `Vote down for ${POPULAR[0]}`, exact: true }).click();
    await page.getByRole('button', { name: `Vote down for ${POPULAR[1]}`, exact: true }).click();
    await expect(page.locator('.demo-title')).toHaveText([POPULAR[2], POPULAR[0], POPULAR[1], POPULAR[3], POPULAR[4]]);
    await expect(page.locator('.ticket-title')).toHaveText(POPULAR[2]);
    await expect(page.locator('.ticket-poster')).toHaveText(POPULAR[2]);
    await expect(page.locator('.ticket-poster img')).toHaveAttribute('src', 'https://image.tmdb.org/t/p/w342/otters.jpg');
    await expect(page.locator('.ticket-meta')).toHaveText('Movie · Comedy');
    await expect(page.locator('#ticket .vote-number')).toHaveText(['3', '1']);
    await expect(page.locator('#sneaky')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(sent).toEqual([]);
  });

  test('everything fits at every width: no sideways scrolling, 44px buttons, titles at most 3 lines', async ({ page }) => {
    for (const width of [1280, 1024, 768, 641, 375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/index.php');
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBeLessThanOrEqual(0);
      const problems = await page.evaluate(() => {
        const bad = [];
        for (const el of document.querySelectorAll('.ticket-title, .demo-title, .poster-box > span')) {
          if (el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight) > 3.1) { bad.push('lines: ' + el.className); }
        }
        for (const card of document.querySelectorAll('.demo-card')) {
          const c = card.getBoundingClientRect();
          const votes = [...card.querySelectorAll('.vote-btn')].map((b) => b.getBoundingClientRect());
          if (votes.some((v) => v.right > c.right - 8 || v.bottom > c.bottom - 8)) { bad.push('votes do not fit'); }
          for (const b of card.querySelectorAll('button')) { if (b.offsetWidth < 44 || b.offsetHeight < 44) { bad.push('small button'); } }
        }
        return bad;
      });
      expect(problems, `${width}`).toEqual([]);
    }
  });
});
