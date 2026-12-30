// The logged-out home page (home_visitor.php). Nothing here waits for an
// animation or for the slideshow to move on by itself.
const path = require('path');
const { spawnSync } = require('child_process');
const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const PHP_EXE = 'C:\\xampp\\php\\php.exe';

const order = (page) => page.locator('.demo-title').allTextContents();
const scores = (page) => page.locator('.demo-score').allTextContents();
const up = (page, title) => page.getByRole('button', { name: `Vote up for ${title}`, exact: true });
const down = (page, title) => page.getByRole('button', { name: `Vote down for ${title}`, exact: true });

const START = ['Midnight Orbit', 'The Lighthouse Heist', 'Cactus Summer'];

// The ticket in the hero must always show the top card.
async function expectTicketMatchesTop(page, title, genre, score, poster) {
  const top = page.locator('.demo-card').first();
  await expect(top).toHaveClass(/is-top/);
  await expect(page.locator('.demo-card.is-top')).toHaveCount(1);
  await expect(top.locator('.demo-title')).toHaveText(title);
  await expect(page.locator('.ticket-title')).toHaveText(title);
  await expect(page.locator('.ticket-meta')).toHaveText(`Movie · ${genre}`);
  await expect(page.locator('.ticket-score')).toHaveText(score);
  await expect(page.locator('.ticket-poster')).toHaveAttribute('src', `images/demo-posters/${poster}.svg`);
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

  test('the example queue and the ticket start out matching, and every poster loads', async ({ page }) => {
    await page.goto('/index.php');
    expect(await order(page)).toEqual(START);
    expect(await scores(page)).toEqual(['+2', '+2', '0']);
    await expect(page.locator('.demo-rank')).toHaveText(["Tonight's pick", '#2', '#3']);
    await expectTicketMatchesTop(page, 'Midnight Orbit', 'Sci-Fi', '+2', 'orbit');
    await expect(page.locator('#ticket button')).toHaveCount(0); // no voting on the ticket
    const widths = await page.locator('main img').evaluateAll((imgs) => imgs.map((i) => i.naturalWidth));
    expect(widths).toHaveLength(4);
    expect(widths.every((w) => w > 0)).toBe(true);
  });

  test('visitors never touch the database: the page works with a database that does not exist', async () => {
    const run = spawnSync(PHP_EXE, ['index.php'], {
      cwd: PROJECT_ROOT, encoding: 'utf8',
      env: { ...process.env, WATCHPARTY_DB: 'watchparty_test_does_not_exist' },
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
    await up(page, 'The Lighthouse Heist').click();
    expect(await order(page)).toEqual(['The Lighthouse Heist', 'Midnight Orbit', 'Cactus Summer']);
    expect(await scores(page)).toEqual(['+3', '+2', '0']);
    await expect(page.locator('.demo-rank')).toHaveText(["Tonight's pick", '#2', '#3']);
    await expect(up(page, 'The Lighthouse Heist')).toHaveAttribute('aria-pressed', 'true');
    await expectTicketMatchesTop(page, 'The Lighthouse Heist', 'Thriller', '+3', 'lighthouse');
    await expect(page.locator('#demo-status')).toHaveText('The Lighthouse Heist: +3, number 1 in the queue.');
    await expect(up(page, 'The Lighthouse Heist')).toBeFocused(); // the card moved, the focus stayed
  });

  test('clicking the same vote again clears it; the other thumb replaces it', async ({ page }) => {
    await page.goto('/index.php');
    const [plus, minus] = [up(page, 'Midnight Orbit'), down(page, 'Midnight Orbit')];

    await minus.click();
    expect(await order(page)).toEqual(['The Lighthouse Heist', 'Midnight Orbit', 'Cactus Summer']);
    await minus.click();                       // cleared: the tie goes back to the original order
    expect(await order(page)).toEqual(START);
    expect(await scores(page)).toEqual(['+2', '+2', '0']);
    await expect(minus).toHaveAttribute('aria-pressed', 'false');
    await expectTicketMatchesTop(page, 'Midnight Orbit', 'Sci-Fi', '+2', 'orbit');

    await plus.click();
    expect(await scores(page)).toEqual(['+3', '+2', '0']);
    await minus.click();                       // one vote per card: +3 becomes +1, never both
    expect(await scores(page)).toEqual(['+2', '+1', '0']);
    await expect(plus).toHaveAttribute('aria-pressed', 'false');
    await expect(minus).toHaveAttribute('aria-pressed', 'true');
  });

  test('a negative score, and the keyboard works', async ({ page }) => {
    await page.goto('/index.php');
    await down(page, 'Cactus Summer').focus();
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
    await down(page, 'Midnight Orbit').click();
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
  await expect(page.locator('h1')).toHaveText('Stop debating. Start watching.');
  await expect(page.locator('#top-picks-heading')).toHaveText('Top picks in Friday Movie Night');
  await expect(page.locator('.how h2')).toHaveText('How WatchParty works');
  await expect(page.locator('.v-hero, .v-demo, .v-steps, .v-cta, #steps-slides')).toHaveCount(0);
});
