const { test, expect } = require('@playwright/test');
const { login, createGroup, createdJoinCode, uniqueUsername } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const EMAIL = /[\w.+-]+@[\w-]+\.[a-z]{2,}/i;

async function join(page, username, password, code) {
  await login(page, username, password);
  await page.goto('/groups.php');
  await page.fill('#join_code', code);
  await page.click('input[value="Join group"]');
  await expect(page.locator('.flash.notice-success')).toContainText('You joined');
}

const line = (page) => page.locator('.group-members');

test('one line of members, with (you) after my own name; no badges, count or joined dates', async ({ page }) => {
  for (const [me, password, text] of [
    ['maya', 'watchparty123', 'Members: maya (you), jordan, sam'], // same joined time: user_id decides
    ['jordan', 'movienight', 'Members: maya, jordan (you), sam'],
  ]) {
    await login(page, me, password);
    await page.goto('/group.php?id=1'); // Friday Movie Night
    await expect(line(page)).toHaveText(text);
    await expect(page.locator('main .badge')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/\bjoined\b|\d+ members?\b/i);
  }
});

test('no email address or password hash anywhere in the page', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');
  await page.goto('/group.php?id=1');
  await expect(line(page)).toBeVisible();

  const html = await page.content();
  expect(html).not.toMatch(EMAIL);
  for (const user of queryTestDb('SELECT email, password_hash FROM users WHERE user_id IN (1, 2, 3)')) {
    expect(html).not.toContain(user.email);
    expect(html).not.toContain(user.password_hash);
  }
});

test('earliest joined comes first, whoever created the group', async ({ page }) => {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, `Members Order ${Date.now()}`);
  const code = await createdJoinCode(page);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(line(page)).toHaveText('Members: sam (you)');

  await join(page, 'maya', 'watchparty123', code);
  await join(page, 'jordan', 'movienight', code);
  // jordan (2) joined before maya (1), and both before sam (3), who created it.
  execTestDb(`UPDATE group_members SET joined_at = '2025-03-05 12:00:00' WHERE group_id = ${groupId} AND user_id = 2;
              UPDATE group_members SET joined_at = '2025-04-06 12:00:00' WHERE group_id = ${groupId} AND user_id = 1;`);

  await page.goto(`/group.php?id=${groupId}`);
  await expect(line(page)).toHaveText('Members: jordan (you), maya, sam');
});

test('a non-member is redirected and never sees the list; a visitor goes to login', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');

  // The redirect response itself must not carry the list either.
  const response = await page.request.get('/group.php?id=2', { maxRedirects: 0 }); // Apartment 4B
  expect(response.status()).toBe(302);
  expect(await response.text()).not.toMatch(/group-members|jordan|sam/);

  await page.goto('/group.php?id=2');
  await expect(page).toHaveURL(/groups\.php$/);
  await expect(page.locator('.flash.notice-warn')).toHaveText("You don't have access to that group.");
  await expect(line(page)).toHaveCount(0);

  await page.goto('/logout.php');
  await page.goto('/group.php?id=2');
  await expect(page).toHaveURL(/login\.php$/);
});

test('All titles stays private: no member list or usernames', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');
  await page.goto('/titles_all.php');
  await expect(page.locator('.group-members, .member-name')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/jordan|\bsam\b/);
});

test('20 members with 30-character names fit on a phone', async ({ page }) => {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, `Members Phone ${Date.now()}`);
  const tag = uniqueUsername('w');
  const longNames = Array.from({ length: 19 }, (_, i) => `${tag}${String.fromCharCode(97 + i)}`.padEnd(30, 'w'));
  execTestDb(longNames.map((n) => `INSERT INTO users (username, email, password_hash) VALUES ('${n}', '${n}@example.com', 'x');
    INSERT INTO group_members (group_id, user_id) VALUES (${groupId}, LAST_INSERT_ID());`).join('\n'));

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/group.php?id=${groupId}`);
  await expect(page.locator('.member-name')).toHaveCount(20);
  await expect(line(page)).toContainText(longNames[18]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
