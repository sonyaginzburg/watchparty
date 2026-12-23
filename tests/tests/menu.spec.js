// The main menu (menu.php + the slimmenu jQuery plugin).
// Logged out: Home, Log in.
// Logged in:  Home, Groups, Titles (Find a title / All titles), Members, Log out (name).
// "Add a title" is not in the menu: titles are added from search (or the group page).
const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 740 };

const LOGGED_OUT = [['Home', 'index.php'], ['Log in', 'login.php']];
const LOGGED_IN = [
  ['Home', 'index.php'], ['Groups', 'groups.php'], ['Titles', 'titles_all.php'],
  ['Members', 'content.php'], ['Log out (jordan)', 'logout.php'],
];
const TITLES_SUBMENU = [
  ['Find a title', 'search.php'], ['All titles', 'titles_all.php'],
];

// The top-level items, as [text, href] pairs.
async function topLevel(page) {
  return page.locator('#navigation > li > a').evaluateAll((links) =>
    links.map((a) => [a.textContent.trim(), a.getAttribute('href')]));
}

function titlesItem(page) {
  return page.locator('#navigation > li').filter({ has: page.locator('> a', { hasText: /^Titles$/ }) });
}

test.describe('menu items', () => {
  test('logged out: exactly Home and Log in, no submenus', async ({ page }) => {
    for (const p of ['/index.php', '/login.php', '/register.php']) {
      await page.goto(p);
      expect(await topLevel(page)).toEqual(LOGGED_OUT);
      await expect(page.locator('#navigation ul')).toHaveCount(0);
      for (const gone of ['Explore', 'Register', 'Members', 'Contact']) {
        await expect(page.locator('#navigation')).not.toContainText(gone);
      }
    }
  });

  test('logged in: exactly Home, Groups, Titles, Members, Log out (name); Titles has the two links', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    for (const p of ['/index.php', '/groups.php', '/group.php?id=1']) {
      await page.goto(p);
      expect(await topLevel(page)).toEqual(LOGGED_IN);

      const sub = titlesItem(page).locator('> ul > li > a');
      expect(await sub.evaluateAll((links) => links.map((a) => [a.textContent.trim(), a.getAttribute('href')])))
        .toEqual(TITLES_SUBMENU);
      await expect(page.locator('#navigation > li > ul')).toHaveCount(1); // only Titles has a submenu

      await expect(page.locator('#navigation a[href="add_title.php"]')).toHaveCount(0);
      for (const gone of ['Explore', 'Register', 'Members only', 'Log in', 'Contact', 'Add a title']) {
        await expect(page.locator('#navigation')).not.toContainText(gone);
      }
    }
  });

  test('Register is not in the menu but is reachable from login.php, and register links back', async ({ page }) => {
    await page.goto('/login.php');
    await expect(page.locator('#navigation a[href="register.php"]')).toHaveCount(0);

    await page.locator('main').getByRole('link', { name: 'Create an account', exact: true }).click();
    await expect(page).toHaveURL(/register\.php$/);
    await expect(page.locator('#username')).toBeVisible();

    await page.locator('main').getByRole('link', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL(/login\.php$/);

    await login(page, 'jordan', 'movienight');
    await expect(page.locator('#navigation a[href="register.php"]')).toHaveCount(0);
  });

  test('the Members link goes to content.php when logged in', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/index.php');
    await page.locator('#navigation').getByRole('link', { name: 'Members', exact: true }).click();
    await expect(page).toHaveURL(/content\.php$/);
    await expect(page.locator('h1')).toHaveText('Hello, jordan!');
  });

  test('content.php still sends a logged-out visitor to the login page', async ({ page }) => {
    await page.goto('/content.php');
    await expect(page.locator('h1')).toHaveText('Members only');
    await expect(page.locator('body')).not.toContainText('Hello,');
    await expect(page.locator('meta[http-equiv="refresh"]')).toHaveAttribute('content', '5;url=login.php');
    // The page's own 5-second refresh takes the visitor to login.php.
    await expect(page).toHaveURL(/login\.php$/, { timeout: 9000 });
  });
});

test.describe('slimmenu: desktop', () => {
  test('both menus show inline (no Main Menu button); Titles opens on hover', async ({ page }) => {
    await page.setViewportSize(DESKTOP);

    await page.goto('/index.php');
    await expect(page.locator('.site-nav .collapse-button')).toBeHidden();
    await expect(page.locator('#navigation')).toBeVisible();
    await expect(page.locator('#navigation').getByRole('link', { name: 'Log in', exact: true })).toBeVisible();

    await login(page, 'jordan', 'movienight');
    await page.goto('/index.php');
    await expect(page.locator('.site-nav .collapse-button')).toBeHidden();
    const titles = titlesItem(page);
    const submenu = titles.locator('> ul');
    await expect(submenu).toBeHidden();

    await titles.hover();
    await expect(submenu).toBeVisible();
    await expect(submenu.locator('a')).toHaveCount(2);
    await submenu.getByRole('link', { name: 'Find a title', exact: true }).click();
    await expect(page).toHaveURL(/search\.php$/);
  });
});

test.describe('slimmenu: phone width', () => {
  test('logged out: Main Menu opens Home and Log in, and Log in works', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/index.php');

    const toggle = page.locator('.site-nav .collapse-button');
    const menu = page.locator('#navigation');
    await expect(toggle).toBeVisible();
    await expect(menu).toBeHidden();

    await toggle.click();
    await expect(menu).toBeVisible();
    expect(await topLevel(page)).toEqual(LOGGED_OUT);
    await menu.getByRole('link', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL(/login\.php$/);
  });

  test('logged in: Main Menu opens the five items; the Titles arrow opens its submenu', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await login(page, 'jordan', 'movienight');
    await page.goto('/index.php');

    const toggle = page.locator('.site-nav .collapse-button');
    const menu = page.locator('#navigation');
    await toggle.click();
    await expect(menu).toBeVisible();
    expect(await topLevel(page)).toEqual(LOGGED_IN);

    const titles = titlesItem(page);
    const submenu = titles.locator('> ul');
    await expect(submenu).toBeHidden();
    await titles.locator('> .sub-toggle').click();
    await expect(submenu).toBeVisible();
    await expect(submenu.locator('a')).toHaveCount(2);
    for (const [name] of TITLES_SUBMENU) {
      await expect(submenu.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await submenu.getByRole('link', { name: 'All titles', exact: true }).click();
    await expect(page).toHaveURL(/titles_all\.php$/);
  });
});
