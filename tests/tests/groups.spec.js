const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, createGroup, createdJoinCode } = require('../helpers/users');
const { queryTestDb, execTestDb, holdTestDb } = require('../helpers/db');

test.describe('create a group', () => {
  test('a valid name creates the group and shows a join code', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/groups.php');

    const groupName = `Sam Create Test ${Date.now()}`;
    await page.fill('#group_name', groupName);
    await page.click('input[value="Create group"]');

    await expect(page).toHaveURL(/groups\.php$/);
    await expect(page.locator('.flash.notice-success')).toContainText(`Group "${groupName}" created. Share join code`);
    const code = await createdJoinCode(page);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
    const card = page.locator('.group-card', { hasText: groupName });
    await expect(card).toHaveCount(1);
    await expect(card).not.toContainText(code); // the code is on the group page, not on the card
  });

  test('a too-short name shows an error and keeps the typed text', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/groups.php');

    // The field's minlength="3" matches the server's own minimum, so the
    // browser's native validation would block this submission before it
    // ever reaches groups.php. Remove it so we actually exercise (and can
    // verify) the server-side check, which is the point of this test.
    await page.locator('#group_name').evaluate((el) => el.removeAttribute('minlength'));
    await page.fill('#group_name', 'ab');
    await page.click('input[value="Create group"]');

    await expect(page.locator('.error-box')).toContainText('3 to 50 characters');
    await expect(page.locator('#group_name')).toHaveValue('ab');
  });
});

test.describe('join a group', () => {
  test('a lowercase join code works for a brand-new group', async ({ page }) => {
    // Create a fresh group as one user so this test never touches the
    // seeded groups/memberships that other tests rely on.
    await login(page, 'sam', 'popcorn42');
    await page.goto('/groups.php');
    const groupName = `Lowercase Target ${Date.now()}`;
    await page.fill('#group_name', groupName);
    await page.click('input[value="Create group"]');
    const code = await createdJoinCode(page);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);

    await page.goto('/logout.php');
    await login(page, 'maya', 'watchparty123');
    await page.goto('/groups.php');
    await page.fill('#join_code', code.toLowerCase());
    await page.click('input[value="Join group"]');

    await expect(page).toHaveURL(/groups\.php$/);
    await expect(page.locator('.flash.notice-success')).toHaveText(`You joined ${groupName}.`);
  });

  test('an unknown code shows a clear error', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/groups.php');

    await page.fill('#join_code', 'NQPZ7W');
    await page.click('input[value="Join group"]');

    await expect(page.locator('.error-box')).toContainText("That join code didn't work. Check it with the person who shared it.");
    await expect(page.locator('#join_code')).toHaveValue('NQPZ7W');
  });

  test('a code for a group you already belong to shows an error', async ({ page }) => {
    // Jordan is already in Apartment 4B (seeded, join code KHZ5RA).
    await login(page, 'jordan', 'movienight');
    await page.goto('/groups.php');

    await page.fill('#join_code', 'KHZ5RA');
    await page.click('input[value="Join group"]');

    await expect(page.locator('.error-box')).toContainText("already a member");
  });
});

