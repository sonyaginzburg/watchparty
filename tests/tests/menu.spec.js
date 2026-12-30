// The main menu (menu.php + the slimmenu jQuery plugin).
// Logged out: Home, Log in.
// Logged in:  Home, Groups (my groups / All groups / Join or create a group),
//             Titles (Find a title / My titles), Log out (name).
// "Add a title" is not in the menu: titles are added from search (or the group page).
const { test, expect } = require('@playwright/test');
const { login, uniqueUsername } = require('../helpers/users');
const { execTestDb, queryTestDb } = require('../helpers/db');

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 740 };

const LOGGED_OUT = [['Home', 'index.php'], ['Log in', 'login.php']];
const LOGGED_IN = [
  ['Home', 'index.php'], ['Groups', 'groups.php'], ['Titles', 'titles_all.php'],
  ['Log out (jordan)', 'logout.php'],
];
const TITLES_SUBMENU = [
  ['Find a title', 'search.php'], ['My titles', 'titles_all.php'],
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

  test('logged in: exactly Home, Groups, Titles, Log out (name); Titles has the two links', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    for (const p of ['/index.php', '/groups.php', '/group.php?id=1']) {
      await page.goto(p);
      expect(await topLevel(page)).toEqual(LOGGED_IN);

      const sub = titlesItem(page).locator('> ul > li > a');
      expect(await sub.evaluateAll((links) => links.map((a) => [a.textContent.trim(), a.getAttribute('href')])))
        .toEqual(TITLES_SUBMENU);
      await expect(page.locator('#navigation > li > ul')).toHaveCount(2); // Groups and Titles

      await expect(page.locator('#navigation a[href="add_title.php"]')).toHaveCount(0);
      for (const gone of ['Explore', 'Register', 'Members', 'Log in', 'Contact', 'Add a title']) {
        await expect(page.locator('#navigation > li > a', { hasText: gone })).toHaveCount(0); // group names can hold any word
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
      ['/titles_all.php', ['Titles']], ['/search.php', ['Titles']],
    ]) {
      await page.goto(path);
      expect(await marked(page), path).toEqual(expected);
    }
    await page.goto('/groups.php');
    const line = await page.locator('#navigation > li > a[aria-current="page"]').evaluate((el) => {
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

  test('logged in: Main Menu opens the four items; the Titles arrow opens its submenu', async ({ page }) => {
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
    await submenu.getByRole('link', { name: 'My titles', exact: true }).click();
    await expect(page).toHaveURL(/titles_all\.php$/);
  });
});

// A new user (password popcorn42) in the given groups, logged in. Returns the group ids.
async function memberOf(page, groupNames) {
  const username = uniqueUsername('nav');
  execTestDb(`INSERT INTO users (username, email, password_hash)
              SELECT '${username}', '${username}@example.com', password_hash FROM users WHERE username = 'sam';`);
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "''");
  if (groupNames.length) {
    execTestDb(groupNames.map((n, i) => `INSERT INTO watch_groups (name, join_code, owner_id)
      SELECT '${q(n)}', '${Math.random().toString(36).slice(2, 7).toUpperCase().padEnd(5, 'Z')}${i % 10}', user_id FROM users WHERE username = '${username}';
      INSERT INTO group_members (group_id, user_id) SELECT LAST_INSERT_ID(), user_id FROM users WHERE username = '${username}';`).join('\n'));
  }
  await login(page, username, 'popcorn42');
  return queryTestDb(`SELECT g.group_id, g.name FROM watch_groups g JOIN group_members gm ON gm.group_id = g.group_id
    JOIN users u ON u.user_id = gm.user_id WHERE u.username = '${username}' ORDER BY g.name`).map((g) => g.group_id);
}
const groupLinks = (page) => page.locator('.menu-groups a').evaluateAll((links) => links.map((a) => [a.textContent, a.getAttribute('href')]));
const LAST_TWO = [['All groups', 'groups.php'], ['Join or create a group', 'groups.php#join-or-create']];
const focused = (page) => page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim());

