const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');

async function getCookie(context, name) {
  const cookies = await context.cookies();
  return cookies.find((c) => c.name === name) || null;
}

test.describe('setting the cookie', () => {
  test('visiting a group I belong to sets last_group', async ({ page, context }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=1');

    const cookie = await getCookie(context, 'last_group');
    expect(cookie).not.toBeNull();
    expect(cookie.value).toBe('1');
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Lax');
    expect(cookie.path).toBe('/');

    const daysOut = (cookie.expires - Date.now() / 1000) / 86400;
    expect(daysOut).toBeGreaterThan(25);
    expect(daysOut).toBeLessThan(35);
  });
});

test.describe('not setting the cookie', () => {
  test('a group I am not in does not set last_group', async ({ page, context }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=2'); // Apartment 4B - not maya's group
    await expect(page).toHaveURL(/groups\.php$/);

    expect(await getCookie(context, 'last_group')).toBeNull();
  });

  test('a non-existent group does not set last_group', async ({ page, context }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=999');
    await expect(page).toHaveURL(/groups\.php$/);

    expect(await getCookie(context, 'last_group')).toBeNull();
  });
});

test.describe('reading the cookie', () => {
  test('groups.php tags the group I opened last, and only that one', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=1'); // sets the cookie
    await page.goto('/groups.php');
    await expect(page.locator('.group-card .badge')).toHaveText(['Last visited']);
    await expect(page.locator('.group-card', { has: page.locator('.badge') }).locator('h2')).toHaveText('Friday Movie Night');
    await expect(page.locator('main')).not.toContainText('Continue where you left off');

    await page.goto('/group.php?id=2'); // the tag moves along
    await page.goto('/groups.php');
    await expect(page.locator('.group-card', { has: page.locator('.badge') }).locator('h2')).toHaveText('Apartment 4B');
  });

  test('index.php shows the group from the cookie for a logged-in member', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=1'); // sets the cookie
    await page.goto('/index.php');
    await expect(page.locator('#top-picks-heading')).toHaveText('Top picks in Friday Movie Night');
    await expect(page.getByRole('link', { name: 'Open group', exact: true })).toHaveAttribute('href', 'group.php?id=1');
  });

  test('add_title.php falls back to the cookie when no ?group= is given', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=1'); // sets the cookie to 1
    await page.goto('/add_title.php');
    await expect(page.locator('#group_id')).toHaveValue('1');
  });
});

test.describe('a tampered cookie is ignored everywhere', () => {
  test("another user's group id is ignored", async ({ page, context }) => {
    await login(page, 'maya', 'watchparty123'); // not a member of group 2
    await context.addCookies([
      { name: 'last_group', value: '2', domain: '127.0.0.1', path: '/' },
    ]);

    await page.goto('/groups.php');
    await expect(page.locator('.group-card .badge')).toHaveCount(0);

    await page.goto('/index.php');
    await expect(page.locator('main a[href="group.php?id=2"]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Apartment 4B');

    await page.goto('/add_title.php');
    await expect(page.locator('#group_id')).toHaveValue('');
  });

  test('a non-numeric value is ignored', async ({ page, context }) => {
    await login(page, 'jordan', 'movienight');
    await context.addCookies([
      { name: 'last_group', value: 'abc', domain: '127.0.0.1', path: '/' },
    ]);

    await page.goto('/groups.php');
    await expect(page.locator('.group-card .badge')).toHaveCount(0);

    await page.goto('/index.php'); // falls back to a real group, with no error
    await expect(page.getByRole('link', { name: 'Open group', exact: true })).toHaveAttribute('href', /^group\.php\?id=\d+$/);

    await page.goto('/add_title.php');
    await expect(page.locator('#group_id')).toHaveValue('');
  });
});

test.describe('logged-out visitors', () => {
  test('index.php shows nothing even if the cookie is present', async ({ page, context }) => {
    await context.addCookies([
      { name: 'last_group', value: '1', domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto('/index.php');
    await expect(page.locator('main a[href^="group.php"]')).toHaveCount(0);
  });
});
