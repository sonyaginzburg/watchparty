const { test, expect } = require('@playwright/test');
const { login, createGroup, createdJoinCode } = require('../helpers/users');
const { queryTestDb } = require('../helpers/db');

// Creates a brand-new group (sam = owner) and has jordan join it by code, so
// every test gets its own isolated owner+member pair instead of touching the
// seeded groups other specs rely on. maya never joins -> she's "not a member".
async function setupGroup(page, name) {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, name);
  const joinCode = await createdJoinCode(page);

  await login(page, 'jordan', 'movienight');
  await page.goto('/groups.php');
  await page.fill('#join_code', joinCode);
  await page.click('input[value="Join group"]');

  return { groupId, joinCode };
}

async function addTitle(page, groupId, titleName) {
  await page.goto(`/add_title.php?group=${groupId}`);
  await page.fill('#name', titleName);
  await page.selectOption('#genre_id', { index: 1 });
  await page.click('input[value="Add to the list"]');
  const match = page.url().match(/id=(\d+)/);
  return Number(match[1]);
}

// groups.php always has a csrf hidden input, regardless of group.php's
// current state (whose forms can disappear entirely on an empty queue).
async function getCsrf(page) {
  await page.goto('/groups.php');
  return page.locator('input[name="csrf"]').first().inputValue();
}

function rowFor(page, groupTitleId) {
  return page.locator('tr').filter({ has: page.locator(`input[name="group_title_id"][value="${groupTitleId}"]`) });
}

// The thumbs-up button, found by its accessible name ("Vote up for <title>").
function voteUp(page, titleName) {
  return page.getByRole('button', { name: `Vote up for ${titleName}`, exact: true }).click();
}

function queueTable(page) {
  return page.locator('h2:has-text("Queue") ~ .table-scroll');
}

function watchedTable(page) {
  return page.locator('h2:has-text("Watched") ~ .table-scroll');
}

test('owner marks a title watched: leaves the queue, appears in Watched with a date and score, remaining ranking is right', async ({ page }) => {
  const { groupId } = await setupGroup(page, `Mark Watched ${Date.now()}`);
  const nameA = `MW Title A ${Date.now()}`;
  const nameB = `MW Title B ${Date.now()}`;
  const nameC = `MW Title C ${Date.now()}`;

  await login(page, 'sam', 'popcorn42');
  const idA = await addTitle(page, groupId, nameA);
  const idB = await addTitle(page, groupId, nameB);
  const idC = await addTitle(page, groupId, nameC);

  await page.goto(`/group.php?id=${groupId}`);
  await voteUp(page, nameB);
  await page.goto(`/group.php?id=${groupId}`);
  await voteUp(page, nameC);

  await login(page, 'jordan', 'movienight');
  await page.goto(`/group.php?id=${groupId}`);
  await voteUp(page, nameC); // C: 2, B: 1, A: 0

  await login(page, 'sam', 'popcorn42');
  await page.goto(`/group.php?id=${groupId}`);
  let titles = await queueTable(page).locator('tbody tr td:nth-child(2) strong').allInnerTexts();
  expect(titles).toEqual([nameC, nameB, nameA]);

  await rowFor(page, idB).locator('button:has-text("Mark watched")').click();
  await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}$`));
  await expect(page.locator('.flash.notice-success')).toHaveText(`Marked ${nameB} as watched.`);

  titles = await queueTable(page).locator('tbody tr td:nth-child(2) strong').allInnerTexts();
  expect(titles).toEqual([nameC, nameA]); // B gone, A moved up, C still first

  const watchedRow = watchedTable(page).locator('tbody tr').filter({ hasText: nameB });
  await expect(watchedRow.locator('.score, .score-zero')).toHaveText('1'); // B's frozen score
  await expect(watchedRow).toContainText(/\d{1,2}:\d{2}\s?(AM|PM)/); // a watched date/time was recorded
});

test('owner removes a title: the row and its votes are gone, but the title still exists in the catalog', async ({ page }) => {
  const { groupId } = await setupGroup(page, `Remove Test ${Date.now()}`);
  const titleName = `Remove Catalog Test ${Date.now()}`;

  await login(page, 'sam', 'popcorn42');
  const titleId = await addTitle(page, groupId, titleName);

  await page.goto(`/group.php?id=${groupId}`);
  await rowFor(page, titleId).locator('a:has-text("Remove")').click();
  await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}&confirm_remove=${titleId}`));
  await expect(page.locator('body')).toContainText('Remove this title?');

  await page.locator('button:has-text("Yes, remove")').click();
  await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}$`));
  await expect(page.locator('.flash.notice-success')).toHaveText(`Removed ${titleName} from the queue.`);
  await expect(page.locator('section.page')).not.toContainText(titleName); // the flash above names it

  const rows = queryTestDb(`SELECT title_id FROM titles WHERE name = '${titleName}'`);
  expect(rows.length).toBe(1);
});

test('a new join code changes; the old code fails to join; the new one works', async ({ page }) => {
  const { groupId, joinCode: oldCode } = await setupGroup(page, `New Code Test ${Date.now()}`);

  await login(page, 'sam', 'popcorn42');
  await page.goto(`/group.php?id=${groupId}`);
  await page.click('a:has-text("New join code")');
  await expect(page.locator('body')).toContainText('Replace the join code?');

  await page.click('button:has-text("Yes, generate new code")');
  await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}$`));
  const noticeText = await page.locator('.flash.notice-success').innerText();
  const newCode = noticeText.match(/^New join code created: ([ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6})\.$/)[1];
  expect(newCode).not.toBe(oldCode);

  await login(page, 'maya', 'watchparty123');
  await page.goto('/groups.php');
  await page.fill('#join_code', oldCode);
  await page.click('input[value="Join group"]');
  await expect(page.locator('.error-box')).toContainText("That join code didn't work.");

  await page.fill('#join_code', newCode);
  await page.click('input[value="Join group"]');
  await expect(page.locator('.flash.notice-success')).toContainText('You joined');
});