test.describe('the Groups drop-down', () => {
  test('my groups A to Z, a divider, All groups, Join or create; on every kind of page; names are text, not HTML', async ({ page }) => {
    const [a, b] = await memberOf(page, ['Zebra Night', '<b>Apple</b> & "Co"']);
    for (const url of ['/groups.php', '/index.php', '/login.php', '/contact.php', '/titles_all.php', `/group.php?id=${a}`]) {
      await page.goto(url);
      expect(await groupLinks(page), url).toEqual([
        ['<b>Apple</b> & "Co"', `group.php?id=${a}`], ['Zebra Night', `group.php?id=${b}`], ...LAST_TWO]);
      await expect(page.locator('.menu-groups b')).toHaveCount(0);
    }
    await expect(page.locator('.menu-groups .menu-break')).toHaveText('All groups');
    await expect(page.locator('h1')).toHaveText('<b>Apple</b> & "Co"'); // the menu did not disturb the page's own group
  });

  test('in no group: just the two links, no divider', async ({ page }) => {
    await memberOf(page, []);
    expect(await groupLinks(page)).toEqual(LAST_TWO);
    await expect(page.locator('.menu-break')).toHaveCount(0);
  });

  test('someone else\'s group is not listed', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    const links = await groupLinks(page);
    expect(links.map(([, href]) => href)).toContain('group.php?id=1');
    expect(links.map(([, href]) => href)).not.toContain('group.php?id=2'); // Apartment 4B
  });

  test('30 groups with long names: the list scrolls inside itself, the page does not', async ({ page }) => {
    await memberOf(page, Array.from({ length: 30 }, (_, i) => `${String(i).padStart(2, '0')}${'W'.repeat(48)}`));
    for (const width of [1280, 801]) {
      await page.setViewportSize({ width, height: 700 });
      await page.locator('#navigation > li', { has: page.locator('.menu-groups') }).hover();
      const last = page.getByRole('link', { name: 'Join or create a group' });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      expect(await page.locator('.menu-groups').evaluate((el) => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.mouse.move(5, 600);
      await expect(page.locator('.menu-groups')).toBeHidden();
    }
  });
});

test.describe('the menu with the keyboard', () => {
  test('desktop: Tab to an arrow, Enter or Space opens, Tab goes through the list, Escape closes', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const [id] = await memberOf(page, ['Keyboard Club']);
    const lists = { Groups: page.locator('.menu-groups'), Titles: titlesItem(page).locator('> ul') };

    await page.locator('#navigation > li > a', { hasText: 'Home' }).focus();
    const stops = [];
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Tab'); stops.push(await focused(page)); }
    expect(stops).toEqual(['Groups', 'Groups menu', 'Titles', 'Titles menu', stops[4]]);
    expect(stops[4]).toMatch(/^Log out/);

    for (const [name, key] of [['Groups', 'Enter'], ['Titles', 'Space']]) {
      const arrow = page.getByRole('button', { name: `${name} menu` });
      await arrow.focus();
      await expect(arrow).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press(key);
      await expect(lists[name]).toBeVisible();
      await expect(arrow).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Tab');
      expect(await focused(page)).toBe(name === 'Groups' ? 'Keyboard Club' : 'Find a title');
      await page.keyboard.press('Escape');
      await expect(lists[name]).toBeHidden();
      await expect(arrow).toBeFocused();
      await expect(arrow).toHaveAttribute('aria-expanded', 'false');
    }

    // Tabbing out at the end closes the list; Enter on a link follows it.
    const arrow = page.getByRole('button', { name: 'Groups menu' });
    await arrow.focus();
    await page.keyboard.press('Enter');
    for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); }
    expect(await focused(page)).toBe('Titles');
    await expect(lists.Groups).toBeHidden();
    await arrow.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${id}$`));
  });

  test('desktop: opened by keyboard, closed by the mouse leaving, opens again with one key press', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await memberOf(page, []);
    const arrow = page.getByRole('button', { name: 'Groups menu' });
    await arrow.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.menu-groups')).toBeVisible();
    await page.locator('.menu-groups').hover();
    await page.mouse.move(5, 800);
    await expect(page.locator('.menu-groups')).toBeHidden();
    await expect(arrow).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(page.locator('.menu-groups')).toBeVisible();
    await expect(arrow).toHaveAttribute('aria-expanded', 'true');
  });

  test('phone: the Main Menu button and the arrows work with keys', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await memberOf(page, ['Pocket Cinema']);
    const button = page.getByRole('button', { name: 'Main Menu' });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#navigation')).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Groups menu' }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('link', { name: 'Pocket Cinema', exact: true })).toBeVisible();
    await page.keyboard.press('Escape'); // first the list...
    await expect(page.locator('.menu-groups')).toBeHidden();
    await expect(page.locator('#navigation')).toBeVisible();
    await page.keyboard.press('Escape'); // ...then the menu
    await expect(page.locator('#navigation')).toBeHidden();
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('phone: keys pressed while a list is still sliding', () => {
  // Opens the phone menu and its Groups list, and waits until nothing moves.
  async function openList(page) {
    await page.setViewportSize(PHONE);
    await memberOf(page, ['Pocket Cinema']);
    await page.getByRole('button', { name: 'Main Menu' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Groups menu' }).focus();
    await page.keyboard.press('Enter');
    await settled(page);
    await expect(page.locator('.menu-groups')).toBeVisible();
  }
  const settled = (page) => page.waitForFunction(() => !jQuery('#navigation, #navigation ul').is(':animated'));
  // Presses a key twice in the same instant, so the second always lands during the slide.
  // Returns whether the list really was sliding by then.
  const pressTwice = (page, key) => page.evaluate((k) => {
    const press = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    press();
    const sliding = jQuery('.menu-groups').is(':animated');
    press();
    return sliding;
  }, key);

  test('Escape twice closes the list and then the menu', async ({ page }) => {
    await openList(page);
    expect(await pressTwice(page, 'Escape')).toBe(true);
    await settled(page);
    const button = page.getByRole('button', { name: 'Main Menu' });
    await expect(page.locator('#navigation')).toBeHidden();
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    // The list was closed too, and one press still opens each of them.
    await page.keyboard.press('Enter');
    await settled(page);
    await expect(page.locator('#navigation')).toBeVisible();
    await expect(page.locator('.menu-groups')).toBeHidden();
    await page.getByRole('button', { name: 'Groups menu' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.menu-groups')).toBeVisible();
  });

  test('Enter twice closes the list and opens it again', async ({ page }) => {
    await openList(page);
    expect(await pressTwice(page, 'Enter')).toBe(true);
    await settled(page);
    await expect(page.locator('.menu-groups')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Groups menu' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('holding a key down counts as one press', async ({ page }) => {
    await openList(page);
    const hold = async (key) => {
      for (let i = 0; i < 6; i++) { await page.keyboard.down(key); } // the 2nd and later are repeats
      await page.keyboard.up(key);
      await settled(page);
    };
    await hold('Escape'); // only the list, not the menu
    await expect(page.locator('.menu-groups')).toBeHidden();
    await expect(page.locator('#navigation')).toBeVisible();
    await hold('Enter');
    await expect(page.locator('.menu-groups')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Groups menu' })).toHaveAttribute('aria-expanded', 'true');
  });
});

test('phone: tap Groups, then "Join or create a group": the forms are in sight and the menu is closed', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await memberOf(page, ['One', 'Two', 'Three', 'Four']);
  for (const from of ['/titles_all.php', '/groups.php']) { // from another page, and on the page itself
    await page.goto(from);
    await page.locator('.site-nav .collapse-button').click();
    await page.locator('#navigation > li', { has: page.locator('.menu-groups') }).locator('> .sub-toggle').click();
    await expect(page.locator('.menu-groups li')).toHaveCount(6);
    await page.getByRole('link', { name: 'Join or create a group' }).click();
    await expect(page).toHaveURL(/groups\.php#join-or-create$/);
    await expect(page.locator('#navigation')).toBeHidden();
    await expect(page.locator('#join_code')).toBeInViewport();
  }
});
