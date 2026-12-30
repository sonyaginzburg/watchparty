// group.php keeps your place after a vote or another action, and its message stays in sight.
const { test, expect } = require('@playwright/test');
const { login, createGroup, markWatched } = require('../helpers/users');
const { execTestDb } = require('../helpers/db');

// A new group of sam's with 12 invented queued titles, so the page is long. "Title 12" is last.
async function longGroup(page) {
  await login(page, 'sam', 'popcorn42');
  const tag = Date.now();
  const groupId = await createGroup(page, `Scroll ${tag}`);
  execTestDb(Array.from({ length: 12 }, (_, i) => `
    INSERT INTO titles (media_type, name) VALUES ('movie', 'Title ${i + 1} ${tag}');
    INSERT INTO group_titles (group_id, title_id, added_by, added_at)
    VALUES (${groupId}, LAST_INSERT_ID(), 3, '2026-01-01 10:${String(i).padStart(2, '0')}:00');`).join('\n'));
  await page.goto(`/group.php?id=${groupId}`);
  await page.evaluate(() => document.fonts.ready);
  return { groupId, tag, row: (n) => page.locator('.queue-card', { hasText: `Title ${n} ${tag}` }) };
}

// Measured once the fonts are in and the page has been drawn.
const place = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return [Math.round(window.scrollY), Math.round(window.scrollX)];
});

// Scrolls the control to the middle of the window, clicks it, waits for the new page and
// checks that the scroll position is what it was just before the click.
async function clickAndExpectSamePlace(page, control, what, urlAfter) {
  await control.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  const before = await place(page);
  expect(before[0], `${what}: the page is scrolled`).toBeGreaterThan(40);
  await page.evaluate(() => { window.oldPage = true; });
  await control.click();
  await page.waitForFunction(() => !window.oldPage && document.readyState === 'complete');
  if (urlAfter) { await expect(page).toHaveURL(urlAfter); }
  const after = await place(page);
  expect(Math.abs(after[0] - before[0]), `${what}: ${before} -> ${after}`).toBeLessThanOrEqual(2);
  return { before, after };
}

async function expectMessageInSight(page, text) {
  const message = page.locator('.flash');
  await expect(message).toHaveText(text);
  await expect(message).toBeInViewport({ ratio: 1 });
}