test.describe('non-owners are rejected for every action', () => {
  test('a member sees no owner controls on the page', async ({ page }) => {
    const { groupId } = await setupGroup(page, `No Owner UI ${Date.now()}`);
    await login(page, 'sam', 'popcorn42');
    await addTitle(page, groupId, `No Owner UI Title ${Date.now()}`);

    await login(page, 'jordan', 'movienight'); // member, not owner
    await page.goto(`/group.php?id=${groupId}`);
    await expect(page.locator('body')).not.toContainText('Mark watched');
    await expect(page.locator('body')).not.toContainText('New join code');
    await expect(page.locator('body')).not.toContainText('Owner actions');
  });

  test('member and non-member get 403 for watch, remove, and new_code; nothing changes', async ({ page }) => {
    const { groupId, joinCode } = await setupGroup(page, `Reject Actions ${Date.now()}`);
    const titleName = `Reject Actions Title ${Date.now()}`;

    await login(page, 'sam', 'popcorn42');
    const titleId = await addTitle(page, groupId, titleName);

    for (const [username, password] of [['jordan', 'movienight'], ['maya', 'watchparty123']]) {
      await login(page, username, password);
      const csrf = await getCsrf(page);

      for (const form of [
        { csrf, action: 'watch', group_title_id: String(titleId) },
        { csrf, action: 'remove', group_title_id: String(titleId) },
        { csrf, action: 'new_code', group_id: String(groupId) },
      ]) {
        const response = await page.request.post('/owner_action.php', { form });
        expect(response.status()).toBe(403);
      }
    }

    await login(page, 'sam', 'popcorn42');
    await page.goto(`/group.php?id=${groupId}`);
    await expect(queueTable(page)).toContainText(titleName); // still queued
    await expect(page.locator('.join-code')).toContainText(joinCode); // unchanged
  });
});

