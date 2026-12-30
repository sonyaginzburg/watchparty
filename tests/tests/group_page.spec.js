// The layout of group.php: heading, invite card, queue cards, watched list.
const { test, expect } = require('@playwright/test');
const { login, createGroup, voteCounts } = require('../helpers/users');
const { execTestDb } = require('../helpers/db');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const card = (page, name) => page.locator('.queue-card', { has: page.locator('h3', { hasText: name }) });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// A new group of sam's. titles: [name, extra title columns, reason, status]
async function setup(page, titles) {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, `Layout ${Date.now()}`);
  const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
  execTestDb(titles.map(([name, t = {}, reason, status = 'queued'], i) => `
    INSERT INTO titles (media_type, name, release_year, genre_id, poster_path)
    VALUES (${q(t.type || 'movie')}, ${q(name)}, ${q(t.year)}, ${t.genre ? `(SELECT genre_id FROM genres WHERE name = ${q(t.genre)})` : 'NULL'}, ${q(t.poster)});
    INSERT INTO group_titles (group_id, title_id, added_by, reason, status, watched_at, added_at)
    VALUES (${groupId}, LAST_INSERT_ID(), 3, ${q(reason)}, '${status}', ${status === 'watched' ? "'2026-01-02 20:00:00'" : 'NULL'}, '2026-01-01 10:0${i}:00');`).join('\n'));
  return groupId;
}

