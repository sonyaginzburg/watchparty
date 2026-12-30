const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, createGroup, createdJoinCode, voteCounts } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const PASSWORD = 'popcorn42';

// Invented people for each test, so the demo members never leave anything.
// They reuse sam's password hash, which avoids filling in the register form.
function makeUser(prefix) {
  const username = uniqueUsername(prefix);
  execTestDb(`INSERT INTO users (username, email, password_hash)
              SELECT '${username}', '${username}@example.com', password_hash FROM users WHERE username = 'sam';`);
  const [{ user_id }] = queryTestDb(`SELECT user_id FROM users WHERE username = '${username}'`);
  return { username, id: Number(user_id) };
}

async function join(page, user, code) {
  await login(page, user.username, PASSWORD);
  await page.goto('/groups.php');
  await page.fill('#join_code', code);
  await page.click('input[value="Join group"]');
  await expect(page.locator('.flash.notice-success')).toContainText('You joined');
}

// A new group: its creator and the given members, in joining order.
async function setupGroup(page, ...members) {
  const creator = makeUser('own');
  const name = `Leave ${uniqueUsername('g')}`;
  await login(page, creator.username, PASSWORD);
  const groupId = await createGroup(page, name);
  const code = await createdJoinCode(page);
  for (const member of members) {
    await join(page, member, code);
  }
  return { creator, name, groupId, code };
}

// Puts a catalog title on the group's list with the given votes ([user, +1/-1]).
function addEntry(groupId, titleId, addedBy, status, votes) {
  execTestDb(`INSERT INTO group_titles (group_id, title_id, added_by, status, watched_at)
              VALUES (${groupId}, ${titleId}, ${addedBy.id}, '${status}', ${status === 'watched' ? 'NOW()' : 'NULL'});`);
  const [{ id }] = queryTestDb(
    `SELECT group_title_id AS id FROM group_titles WHERE group_id = ${groupId} AND title_id = ${titleId}`
  );
  for (const [user, value] of votes) {
    execTestDb(`INSERT INTO votes (group_title_id, user_id, value) VALUES (${id}, ${user.id}, ${value});`);
  }
  return Number(id);
}

function count(from) {
  return Number(queryTestDb(`SELECT COUNT(*) AS n FROM ${from}`)[0].n);
}

// The user_ids in a group, lowest first.
function members(groupId) {
  return queryTestDb(`SELECT user_id FROM group_members WHERE group_id = ${groupId} ORDER BY user_id`).map((r) => Number(r.user_id));
}

async function getCsrf(page) {
  await page.goto('/groups.php');
  return page.locator('input[name="csrf"]').first().inputValue();
}

function postLeave(page, form) {
  return page.request.post('/leave_group.php', { form, maxRedirects: 0 });
}