test('a vote on a watched entry is rejected (403) and the score does not change', async ({ page }) => {
  const { groupId } = await setupGroup(page, `Vote Watched ${Date.now()}`);
  const titleName = `Vote Watched Title ${Date.now()}`;

  await login(page, 'sam', 'popcorn42');
  const titleId = await addTitle(page, groupId, titleName);

  await page.goto(`/group.php?id=${groupId}`);
  await voteUp(page, titleName); // score becomes 1
  await rowFor(page, titleId).locator('button:has-text("Mark watched")').click(); // frozen at 1

  const csrf = await getCsrf(page);
  const response = await page.request.post('/vote.php', {
    form: { csrf, group_title_id: String(titleId), action: 'down' },
  });
  expect(response.status()).toBe(403);

  await page.goto(`/group.php?id=${groupId}`);
  const watchedRow = watchedTable(page).locator('tbody tr').filter({ hasText: titleName });
  await expect(watchedRow.locator('.score, .score-zero')).toHaveText('1');
});

test('removing an already-watched entry returns 403 and it stays in Watched', async ({ page }) => {
  const { groupId } = await setupGroup(page, `Remove Watched ${Date.now()}`);
  const titleName = `Remove Watched Title ${Date.now()}`;

  await login(page, 'sam', 'popcorn42');
  const titleId = await addTitle(page, groupId, titleName);

  await page.goto(`/group.php?id=${groupId}`);
  await rowFor(page, titleId).locator('button:has-text("Mark watched")').click();

  const csrf = await getCsrf(page);
  const response = await page.request.post('/owner_action.php', {
    form: { csrf, action: 'remove', group_title_id: String(titleId) },
  });
  expect(response.status()).toBe(403);

  await page.goto(`/group.php?id=${groupId}`);
  await expect(watchedTable(page)).toContainText(titleName);
});

test('marking the same title watched twice leaves it watched once, with the original date', async ({ page }) => {
  const { groupId } = await setupGroup(page, `Double Watch ${Date.now()}`);
  const titleName = `Double Watch Title ${Date.now()}`;

  await login(page, 'sam', 'popcorn42');
  const titleId = await addTitle(page, groupId, titleName);

  await page.goto(`/group.php?id=${groupId}`);
  await rowFor(page, titleId).locator('button:has-text("Mark watched")').click();
  const firstText = await watchedTable(page).locator('tbody tr').filter({ hasText: titleName }).innerText();

  const csrf = await getCsrf(page);
  const response = await page.request.post('/owner_action.php', {
    form: { csrf, action: 'watch', group_title_id: String(titleId) },
  });
  expect(response.ok()).toBeTruthy(); // a silent no-op, not a rejection

  await page.goto(`/group.php?id=${groupId}`);
  const rows = watchedTable(page).locator('tbody tr').filter({ hasText: titleName });
  await expect(rows).toHaveCount(1);
  expect(await rows.innerText()).toBe(firstText);
});

test.describe('owner_action.php rejects bad requests the same way vote.php does', () => {
  test('a missing or wrong CSRF token changes nothing', async ({ page }) => {
    const { groupId } = await setupGroup(page, `Bad CSRF Owner ${Date.now()}`);
    const titleName = `Bad CSRF Title ${Date.now()}`;

    await login(page, 'sam', 'popcorn42');
    const titleId = await addTitle(page, groupId, titleName);

    for (const form of [
      { action: 'watch', group_title_id: String(titleId) }, // no csrf at all
      { csrf: 'not-the-real-token', action: 'watch', group_title_id: String(titleId) },
    ]) {
      const response = await page.request.post('/owner_action.php', { form });
      expect(response.url()).toMatch(/groups\.php$/);
      expect(await response.text()).toContain('Your session expired. Please try again.');
    }

    await page.goto(`/group.php?id=${groupId}`);
    await expect(queueTable(page)).toContainText(titleName); // still queued
  });

  test('a GET request changes nothing', async ({ page }) => {
    const { groupId } = await setupGroup(page, `Bad GET Owner ${Date.now()}`);
    const titleName = `Bad GET Title ${Date.now()}`;

    await login(page, 'sam', 'popcorn42');
    const titleId = await addTitle(page, groupId, titleName);

    const response = await page.request.get(`/owner_action.php?action=remove&group_title_id=${titleId}`);
    expect(response.url()).toMatch(/groups\.php$/);

    await page.goto(`/group.php?id=${groupId}`);
    await expect(queueTable(page)).toContainText(titleName); // still there
  });
});
