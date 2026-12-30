// The main menu (menu.php + the slimmenu jQuery plugin).
// Logged out: Home, Log in.
// Logged in:  Home, Groups, Titles (Find a title / All titles), Members, Log out (name).
// "Add a title" is not in the menu: titles are added from search (or the group page).
const { test, expect } = require('@playwright/test');
const { login, uniqueUsername } = require('../helpers/users');
const { execTestDb } = require('../helpers/db');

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

  test('content.php sends a logged-out visitor straight to the login page', async ({ page }) => {
    // The redirect response itself must not carry any of the members content.
    const response = await page.request.get('/content.php', { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe('login.php');
    expect(await response.text()).toBe('');

    await page.goto('/content.php');
    await expect(page).toHaveURL(/login\.php$/);
  });
});

test.describe('the current page is marked', () => {
  // The top-level links that carry aria-current, which style.css underlines in gold.
  const marked = (page) => page.locator('#navigation > li > a[aria-current]').allTextContents();

  test('logged out: Home and Log in on their own pages, nothing on Register', async ({ page }) => {
    for (const [path, expected] of [['/index.php', ['Home']], ['/login.php', ['Log in']], ['/register.php', []]]) {
      await page.goto(path);
      expect(await marked(page), path).toEqual(expected);
    }
  });

  test('logged in: one link per page; group and search pages mark the link they belong under', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    for (const [path, expected] of [
      ['/index.php', ['Home']], ['/groups.php', ['Groups']], ['/group.php?id=1', ['Groups']],
      ['/titles_all.php', ['Titles']], ['/search.php', ['Titles']], ['/content.php', ['Members']],
    ]) {
      await page.goto(path);
      expect(await marked(page), path).toEqual(expected);
    }
    await page.goto('/groups.php');
    const line = await page.locator('#navigation a[aria-current="page"]').evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.textDecorationLine, s.textDecorationColor];
    });
    expect(line).toEqual(['underline', 'rgb(255, 200, 74)']); // --butter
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

test('the longest possible username keeps the desktop menu on one line', async ({ page }) => {
  const username = uniqueUsername('W').padEnd(30, 'W');
  execTestDb(`INSERT INTO users (username, email, password_hash)
              SELECT '${username}', '${username}@example.com', password_hash FROM users WHERE username = 'sam';`);
  await login(page, username, 'popcorn42');
  for (const width of [1280, 801]) { // 801 is the narrowest width with the desktop menu
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/groups.php');
    await page.evaluate(() => document.fonts.ready);
    const tops = await page.locator('#navigation > li').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    const logo = await page.locator('.brand').boundingBox();
    expect(tops[0]).toBeLessThan(logo.y + logo.height); // beside the logo, not under it
  }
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