test.describe('join-code privacy', () => {
  test('the old ?created= / ?joined= URLs show nothing (notices are one-time flashes now)', async ({ page }) => {
    // Apartment 4B (group_id 2) is seeded with jordan and sam as
    // members. Maya is never added to it by any test, so this must stay a
    // "not my group" case regardless of test order.
    await login(page, 'maya', 'watchparty123');
    await page.goto('/groups.php?created=2');
    await expect(page.locator('.notice-success')).toHaveCount(0);
    await page.goto('/groups.php?joined=2');

    await expect(page.locator('.notice-success')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('KHZ5RA');
  });
});

test.describe('login required', () => {
  test('groups.php redirects to login when logged out', async ({ page }) => {
    await page.goto('/groups.php');
    await expect(page).toHaveURL(/login\.php$/);
  });
});

test.describe('at most 20 members', () => {
  // Invented people with sam's password.
  function makeUsers(howMany) {
    const names = Array.from({ length: howMany }, (_, i) => uniqueUsername(`f${i}x`));
    execTestDb(names.map((n) => `INSERT INTO users (username, email, password_hash)
      SELECT '${n}', '${n}@example.com', password_hash FROM users WHERE username = 'sam';`).join('\n'));
    return names;
  }
  // A new group of sam's with this many members in all.
  async function groupOf(page, members) {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Full ${Date.now()}`);
    const code = await createdJoinCode(page);
    const names = makeUsers(members - 1);
    execTestDb(`INSERT INTO group_members (group_id, user_id) SELECT ${groupId}, user_id FROM users
                WHERE username IN (${names.map((n) => `'${n}'`).join(',')});`);
    return { groupId, code, names };
  }
  const size = (groupId) => Number(queryTestDb(`SELECT COUNT(*) AS n FROM group_members WHERE group_id = ${groupId}`)[0].n);
  async function tryToJoin(page, username, code) {
    await login(page, username, 'popcorn42');
    await page.goto('/groups.php');
    await page.fill('#join_code', code);
    await page.click('input[value="Join group"]');
  }

  test('the 20th person gets in, the 21st sees "This group is full", and it is not a wrong code', async ({ page }) => {
    const { groupId, code } = await groupOf(page, 19);
    const [twentieth, late] = makeUsers(2);
    await tryToJoin(page, twentieth, code);
    await expect(page.locator('.flash.notice-success')).toContainText('You joined');
    expect(size(groupId)).toBe(20);

    await tryToJoin(page, late, code);
    await expect(page.locator('.error-box li')).toHaveText('This group is full. A group can have at most 20 members.');
    expect(size(groupId)).toBe(20);
    expect(queryTestDb(`SELECT a.user_id FROM join_attempts a JOIN users u ON u.user_id = a.user_id WHERE u.username = '${late}'`)).toEqual([]);

    // Someone leaves: there is room again.
    execTestDb(`DELETE m FROM group_members m JOIN users u ON u.user_id = m.user_id WHERE m.group_id = ${groupId} AND u.username = '${twentieth}';`);
    await tryToJoin(page, late, code);
    await expect(page.locator('.flash.notice-success')).toContainText('You joined');
  });

  test('members of a full group are never blocked, even in one that is already over 20', async ({ page }) => {
    const { groupId, code, names } = await groupOf(page, 22);
    execTestDb(`INSERT INTO group_titles (group_id, title_id, added_by) VALUES (${groupId}, 1, 3);`);
    await tryToJoin(page, names[20], code);
    await expect(page.locator('.error-box li')).toHaveText("You're already a member of that group.");
    await page.goto(`/group.php?id=${groupId}`);
    await expect(page.locator('.group-members .member-name')).toHaveCount(22);
    await page.getByRole('button', { name: /^Vote up/ }).click();
    await expect(page.locator('.vote-btn.vote-up')).toHaveClass(/is-active/);
    expect(size(groupId)).toBe(22);
  });

  test('two people joining at the same moment: only one gets the last place', async ({ page, browser }) => {
    const { groupId, code } = await groupOf(page, 19);
    // Two servers, because one PHP test server answers one request at a time.
    const people = await Promise.all(makeUsers(2).map(async (username, i) => {
      const context = await browser.newContext({ baseURL: ['http://127.0.0.1:8081', 'http://127.0.0.1:8083'][i] });
      const p = await context.newPage();
      await login(p, username, 'popcorn42');
      await p.goto('/groups.php');
      return { p, csrf: await p.locator('input[name="csrf"]').first().inputValue() };
    }));
    // The group's row is locked until both requests are waiting for it.
    const finished = await holdTestDb(`SELECT group_id FROM watch_groups WHERE group_id = ${groupId} FOR UPDATE`);
    const answers = await Promise.all(people.map(async ({ p, csrf }) =>
      (await p.request.post('/groups.php', { form: { csrf, action: 'join', join_code: code } })).text()));
    await finished();
    expect(answers.filter((html) => html.includes('You joined'))).toHaveLength(1);
    expect(answers.filter((html) => html.includes('This group is full.'))).toHaveLength(1);
    expect(size(groupId)).toBe(20);
    for (const { p } of people) { await p.context().close(); }
  });
});