for (const [size, width, height] of [['desktop', 1280, 600], ['phone', 375, 667]]) {
  test.describe(size, () => {
    test.use({ viewport: { width, height } });

    test('voting up, down and Clear keep the page where it was', async ({ page }) => {
      const { row } = await longGroup(page);
      const up = row(11).getByRole('button', { name: /^Vote up/ });
      await clickAndExpectSamePlace(page, up, 'up');
      await expect(up).toHaveAttribute('aria-pressed', 'true');
      await clickAndExpectSamePlace(page, row(10).getByRole('button', { name: /^Vote down/ }), 'down');
      await clickAndExpectSamePlace(page, row(10).getByRole('button', { name: /^Clear/ }), 'clear');
    });

    test('Remove, Cancel, and confirming a removal keep the place, and the message is in sight', async ({ page }) => {
      const { row, tag } = await longGroup(page);
      await clickAndExpectSamePlace(page, row(9).getByRole('link', { name: /^Remove / }), 'Remove', /confirm_remove=/);
      await clickAndExpectSamePlace(page, row(9).getByRole('link', { name: 'Cancel' }), 'Cancel', /id=\d+$/);
      await clickAndExpectSamePlace(page, row(9).getByRole('link', { name: /^Remove / }), 'Remove again');
      await clickAndExpectSamePlace(page, row(9).getByRole('button', { name: 'Yes, remove' }), 'Yes, remove', /id=\d+$/);
      await expect(row(9)).toHaveCount(0);
      await expectMessageInSight(page, `Removed Title 9 ${tag} from the queue.`);

      // It can be closed, which moves nothing.
      const before = await place(page);
      const close = page.getByRole('button', { name: 'Close message' });
      const box = await close.boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      await close.click();
      await expect(page.locator('.flash')).toHaveCount(0);
      expect(await place(page)).toEqual(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });

    test('Mark watched keeps the place, and the message is in sight', async ({ page }) => {
      const { row, tag } = await longGroup(page);
      const open = row(8).getByRole('link', { name: /^Mark .* as watched$/ });
      await clickAndExpectSamePlace(page, open, 'Watched', /confirm_watch=/);
      await clickAndExpectSamePlace(page, row(8).getByRole('link', { name: /^Cancel/ }), 'Cancel', /id=\d+$/);
      await clickAndExpectSamePlace(page, open, 'Watched again');
      await row(8).locator('form').last().evaluate((form) => { form.noValidate = true; });
      await row(8).locator('#watched_on').fill('');
      await clickAndExpectSamePlace(page, row(8).getByRole('button', { name: /^Save/ }), 'Save without a date', /confirm_watch=/);
      await expectMessageInSight(page, 'Please choose today or a date in the past.');
      await clickAndExpectSamePlace(page, row(8).getByRole('button', { name: /^Save/ }), 'Save', /id=\d+$/);
      await expectMessageInSight(page, `Marked Title 8 ${tag} as watched.`);
    });
  });
}

test('New join code: asking, Cancel and confirming keep the place, and the new code is in sight', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 300 }); // low, so the page is scrolled at these buttons
  await longGroup(page);
  const ask = page.getByRole('link', { name: 'Get a new code' });
  await clickAndExpectSamePlace(page, ask, 'New join code', /confirm_newcode=1/);
  await clickAndExpectSamePlace(page, page.locator('.invite-card').getByRole('link', { name: 'Cancel' }), 'Cancel');
  await clickAndExpectSamePlace(page, ask, 'New join code again');
  await clickAndExpectSamePlace(page, page.getByRole('button', { name: 'Yes, generate new code' }), 'confirm');
  await expectMessageInSight(page, /^New join code created: [A-Z0-9]{6}\.$/);
});

test('Cancel on the "Leave group?" page goes back to where you were', async ({ page }) => {
  await longGroup(page);
  await page.getByRole('link', { name: 'Leave group' }).scrollIntoViewIfNeeded();
  const before = await place(page);
  await page.getByRole('link', { name: 'Leave group' }).click();
  await expect(page.locator('h1')).toContainText('Leave Scroll');
  expect((await place(page))[0]).toBe(0);
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.locator('.leave-group')).toBeVisible();
  expect(Math.abs((await place(page))[0] - before[0])).toBeLessThanOrEqual(2);
});

test('opening a group normally starts at the top, also right after an action elsewhere', async ({ page }) => {
  const { groupId, row } = await longGroup(page);
  await clickAndExpectSamePlace(page, row(11).getByRole('button', { name: /^Vote up/ }), 'up');
  await page.goto('/groups.php');
  await page.locator(`main a[href="group.php?id=${groupId}"]`).first().click();
  await expect(page.locator('.queue-list')).toBeVisible();
  expect((await place(page))[0]).toBe(0);

  // An action whose page never came back here (an expired token goes to Your groups).
  await page.locator('input[name="csrf"]').evaluateAll((inputs) => inputs.forEach((i) => { i.value = 'expired'; }));
  await row(11).getByRole('button', { name: /^Vote down/ }).click();
  await expect(page).toHaveURL(/groups\.php$/);
  await page.locator(`main a[href="group.php?id=${groupId}"]`).first().click();
  await expect(page.locator('.queue-list')).toBeVisible();
  expect((await place(page))[0]).toBe(0);
});

test('at the top of the page the message stays in its usual place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { row, tag } = await longGroup(page);
  await markWatched(row(1));
  await expectMessageInSight(page, `Marked Title 1 ${tag} as watched.`);
  await expect(page.locator('main > .flash-area')).toHaveCount(1);
  await expect(page.locator('.flash-close')).toHaveCount(0);
});
