// The layout of groups.php: a card per group with fanned posters, then the two forms.
const { test, expect } = require('@playwright/test');
const { login, uniqueUsername } = require('../helpers/users');
const { execTestDb, queryTestDb } = require('../helpers/db');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const card = (page, name) => page.locator('.group-card', { has: page.locator('h2', { hasText: new RegExp(`^${name}$`) }) });
const posters = (page, name) => card(page, name).locator('.fan-poster');
let codes = 0;

// A new user (password popcorn42), logged in. groups: { name: [[title, poster, score, status], ...] }
async function memberWith(page, groups) {
  const username = uniqueUsername('cards');
  execTestDb(`INSERT INTO users (username, email, password_hash)
              SELECT '${username}', '${username}@example.com', password_hash FROM users WHERE username = 'sam';`);
  const me = `(SELECT user_id FROM users WHERE username = '${username}')`;
  const ids = {};
  for (const [name, titles] of Object.entries(groups)) {
    const code = `${Date.now().toString(36).slice(-4)}${String(codes++).padStart(2, '0')}`.toUpperCase();
    execTestDb(`INSERT INTO watch_groups (name, join_code, owner_id) VALUES ('${name}', '${code}', ${me}); SET @g = LAST_INSERT_ID();
      INSERT INTO group_members (group_id, user_id, joined_at) VALUES (@g, ${me}, '2026-01-01');
      ${titles.map(([title, poster, score = 0, status = 'queued'], i) => `
        INSERT INTO titles (media_type, name, poster_path) VALUES ('movie', '${title}', ${poster ? `'${poster}'` : 'NULL'});
        INSERT INTO group_titles (group_id, title_id, added_by, status, added_at) VALUES (@g, LAST_INSERT_ID(), ${me}, '${status}', '2026-01-01 10:0${i}:00');
        ${score ? `INSERT INTO votes (group_title_id, user_id, value) VALUES (LAST_INSERT_ID(), ${me}, ${score});` : ''}`).join('')}`);
    ids[name] = Number(queryTestDb(`SELECT group_id FROM watch_groups WHERE join_code = '${code}'`)[0].group_id);
  }
  await login(page, username, 'popcorn42');
  return { username, ids };
}

test('cards show the top 3 queued titles in ranked order, #1 in front; fewer or none also work', async ({ page }) => {
  const { username, ids } = await memberWith(page, {
    Five: [['F1', null, -1], ['F2'], ['F3', null, 1], ['F4'], ['F5'], ['Seen', null, 1, 'watched']],
    Two: [['T1'], ['T2']], One: [['O1']], None: [['Old', null, 0, 'watched']],
  });
  await expect(page.locator('.group-card h2')).toHaveText(['Five', 'None', 'One', 'Two']); // A to Z
  await expect(posters(page, 'Five')).toHaveText(['F3', 'F2', 'F4']); // votes, then earliest added
  await expect(posters(page, 'Two')).toHaveText(['T1', 'T2']);
  await expect(posters(page, 'One')).toHaveText(['O1']);
  await expect(posters(page, 'None')).toHaveCount(0);
  await expect(card(page, 'None')).toContainText('Nothing queued yet');
  await expect(page.locator('.group-card', { hasText: 'Nothing queued yet' })).toHaveCount(1);

  // They overlap, and what you see in the middle of the overlap is #1.
  await card(page, 'Five').scrollIntoViewIfNeeded();
  const [first, second, third] = await Promise.all([0, 1, 2].map((i) => posters(page, 'Five').nth(i).boundingBox()));
  expect(second.x).toBeLessThan(first.x);
  expect(second.x + second.width).toBeGreaterThan(first.x + 5);
  expect(third.x + third.width).toBeGreaterThan(first.x + first.width);
  expect(third.x).toBeLessThan(first.x + first.width - 5);
  for (const x of [first.x + 3, first.x + first.width - 3]) {
    expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py).closest('.fan-poster').textContent, [x, first.y + first.height / 2])).toBe('F3');
  }

  // The whole card is one link.
  await expect(card(page, 'Five')).toHaveAttribute('href', `group.php?id=${ids.Five}`);
  await expect(card(page, 'Five').locator('a, button')).toHaveCount(0);
  await expect(card(page, 'Five')).toContainText(`${username} (you)`);
  await card(page, 'Five').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('h1')).toHaveText('Five');
});

test('posters: shown if there is one; a missing or broken one leaves the title box', async ({ page }) => {
  await page.route('https://image.tmdb.org/**', (route) => (
    route.request().url().endsWith('/good.png') ? route.fulfill({ contentType: 'image/png', body: PNG }) : route.abort()));
  await memberWith(page, { Mix: [['Good', '/good.png'], ['Broken', '/broken.png'], ['Plain']] });
  const img = posters(page, 'Mix').nth(0).locator('img');
  await expect(img).toHaveAttribute('src', 'https://image.tmdb.org/t/p/w342/good.png');
  await expect.poll(() => img.evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  for (const [i, name] of [[1, 'Broken'], [2, 'Plain']]) {
    await expect(posters(page, 'Mix').nth(i).locator('img')).toHaveCount(0);
    await expect(posters(page, 'Mix').nth(i)).toHaveText(name);
  }
});

test('only my groups, with usernames in joining order; no emails and no join codes', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');
  await expect(card(page, 'Friday Movie Night').locator('p')).toHaveText('Members: maya (you), jordan, sam');
  await expect(page.locator('main')).not.toContainText('Apartment 4B');
  const html = await page.content();
  expect(html).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  for (const { join_code: code } of queryTestDb('SELECT join_code FROM watch_groups WHERE group_id IN (1, 2)')) {
    expect(html).not.toContain(code);
  }
});

