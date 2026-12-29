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

function names(page) {
  return page.locator('.member-list .member-name').allInnerTexts();
}

function row(page, username) {
  return page.locator('.member-list li').filter({
    has: page.locator('.member-name', { hasText: new RegExp(`^${username}$`) }),
  });
}

test('members see usernames, the Owner badge, their own You marker, joined dates and the count', async ({ page }) => {
  for (const [me, password] of [['maya', 'watchparty123'], ['jordan', 'movienight']]) {
    await login(page, me, password);
    await page.goto('/group.php?id=1'); // Friday Movie Night: maya owns it, jordan and sam are members

    expect(await names(page)).toEqual(['maya', 'jordan', 'sam']); // same joined time: user_id decides
    await expect(page.locator('.member-count')).toHaveText('3 members');

    await expect(page.locator('.member-list .badge', { hasText: 'Owner' })).toHaveCount(1);
    await expect(row(page, 'maya')).toContainText('Owner');
    await expect(page.locator('.member-list .badge', { hasText: 'You' })).toHaveCount(1);
    await expect(row(page, me)).toContainText('You');

    for (const text of await page.locator('.member-joined').allInnerTexts()) {
      expect(text).toMatch(/^Joined [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    }
  }
});

test('no email address or password hash anywhere in the page', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');
  await page.goto('/group.php?id=1');
  await expect(page.locator('.member-list')).toBeVisible();

  const html = await page.content();
  expect(html).not.toMatch(EMAIL);
  for (const user of queryTestDb('SELECT email, password_hash FROM users WHERE user_id IN (1, 2, 3)')) {
    expect(html).not.toContain(user.email);
    expect(html).not.toContain(user.password_hash);
  }
});

test('owner comes first, then earliest joined, with the date from the database', async ({ page }) => {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, `Members Order ${Date.now()}`);
  const code = await createdJoinCode(page);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(page.locator('.member-count')).toHaveText('1 member'); // singular

  await join(page, 'maya', 'watchparty123', code);
  await join(page, 'jordan', 'movienight', code);
  // jordan (2) joined before maya (1), and both before the owner, sam (3).
  execTestDb(`UPDATE group_members SET joined_at = '2025-03-05 12:00:00' WHERE group_id = ${groupId} AND user_id = 2;
              UPDATE group_members SET joined_at = '2025-04-06 12:00:00' WHERE group_id = ${groupId} AND user_id = 1;`);

  await page.goto(`/group.php?id=${groupId}`);
  expect(await names(page)).toEqual(['sam', 'jordan', 'maya']);
  await expect(page.locator('.member-count')).toHaveText('3 members');
  await expect(row(page, 'jordan').locator('.member-joined')).toHaveText('Joined Mar 5, 2025');
});

test('a non-member is redirected and never sees the list; a visitor goes to login', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');

  // The redirect response itself must not carry the list either.
  const response = await page.request.get('/group.php?id=2', { maxRedirects: 0 }); // Apartment 4B
  expect(response.status()).toBe(302);
  expect(await response.text()).not.toMatch(/member-list|jordan|sam/);

  await page.goto('/group.php?id=2');
  await expect(page).toHaveURL(/groups\.php$/);
  await expect(page.locator('.flash.notice-warn')).toHaveText("You don't have access to that group.");
  await expect(page.locator('.member-list')).toHaveCount(0);

  await page.goto('/logout.php');
  await page.goto('/group.php?id=2');
  await expect(page).toHaveURL(/login\.php$/);
});

test('All titles stays private: no member list or usernames', async ({ page }) => {
  await login(page, 'maya', 'watchparty123');
  await page.goto('/titles_all.php');
  await expect(page.locator('.member-list, .member-count')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/jordan|\bsam\b/);
});

test('a 30-character username does not make the page scroll sideways on a phone', async ({ page }) => {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, `Members Phone ${Date.now()}`);
  const longName = uniqueUsername('w').padEnd(30, 'w');
  execTestDb(`INSERT INTO users (username, email, password_hash) VALUES ('${longName}', '${longName}@example.com', 'x');
              INSERT INTO group_members (group_id, user_id) SELECT ${groupId}, user_id FROM users WHERE username = '${longName}';`);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`/group.php?id=${groupId}`);
  await expect(row(page, longName)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
