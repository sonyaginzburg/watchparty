const { test, expect } = require('@playwright/test');
const { login, createdJoinCode } = require('../helpers/users');

test.describe('create a group', () => {
  test('a valid name creates the group and shows a join code', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/groups.php');

    const groupName = `Sam Create Test ${Date.now()}`;
    await page.fill('#group_name', groupName);
    await page.click('input[value="Create group"]');

    await expect(page).toHaveURL(/groups\.php$/);
    await expect(page.locator('.flash.notice-success')).toContainText(`Group "${groupName}" created. Share join code`);
    expect(await createdJoinCode(page)).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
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
    // Jordan is already the owner of Apartment 4B (seeded, join code KHZ5RA).
    await login(page, 'jordan', 'movienight');
    await page.goto('/groups.php');

    await page.fill('#join_code', 'KHZ5RA');
    await page.click('input[value="Join group"]');

    await expect(page.locator('.error-box')).toContainText("already a member");
  });
});

test.describe('join-code privacy', () => {
  test('the old ?created= / ?joined= URLs show nothing (notices are one-time flashes now)', async ({ page }) => {
    // Apartment 4B (group_id 2) is seeded with jordan as owner and sam as a
    // member. Maya is never added to it by any test, so this must stay a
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