test('a member leaves: confirmation, notice, no access, votes and titles handled, can rejoin', async ({ page }) => {
  const leaver = makeUser('mem');
  const { creator, name, groupId, code } = await setupGroup(page, leaver);
  const queued = addEntry(groupId, 1, leaver, 'queued', [[creator, 1], [leaver, 1]]);
  const watched = addEntry(groupId, 2, leaver, 'watched', [[creator, 1], [leaver, 1]]);
  // A vote in another group must survive.
  const other = await setupGroup(page, leaver);
  const elsewhere = addEntry(other.groupId, 1, leaver, 'queued', [[leaver, 1]]);

  await login(page, leaver.username, PASSWORD);
  await page.goto(`/group.php?id=${groupId}`);
  await page.click('a:has-text("Leave group")');
  await expect(page).toHaveURL(/confirm_leave=1$/);
  await expect(page.locator('h1')).toHaveText(`Leave ${name}?`);
  await expect(page.locator('.leave-confirm')).toContainText('Your votes on queued titles will be removed');
  await expect(page.locator('.leave-confirm')).not.toContainText(/owner|delete/);
  await expect(page.locator('.vote-form')).toHaveCount(0);

  // Cancel goes back and changes nothing.
  await page.click('a:has-text("Cancel")');
  await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}$`));
  expect(count(`group_members WHERE group_id = ${groupId}`)).toBe(2);

  await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
  await page.click('button:has-text("Leave group")');
  await expect(page).toHaveURL(/groups\.php$/);
  await expect(page.locator('.flash.notice-success')).toHaveText(`You left ${name}.`);
  await expect(page.locator('.data-table')).not.toContainText(name);
  await page.reload();
  await expect(page.locator('.flash')).toHaveCount(0);

  await page.goto(`/group.php?id=${groupId}`);
  await expect(page).toHaveURL(/groups\.php$/);

  expect(count(`votes WHERE group_title_id = ${queued} AND user_id = ${leaver.id}`)).toBe(0);
  expect(count(`votes WHERE group_title_id = ${queued}`)).toBe(1); // the other member's vote is untouched
  expect(count(`votes WHERE group_title_id = ${watched}`)).toBe(2);
  expect(count(`votes WHERE group_title_id = ${elsewhere}`)).toBe(1);
  expect(count(`group_titles WHERE group_id = ${groupId} AND added_by = ${leaver.id}`)).toBe(2);
  expect(members(groupId)).toEqual([creator.id]);

  await join(page, leaver, code);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(page.locator('.member-count')).toHaveText('2 members');
  expect(await voteCounts(page.locator('h2:has-text("Watched") ~ .table-scroll'))).toBe('2/0'); // final votes unchanged
});

test('the person who created the group leaves: same page as anyone, nobody is promoted, the rest carry on', async ({ page }) => {
  const [a, b] = [makeUser('mema'), makeUser('memb')];
  const { creator, name, groupId, code } = await setupGroup(page, a, b);
  // As in groups made before all members were equal.
  execTestDb(`UPDATE group_members SET role = 'owner' WHERE group_id = ${groupId} AND user_id = ${creator.id};`);
  addEntry(groupId, 1, creator, 'queued', [[creator, 1], [a, 1]]);
  addEntry(groupId, 2, creator, 'queued', []);
  const roles = () => queryTestDb(`SELECT DISTINCT role FROM group_members WHERE group_id = ${groupId}`);

  await login(page, creator.username, PASSWORD);
  await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
  await expect(page.locator('.leave-confirm')).not.toContainText(new RegExp(`owner|delete|${a.username}|${b.username}`));
  await expect(page.locator('.leave-confirm .notice-warn')).toHaveCount(0);
  await page.click('button:has-text("Leave group")');
  await expect(page.locator('.flash.notice-success')).toHaveText(`You left ${name}.`);

  expect(members(groupId)).toEqual([a.id, b.id]);
  expect(roles()).toEqual([{ role: 'member' }]);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(page).toHaveURL(/groups\.php$/);

  // Both of the others can still do everything.
  for (const user of [a, b]) {
    await login(page, user.username, PASSWORD);
    await page.goto(`/group.php?id=${groupId}`);
    await expect(page.locator('a:has-text("New join code")')).toBeVisible();
    await page.locator('button:has-text("Mark watched")').first().click();
    await expect(page.locator('.flash.notice-success')).toContainText('as watched.');
  }

  await join(page, creator, code); // back in, like anyone else
  expect(members(groupId)).toEqual([creator.id, a.id, b.id].sort((x, y) => x - y));
});

test('the only member leaves: strong warning, the group and its data go, catalog titles stay', async ({ page }) => {
  const { creator, name, groupId, code } = await setupGroup(page);
  const queued = addEntry(groupId, 1, creator, 'queued', [[creator, 1]]);
  const watched = addEntry(groupId, 2, creator, 'watched', [[creator, 1]]);
  const titlesBefore = count('titles');

  await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
  await expect(page.locator('.leave-confirm .error-box')).toContainText(
    'You are the only member. Leaving will delete this group and its list.'
  );
  expect(count(`watch_groups WHERE group_id = ${groupId}`)).toBe(1); // opening the page changes nothing
  await page.click('button:has-text("Leave and delete group")');
  await expect(page.locator('.flash.notice-success')).toHaveText(`You left ${name}. The group was deleted.`);

  expect(count(`watch_groups WHERE group_id = ${groupId}`)).toBe(0);
  expect(count(`group_members WHERE group_id = ${groupId}`)).toBe(0);
  expect(count(`group_titles WHERE group_id = ${groupId}`)).toBe(0);
  expect(count(`votes WHERE group_title_id IN (${queued}, ${watched})`)).toBe(0);
  expect(count('titles')).toBe(titlesBefore);

  await page.fill('#join_code', code);
  await page.click('input[value="Join group"]');
  await expect(page.locator('.error-box')).toContainText("That join code didn't work");
});

test('everyone else leaves while my page is open: I see the delete warning before anything is deleted', async ({ page }) => {
  const member = makeUser('stale');
  const { creator, groupId } = await setupGroup(page, member);

  await login(page, creator.username, PASSWORD);
  await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
  execTestDb(`DELETE FROM group_members WHERE group_id = ${groupId} AND user_id = ${member.id};`);

  await page.click('button:has-text("Leave group")');
  await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}&confirm_leave=1$`));
  await expect(page.locator('.flash.notice-warn')).toContainText('you are now the only member');
  await expect(page.locator('.leave-confirm .error-box')).toContainText('Leaving will delete this group');
  expect(members(groupId)).toEqual([creator.id]);

  await page.click('button:has-text("Leave and delete group")');
  await expect(page).toHaveURL(/groups\.php$/);
  expect(count(`watch_groups WHERE group_id = ${groupId}`)).toBe(0);
});

