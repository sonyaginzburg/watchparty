// The logged-out home page (home_visitor.php). Nothing here waits for an
// animation or for the slideshow to move on by itself. It uses the server without a
// TMDB token, so the queue shows the three backup titles; popular_movies.spec.js
// covers the list from TMDB.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');
const { file: cacheFile } = require('../helpers/movie_cache');

test.use({ baseURL: 'http://127.0.0.1:8083' });

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const PHP_EXE = 'C:\\xampp\\php\\php.exe';

const order = (page) => page.locator('.demo-title').allTextContents();
const scores = (page) => page.locator('.demo-score').allTextContents();
const up = (page, title) => page.getByRole('button', { name: `Vote up for ${title}`, exact: true });
const down = (page, title) => page.getByRole('button', { name: `Vote down for ${title}`, exact: true });

const START = ['Parasite', 'Everything Everywhere All at Once', 'Severance'];
const POSTERS = ['/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg', '/u68AjlvlutfEIcpmbYpKcdi09ut.jpg', '/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg'];
const posterUrl = (posterPath) => `https://image.tmdb.org/t/p/w342${posterPath}`;

// Posters are hotlinked from TMDB: answer with a local picture instead.
test.beforeEach(async ({ page }) => {
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ path: path.join(PROJECT_ROOT, 'logo.png') }));
});

// The ticket in the hero must always show the top card.
async function expectTicketMatchesTop(page, title, meta, score, poster) {
  const top = page.locator('.demo-card').first();
  await expect(top).toHaveClass(/is-top/);
  await expect(page.locator('.demo-card.is-top')).toHaveCount(1);
  await expect(top.locator('.demo-title')).toHaveText(title);
  await expect(page.locator('.ticket-title')).toHaveText(title);
  await expect(page.locator('.ticket-meta')).toHaveText(meta);
  await expect(page.locator('.ticket-score')).toHaveText(score);
  await expect(page.locator('.ticket-poster')).toHaveText(title); // the box under the poster
  await expect(page.locator('.ticket-poster img')).toHaveAttribute('src', posterUrl(poster));
}