test('titles and group names with HTML are shown as text', async ({ page }) => {
  await memberWith(page, { '<i>Night</i>': [['<b>Bold</b>']] });
  await expect(page.locator('.group-card h2')).toHaveText('<i>Night</i>');
  await expect(page.locator('.fan-poster')).toHaveText('<b>Bold</b>');
  await expect(page.locator('.group-card i, .group-card b')).toHaveCount(0);
});

test('the join code box starts empty, with no example; a wrong code stays so it can be corrected', async ({ page }) => {
  await memberWith(page, { Solo: [] });
  const box = page.locator('#join_code');
  await expect(box).toHaveValue('');
  expect(await box.getAttribute('placeholder')).toBeNull();
  await box.fill('abc');
  await page.click('input[value="Join group"]');
  await expect(page.locator('.error-box')).toBeVisible();
  await expect(box).toHaveValue('ABC');
  await page.goto('/groups.php');
  await expect(box).toHaveValue('');
});

test('in no group: a welcome, then the forms, no cards', async ({ page }) => {
  await memberWith(page, {});
  await expect(page.locator('main h2')).toHaveText(['Welcome to WatchParty', 'Join a group', 'Create a group']);
  await expect(page.locator('.group-grid')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Create a group for your friends');
});

test('forms side by side on a computer, stacked on a phone; no sideways scrolling; easy to tap', async ({ page }) => {
  const long = 'W'.repeat(50);
  const { username, ids } = await memberWith(page, { [long]: [['T'.repeat(80)], ['Two'], ['Three']], Short: [] });
  const names = Array.from({ length: 19 }, (_, i) => `${username}${String.fromCharCode(97 + i)}`.padEnd(30, 'w'));
  execTestDb(names.map((n) => `INSERT INTO users (username, email, password_hash) VALUES ('${n}', '${n}@example.com', 'x');
    INSERT INTO group_members (group_id, user_id) VALUES (${ids[long]}, LAST_INSERT_ID());`).join('\n'));
  await page.goto(`/group.php?id=${ids[long]}`); // so its card has the "Last visited" tag
  await page.goto('/groups.php');
  for (const width of [320, 375, 640, 641, 800, 801, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), String(width)).toBeLessThanOrEqual(0);
    const [join, create] = [await page.locator('#join_code').boundingBox(), await page.locator('#group_name').boundingBox()];
    if (width > 640) {
      expect(create.x).toBeGreaterThan(join.x + join.width);
      expect(Math.abs(create.y - join.y)).toBeLessThanOrEqual(1);
    } else {
      expect(create.y).toBeGreaterThan(join.y + join.height);
    }
    if (width > 375) { continue; }
    for (const control of await page.locator('main a:visible, main input:visible').all()) {
      expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  }
  await expect(card(page, long).locator('.badge')).toHaveText('Last visited');
});

test('Join is a white card with a navy button, Create a navy card with a gold one; focus shows on both', async ({ page }) => {
  await memberWith(page, { Solo: [] });
  await expect(page.locator('main')).not.toContainText('Create a group for your friends');
  const [WHITE, NAVY, GOLD] = ['rgb(255, 255, 255)', 'rgb(24, 27, 52)', 'rgb(255, 200, 74)'];
  const [join, create] = [page.locator('.join-card'), page.locator('.create-card')];
  await expect(join).toHaveCSS('background-color', WHITE);
  await expect(join.locator('.btn')).toHaveCSS('background-color', NAVY);
  await expect(join.locator('.btn')).toHaveCSS('color', WHITE);
  await expect(create).toHaveCSS('background-color', NAVY);
  await expect(create.locator('h2')).toHaveCSS('color', WHITE);
  await expect(create.locator('label')).toHaveCSS('color', WHITE);
  await expect(create.locator('.btn')).toHaveCSS('background-color', GOLD);
  await expect(create.locator('.btn')).toHaveCSS('color', NAVY);
  await expect(page.locator('#join_code')).toHaveCSS('text-transform', 'uppercase');
  await expect(page.locator('#group_name')).toHaveCSS('text-transform', 'none');

  // With Tab: a navy outline on the white card, a gold one on the navy card.
  await page.locator('#join_code').focus();
  for (const [selector, color] of [['#join_code', NAVY], ['.join-card .btn', NAVY], ['#group_name', GOLD], ['.create-card .btn', GOLD]]) {
    await expect(page.locator(selector)).toBeFocused();
    await expect(page.locator(selector)).toHaveCSS('outline-style', 'solid');
    await expect(page.locator(selector)).toHaveCSS('outline-color', color);
    await page.keyboard.press('Tab');
  }
});