test('top to bottom: back button, name, members, invite card, queue, watched, leave', async ({ page }) => {
  const groupId = await setup(page, [['One'], ['Done', {}, null, 'watched']]);
  await page.goto(`/group.php?id=${groupId}`);
  const back = page.getByRole('link', { name: 'All your groups' });
  await expect(back).toHaveAttribute('href', 'groups.php');
  await expect(back).toHaveClass(/\bbtn\b/);
  const tops = [];
  for (const s of ['.back-row', 'h1', '.group-members', '.queue-head', '.queue-list', '.watched-list', '.leave-group']) {
    tops.push((await page.locator(`main ${s}`).boundingBox()).y);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await expect(page.locator('main h2')).toHaveText(['Up next', 'Watched']);

  // On a computer the invite card is to the right of the name.
  const [name, invite] = [await page.locator('.group-title').boundingBox(), await page.locator('.invite-card').boundingBox()];
  expect(invite.x).toBeGreaterThanOrEqual(name.x + name.width);
  await expect(page.locator('.invite-card')).toContainText('Invite friends with this code');
  await expect(page.locator('main table')).toHaveCount(0);
});

test('a card shows the details we have, and leaves out what we do not', async ({ page }) => {
  const groupId = await setup(page, [
    ['Full', { type: 'show', year: 2021, genre: 'Comedy' }, 'Everyone laughed <b>a lot</b>'],
    ['Bare <i>x</i>'],
    ['Old', { year: 1999, genre: 'Comedy' }, null, 'watched'],
  ]);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(card(page, 'Full').locator('.queue-info p')).toHaveText([
    "Tonight's pick", 'TV show · 2021 · Comedy', 'Added by sam', 'Why watch it: Everyone laughed <b>a lot</b>']);
  await expect(card(page, 'Bare').locator('h3')).toHaveText('Bare <i>x</i>'); // HTML is shown as text
  await expect(card(page, 'Bare').locator('.queue-info p')).toHaveText(['Movie', 'Added by sam']);
  await expect(page.locator('.watched-list li')).toContainText('Movie · 1999 · Comedy · Watched Jan 2, 2026 · Added by sam');
  expect(await voteCounts(page.locator('.watched-list li'))).toBe('0/0');

  await page.goto('/group.php?id=1');
  await expect(card(page, 'Parasite')).toContainText('Streaming on Hulu, Max');
});

test("only the first card is Tonight's pick, and it moves with the votes", async ({ page }) => {
  const groupId = await setup(page, [['First'], ['Second']]);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(page.locator('.queue-card.is-top h3')).toHaveText(['First']);
  await card(page, 'Second').getByRole('button', { name: /^Vote up/ }).click();
  await expect(page.locator('.queue-card h3')).toHaveText(['Second', 'First']);
  await expect(page.locator('.queue-card.is-top h3')).toHaveText(['Second']);
  await expect(page.locator('.pick-label')).toHaveCount(1);
  await expect(card(page, 'Second')).toHaveCSS('border-top-color', 'rgb(255, 200, 74)'); // --butter
  await expect(card(page, 'First')).not.toHaveCSS('border-top-color', 'rgb(255, 200, 74)');
});

test('posters: shown if there is one; a missing or broken one leaves the title box', async ({ page }) => {
  await page.route('https://image.tmdb.org/**', (route) => (
    route.request().url().endsWith('/good.png') ? route.fulfill({ contentType: 'image/png', body: PNG }) : route.abort()));
  const groupId = await setup(page, [['Good', { poster: '/good.png' }], ['Broken', { poster: '/broken.png' }], ['None']]);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(card(page, 'Good').locator('.queue-poster img')).toHaveAttribute('src', 'https://image.tmdb.org/t/p/w342/good.png');
  expect(await card(page, 'Good').locator('.queue-poster img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  for (const name of ['Broken', 'None']) {
    await expect(card(page, name).locator('.queue-poster img')).toHaveCount(0);
    await expect(card(page, name).locator('.queue-poster')).toHaveText(name);
  }
});

test('no sideways scrolling from 320 to 1280px, and buttons are at least 44px on a phone', async ({ page }) => {
  const long = 'W'.repeat(60);
  const groupId = await setup(page, [[long, { genre: 'Comedy' }, 'r'.repeat(120)], ['Short'], [`${long}2`, {}, null, 'watched']]);
  await page.goto(`/group.php?id=${groupId}`);
  const id = await card(page, 'Short').locator('input[name="group_title_id"]').first().inputValue();
  for (const url of [`/group.php?id=${groupId}`, `/group.php?id=${groupId}&confirm_newcode=1`, `/group.php?id=${groupId}&confirm_remove=${id}`, `/group.php?id=${groupId}&confirm_watch=${id}`]) {
    await page.goto(url);
    for (const width of [320, 375, 640, 768, 860, 861, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await overflow(page), `${url} at ${width}`).toBeLessThanOrEqual(0);
      if (width > 375) { continue; }
      for (const control of await page.locator('main a:visible, main button:visible, main input:visible').all()) {
        const box = await control.boundingBox();
        expect(Math.min(box.width, box.height), await control.innerText()).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test('every action works with the keyboard alone, in reading order, and names its title', async ({ page }) => {
  const groupId = await setup(page, [['Alpha'], ['Beta']]);
  await page.goto(`/group.php?id=${groupId}`);
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a.getAttribute('aria-label') || a.textContent.trim(); });
  const tabTo = async (name) => {
    for (let i = 0; i < 40; i++) { if (await focused() === name) { return; } await page.keyboard.press('Tab'); }
    throw new Error(`never reached ${name}`);
  };
  await page.locator('.back-row a').focus();
  const order = [];
  for (let i = 0; i < 14; i++) { order.push(await focused()); await page.keyboard.press('Tab'); }
  const each = (t) => [`Vote up for ${t}`, `Vote down for ${t}`, `Clear my vote for ${t}`, `Mark ${t} as watched`, `Remove ${t}`];
  expect(order.map((t) => t.replace(/^[←+] /, ''))).toEqual(['All your groups', 'Copy join code', 'Get a new code', 'Add a title', ...each('Alpha'), ...each('Beta')]);

  await page.locator('.back-row a').focus();
  await tabTo('Vote up for Beta');
  expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('.queue-card h3')).toHaveText(['Beta', 'Alpha']);
  await tabTo('Mark Beta as watched');
  await page.keyboard.press('Enter');
  await expect(card(page, 'Beta')).toContainText('When did you watch it?');
  await tabTo('Save the date for Beta');
  await page.keyboard.press('Enter');
  await expect(page.locator('.watched-list')).toContainText('Beta');
  await tabTo('Remove Alpha');
  await page.keyboard.press('Enter');
  await expect(card(page, 'Alpha')).toContainText('Remove this title?');
  await tabTo('Yes, remove Alpha');
  await page.keyboard.press('Enter');
  await expect(page.locator('.queue-card')).toHaveCount(0);
  await tabTo('Get a new code');
  await page.keyboard.press('Enter');
  await expect(page.locator('.invite-card')).toContainText('Replace the join code?');
});