test.describe('content', () => {
  test('headline, text and buttons', async ({ page }) => {
    await page.goto('/index.php');
    await expect(page.locator('h1')).toHaveText('We just solved your indecisiveness.');
    await expect(page.locator('.v-kicker')).toHaveText('For friends, roommates and family');
    await expect(page.locator('.v-lede')).toHaveText(
      "Everyone adds what they want to see and votes. When it's movie night, the winner is already at the top.");
    for (const name of ['Start a watch party', 'I have a join code', 'Create your account']) {
      await expect(page.locator('main').getByRole('link', { name, exact: true })).toHaveAttribute('href', 'register.php');
    }
    await expect(page.locator('h2')).toHaveText([
      'What movie night looks like', "Three steps to tonight's pick", 'Movie night is waiting.']);
  });

  test('the backup titles and the ticket start out matching, with the poster paths from sample_data.sql', async ({ page }) => {
    await page.goto('/index.php');
    expect(await order(page)).toEqual(START);
    expect(await scores(page)).toEqual(['+2', '+2', '0']);
    await expect(page.locator('.demo-rank')).toHaveText(["Tonight's pick", '#2', '#3']);
    await expectTicketMatchesTop(page, 'Parasite', 'Movie · Thriller', '+2', POSTERS[0]);
    await expect(page.locator('#ticket button')).toHaveCount(0); // no voting on the ticket
    await expect(page.locator('.demo-meta')).toHaveText(['Movie · Thriller', 'Movie · Sci-Fi', 'TV show · Thriller']);
    const srcs = await page.locator('.demo-poster img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src')));
    expect(srcs).toEqual(POSTERS.map(posterUrl));
    const sample = fs.readFileSync(path.join(PROJECT_ROOT, 'sample_data.sql'), 'utf8').split(/\r?\n/);
    for (const [i, title] of START.entries()) {
      expect(sample.find((line) => line.includes(`'${title}'`))).toContain(`'${POSTERS[i]}'`);
    }
  });

  test('a poster that does not load leaves the box with the title; one that loads covers it', async ({ page }) => {
    const posters = page.locator('.poster-box img');
    await page.goto('/index.php', { waitUntil: 'networkidle' });
    await expect(posters).toHaveCount(4);
    const covers = await posters.evaluateAll((imgs) => imgs.map((img) => img.naturalWidth > 0
      && img.offsetWidth === img.parentElement.offsetWidth && img.offsetHeight === img.parentElement.offsetHeight));
    expect(covers).toEqual([true, true, true, true]);

    await page.unroute('https://image.tmdb.org/**'); // now they fail: the test browser cannot reach that server
    await page.reload({ waitUntil: 'networkidle' });
    await expect(posters).toHaveCount(0);            // no broken-image icon, only the title
    await expect(page.locator('.demo-poster')).toHaveText(START);
    for (const box of await page.locator('.poster-box > span').all()) { await expect(box).toBeVisible(); }

    // Voting moves the title box to the ticket, without asking for the missing poster again.
    const sent = [];
    page.on('request', (r) => sent.push(r.url()));
    await up(page, START[1]).click();
    await expect(page.locator('.ticket-poster')).toHaveText(START[1]);
    await expect(page.locator('.ticket-poster img')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(sent).toEqual([]);
  });

  test('visitors never touch the database: the page works with a database that does not exist', async () => {
    const run = spawnSync(PHP_EXE, ['index.php'], {
      cwd: PROJECT_ROOT, encoding: 'utf8',
      env: {
        ...process.env, WATCHPARTY_DB: 'watchparty_test_does_not_exist',
        WATCHPARTY_TMDB_TOKEN: '', WATCHPARTY_MOVIE_CACHE: cacheFile('no-database'),
      },
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('We just solved your indecisiveness.');
    expect(run.stdout).toContain('</html>');
    expect(run.stdout).not.toMatch(/could not connect|Warning|Fatal error/);
  });

  test('home_visitor.php opened directly goes to the home page', async ({ page }) => {
    await page.goto('/home_visitor.php');
    await expect(page).toHaveURL(/index\.php$/);
  });
});

test.describe('trying the votes', () => {
  test('a vote reorders the queue and updates the ticket', async ({ page }) => {
    await page.goto('/index.php');
    await up(page, 'Everything Everywhere All at Once').click();
    expect(await order(page)).toEqual(['Everything Everywhere All at Once', 'Parasite', 'Severance']);
    expect(await scores(page)).toEqual(['+3', '+2', '0']);
    await expect(page.locator('.demo-rank')).toHaveText(["Tonight's pick", '#2', '#3']);
    await expect(up(page, 'Everything Everywhere All at Once')).toHaveAttribute('aria-pressed', 'true');
    await expectTicketMatchesTop(page, 'Everything Everywhere All at Once', 'Movie · Sci-Fi', '+3', POSTERS[1]);
    await expect(page.locator('#demo-status')).toHaveText('Everything Everywhere All at Once: +3, number 1 in the queue.');
    await expect(up(page, 'Everything Everywhere All at Once')).toBeFocused(); // the card moved, the focus stayed
  });

  test('clicking the same vote again clears it; the other thumb replaces it', async ({ page }) => {
    await page.goto('/index.php');
    const [plus, minus] = [up(page, 'Parasite'), down(page, 'Parasite')];

    await minus.click();
    expect(await order(page)).toEqual(['Everything Everywhere All at Once', 'Parasite', 'Severance']);
    await minus.click();                       // cleared: the tie goes back to the original order
    expect(await order(page)).toEqual(START);
    expect(await scores(page)).toEqual(['+2', '+2', '0']);
    await expect(minus).toHaveAttribute('aria-pressed', 'false');
    await expectTicketMatchesTop(page, 'Parasite', 'Movie · Thriller', '+2', POSTERS[0]);

    await plus.click();
    expect(await scores(page)).toEqual(['+3', '+2', '0']);
    await minus.click();                       // one vote per card: +3 becomes +1, never both
    expect(await scores(page)).toEqual(['+2', '+1', '0']);
    await expect(plus).toHaveAttribute('aria-pressed', 'false');
    await expect(minus).toHaveAttribute('aria-pressed', 'true');
  });

  test('a negative score, and the keyboard works', async ({ page }) => {
    await page.goto('/index.php');
    await down(page, 'Severance').focus();
    await page.keyboard.press('Enter');
    expect(await scores(page)).toEqual(['+2', '+2', '-1']);
    await page.keyboard.press('Space');
    expect(await scores(page)).toEqual(['+2', '+2', '0']);
  });

  test('nothing is sent or saved', async ({ page, context }) => {
    await page.goto('/index.php', { waitUntil: 'networkidle' });
    const cookies = await context.cookies();
    const sent = [];
    page.on('request', (r) => sent.push(`${r.method()} ${r.url()}`));

    for (const title of START) { await up(page, title).click(); }
    await down(page, 'Parasite').click();
    await page.waitForLoadState('networkidle');

    expect(sent).toEqual([]);
    expect(await context.cookies()).toEqual(cookies);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    await page.reload();
    expect(await order(page)).toEqual(START);
    expect(await scores(page)).toEqual(['+2', '+2', '0']);
  });
});

test.describe('the three-step slideshow', () => {
  const STEPS = ['Start a group', 'Add what you want', 'Vote and press play'];

  test('ResponsiveSlides runs it: three steps, three dots, and a Pause/Play button', async ({ page }) => {
    await page.goto('/index.php');
    await expect(page.locator('#steps-slides')).toHaveClass(/\brslides\b/); // the plugin adds this class
    await expect(page.locator('#steps-slides h3')).toHaveText(STEPS);
    await expect(page.locator('#steps-dots a')).toHaveCount(3);

    const toggle = page.locator('#steps-toggle');
    await expect(toggle).toHaveText('Pause');
    await toggle.click();
    await expect(toggle).toHaveText('Play');
    await expect(toggle).toHaveAttribute('aria-label', 'Play the slideshow');
    await toggle.click();
    await expect(toggle).toHaveText('Pause');
  });

  test('reduced motion: it starts paused, and the dots still work', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/index.php');
    await expect(page.locator('#steps-toggle')).toHaveText('Play');
    const dots = page.locator('#steps-dots a');
    await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
    await page.getByRole('link', { name: 'Show step 3' }).click();
    await expect(dots.nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('#steps-dots a[aria-current]')).toHaveCount(1);
    await expect(page.locator('#steps-slides > li').nth(2)).toHaveClass(/rslides\d+_on/);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('all three steps show, and controls that would not work are hidden', async ({ page }) => {
    await page.goto('/index.php');
    await expect(page.locator('h1')).toBeVisible();
    expect(await order(page)).toEqual(START);
    for (const step of await page.locator('#steps-slides h3').all()) { await expect(step).toBeVisible(); }
    for (const hidden of ['.v-demo-try', '.steps-controls']) { await expect(page.locator(hidden)).toBeHidden(); }
    for (const votes of await page.locator('.demo-votes').all()) { await expect(votes).toBeHidden(); }
  });
});

test.describe('layout', () => {
  for (const width of [375, 320]) {
    test(`${width}px wide: no sideways scrolling, buttons at least 44px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await page.goto('/index.php');
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

      const small = await page.locator('main a, main button').evaluateAll((els) => els
        .map((el) => [el.getAttribute('aria-label') || el.textContent.trim(), el.offsetWidth, el.offsetHeight])
        .filter(([, w, h]) => w < 44 || h < 44));
      expect(small).toEqual([]);

      // Stacked: the ticket is below the buttons, and each card is below the last one.
      const tops = await page.locator('.v-hero .actions, #ticket, .demo-card').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
      expect(new Set(tops.map(Math.round)).size).toBe(5);
    });
  }
});

test('logged in, the home page is still the members one', async ({ page, context }) => {
  await login(page, 'maya', 'watchparty123');
  await context.addCookies([{ name: 'last_group', value: '1', domain: '127.0.0.1', path: '/' }]);
  await page.goto('/index.php');
  await expect(page.locator('h1')).toHaveText('Hi maya, what are we watching?');
  await expect(page.locator('#top-picks-heading')).toHaveText('Top picks in Friday Movie Night');
  await expect(page.locator('.v-kicker, .v-demo-try, .vote-btn, .v-steps, .v-cta, #steps-slides')).toHaveCount(0);
});