test('someone joins while the delete warning is open: the group is kept for them', async ({ page }) => {
  const joiner = makeUser('late');
  const { groupId } = await setupGroup(page);
  await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
  execTestDb(`INSERT INTO group_members (group_id, user_id) VALUES (${groupId}, ${joiner.id});`);

  await page.click('button:has-text("Leave and delete group")');
  await expect(page).toHaveURL(/groups\.php$/);
  expect(members(groupId)).toEqual([joiner.id]);
});

test.describe('security', () => {
  test('GET never leaves, and a missing or wrong CSRF token is rejected', async ({ page }) => {
    const member = makeUser('sec');
    const { groupId } = await setupGroup(page, member);
    const stillIn = () => count(`group_members WHERE group_id = ${groupId} AND user_id = ${member.id}`);

    await page.goto(`/leave_group.php?group_id=${groupId}&confirm_delete=1`);
    await expect(page).toHaveURL(/groups\.php$/);
    expect(stillIn()).toBe(1);

    for (const form of [{ group_id: groupId }, { group_id: groupId, csrf: 'wrong' }]) {
      const response = await postLeave(page, form);
      expect(response.status()).toBe(302);
      expect(response.headers().location).toBe('groups.php');
      expect(stillIn()).toBe(1);
      await page.goto('/groups.php');
      await expect(page.locator('.flash.notice-warn')).toHaveText('Your session expired. Please try again.');
    }
  });

  test('a non-member gets 403 for a real group, a made-up id and a bad id, and nothing changes', async ({ page }) => {
    const outsider = makeUser('out');
    const { creator, groupId } = await setupGroup(page); // one member: a wrong check here would delete it
    addEntry(groupId, 1, creator, 'queued', [[creator, 1]]);

    await login(page, outsider.username, PASSWORD);
    const csrf = await getCsrf(page);
    for (const group_id of [groupId, 999999, 'abc', '']) {
      const response = await postLeave(page, { csrf, group_id, confirm_delete: '1' });
      expect(response.status()).toBe(403);
    }
    expect(members(groupId)).toEqual([creator.id]);
    expect(count(`votes v JOIN group_titles gt ON gt.group_title_id = v.group_title_id WHERE gt.group_id = ${groupId}`)).toBe(1);

    // The confirmation page is closed to them too.
    await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
    await expect(page).toHaveURL(/groups\.php$/);
  });

  test('a visitor who is not logged in is sent to log in', async ({ page }) => {
    const response = await postLeave(page, { group_id: 1 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe('login.php');
  });

  test('a group name with HTML is shown as text on the confirmation page and in the notice', async ({ page }) => {
    const { groupId } = await setupGroup(page);
    execTestDb(`UPDATE watch_groups SET name = '<script>x</script>' WHERE group_id = ${groupId};`);
    await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
    await expect(page.locator('h1')).toHaveText('Leave <script>x</script>?');
    await page.click('button:has-text("Leave and delete group")');
    await expect(page.locator('.flash')).toHaveText('You left <script>x</script>. The group was deleted.');
  });
});

test('a last_group cookie for a group I just left is ignored everywhere', async ({ page, context }) => {
  const user = makeUser('cook');
  const stays = await setupGroup(page, user);
  const left = await setupGroup(page, user);
  addEntry(stays.groupId, 1, stays.creator, 'queued', []);
  addEntry(left.groupId, 2, left.creator, 'queued', []);

  await login(page, user.username, PASSWORD);
  await page.goto(`/group.php?id=${left.groupId}`); // sets the cookie
  await page.goto('/index.php');
  await expect(page.locator('#top-picks-heading')).toHaveText(`Top picks in ${left.name}`);

  await page.goto(`/group.php?id=${left.groupId}&confirm_leave=1`);
  await page.click('button:has-text("Leave group")');
  await expect(page).toHaveURL(/groups\.php$/);
  const cookie = (await context.cookies()).find((c) => c.name === 'last_group');
  expect(cookie.value).toBe(String(left.groupId)); // still there, just not trusted
  await expect(page.locator('body')).not.toContainText('Continue where you left off');

  await page.goto('/index.php');
  await expect(page.locator('#top-picks-heading')).toHaveText(`Top picks in ${stays.name}`); // falls back to my other group
  for (const path of ['/index.php', '/search.php', '/add_title.php']) {
    await page.goto(path);
    await expect(page.locator('main')).not.toContainText(left.name);
  }
});

test('the confirmation pages fit a phone, even with a 50-character group name', async ({ page }) => {
  const member = makeUser('fit');
  const { creator, groupId } = await setupGroup(page, member);
  execTestDb(`UPDATE watch_groups SET name = '${'W'.repeat(50)}' WHERE group_id = ${groupId};`);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const user of [member, creator]) {
    await login(page, user.username, PASSWORD);
    await page.goto(`/group.php?id=${groupId}&confirm_leave=1`);
    await expect(page.locator('button:has-text("Leave group")')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
