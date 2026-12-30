// Search is the main way to add a title: "Adding to: <group>" on search.php,
// result buttons that name the group, a quiet manual-entry link, the group
// page's main "Add a title" button, and the My titles page (my groups' titles only).
// Menu changes (Titles = Find a title + My titles) are covered in menu.spec.js.
const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, createGroup } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function registerAndLogin(page) {
  const username = uniqueUsername('flow');
  const password = 'TestPass123';
  await page.goto('/register.php');
  await page.fill('#username', username);
  await page.fill('#email', `${username}@example.com`);
  await page.fill('#password', password);
  await page.fill('#confirm', password);
  await page.click('input[type="submit"]');
  await expect(page).toHaveURL(/login\.php$/);
  await login(page, username, password);
  return username;
}

const cookie = (value) => ({ name: 'last_group', value, domain: '127.0.0.1', path: '/' });
const addingTo = (page) => page.locator('.adding-to');

test.describe('search.php: "Adding to"', () => {
  test('?group= of mine shows "Adding to: <group> (change)"', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const name = `Flow Group Param ${Date.now()}`;
    const groupId = await createGroup(page, name);

    await page.goto(`/search.php?group=${groupId}`);
    await expect(page.locator('h1')).toHaveText('Find a title to add');
    await expect(addingTo(page)).toContainText(`Adding to: ${name}`);
    await expect(addingTo(page).locator('summary')).toHaveText('change');
  });

  test('the last_group cookie is used when there is no ?group=, and ?group= wins over it', async ({ page, context }) => {
    await registerAndLogin(page);
    const nameA = `Flow Cookie A ${Date.now()}`;
    const idA = await createGroup(page, nameA);
    const nameB = `Flow Cookie B ${Date.now()}`;
    const idB = await createGroup(page, nameB);

    await context.addCookies([cookie(String(idA))]);
    await page.goto('/search.php');
    await expect(addingTo(page)).toContainText(`Adding to: ${nameA}`);

    await page.goto(`/search.php?group=${idB}`);
    await expect(addingTo(page)).toContainText(`Adding to: ${nameB}`);
  });

  test('a tampered cookie or a non-member ?group= is ignored: "no group chosen yet (choose)"', async ({ page, context }) => {
    await login(page, 'maya', 'watchparty123'); // never a member of group 2 (Apartment 4B)
    for (const value of ['2', 'abc', '1%20OR%201%3D1']) {
      await context.addCookies([cookie(value)]);
      for (const url of ['/search.php', '/search.php?group=2']) {
        await page.goto(url);
        await expect(addingTo(page)).toContainText('Adding to: no group chosen yet');
        await expect(addingTo(page).locator('summary')).toHaveText('choose');
        await expect(page.locator('body')).not.toContainText('Apartment 4B');
      }
    }
  });

  test('"change" lists only my groups and switches the group, keeping the search', async ({ page }) => {
    await registerAndLogin(page);
    const stamp = Date.now();
    const nameA = `Flow Alpha ${stamp}`;
    const nameB = `Flow Beta ${stamp}`;
    const idA = await createGroup(page, nameA);
    const idB = await createGroup(page, nameB);

    await page.goto(`/search.php?group=${idA}&q=wonderslug`);
    await addingTo(page).locator('summary').click();
    const options = await page.locator('#group-picker option').evaluateAll((os) => os.map((o) => [o.value, o.textContent.trim()]));
    expect(options).toEqual([[String(idA), nameA], [String(idB), nameB]]); // mine only, A-Z
    await expect(page.locator('#group-picker')).toHaveValue(String(idA));

    await page.selectOption('#group-picker', String(idB));
    await page.click('input[value="Use this group"]');
    await expect(page).toHaveURL(new RegExp(`search\\.php\\?q=wonderslug&group=${idB}$`));
    await expect(addingTo(page)).toContainText(`Adding to: ${nameB}`);
    await expect(page.locator('#q')).toHaveValue('wonderslug');
    await expect(page.locator('.search-card .search-card-body a.btn').first()).toHaveText(`Add to ${nameB}`);
  });

  test('a member in no group sees the join-or-create message and no add flow (no TMDB search)', async ({ page }) => {
    await registerAndLogin(page);
    await page.goto('/search.php?q=wonderslug');

    await expect(page.locator('.notice-warn')).toContainText('Join or create a group first, then you can add titles.');
    await expect(page.locator('main a[href="groups.php"]')).toBeVisible();
    await expect(page.locator('#q')).toHaveCount(0);
    await expect(page.locator('.search-card')).toHaveCount(0);
    await expect(page.locator('.manual-link')).toHaveCount(0);
    await expect(page.locator('.adding-to')).toHaveCount(0);
    await expect(page.locator('main a[href^="add_title.php"]')).toHaveCount(0);
  });
});

test.describe('search.php: buttons and the manual link', () => {
  test('with a group: "Add to <group>" buttons (with aria-label) and manual links that keep the group', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const name = `Flow Buttons ${Date.now()}`;
    const groupId = await createGroup(page, name);

    // Before searching: one quiet manual line under the search box.
    await page.goto(`/search.php?group=${groupId}`);
    await expect(page.locator('.manual-link')).toHaveCount(1);
    await expect(page.locator('.manual-link')).toHaveText("Can't find it? Add it manually.");
    await expect(page.locator('.manual-link a')).toHaveAttribute('href', `add_title.php?group=${groupId}`);

    // After searching: under the box and under the results, both keep the group.
    await page.goto(`/search.php?group=${groupId}&q=wonderslug`);
    const manual = page.locator('.manual-link a');
    await expect(manual).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await expect(manual.nth(i)).toHaveAttribute('href', `add_title.php?group=${groupId}`);
    }
    // The second one comes after the result cards.
    const order = await page.evaluate(() => {
      const cards = document.querySelector('.search-results');
      const last = [...document.querySelectorAll('.manual-link')].pop();
      return cards.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(order).toBeTruthy();

    const button = page.locator('.search-card .search-card-body a.btn').first();
    await expect(button).toHaveText(`Add to ${name}`);
    await expect(button).toHaveAttribute('aria-label', `Add Wonderslug Rises to ${name}`);
    await expect(button).toHaveAttribute('href', `add_title.php?tmdb_id=900001&media_type=movie&group=${groupId}`);
    await expect(page.getByRole('link', { name: `Add The Parchment Office to ${name}`, exact: true })).toBeVisible();
    await expect(page.locator('a:has-text("Choose this one")')).toHaveCount(0);

    // The manual line is visually quieter than a real button.
    const manualIsButton = await manual.first().evaluate((a) => a.classList.contains('btn'));
    expect(manualIsButton).toBe(false);
  });

  test('without a known group: "Choose this one" buttons and a manual link without a group', async ({ page }) => {
    await login(page, 'jordan', 'movienight'); // fresh context: no cookie, no ?group=
    await page.goto('/search.php?q=wonderslug');

    await expect(addingTo(page)).toContainText('Adding to: no group chosen yet');
    const buttons = page.locator('.search-card .search-card-body a.btn');
    await expect(buttons).toHaveCount(2);
    await expect(buttons.first()).toHaveText('Choose this one');
    await expect(buttons.first()).toHaveAttribute('href', 'add_title.php?tmdb_id=900001&media_type=movie');
    for (const href of await page.locator('.manual-link a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))) {
      expect(href).toBe('add_title.php');
    }
  });
});

test.describe('group.php', () => {
  test('"Add a title" is a full-size main button; an empty queue shows the empty-state text', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Flow Empty ${Date.now()}`);
    await page.goto(`/group.php?id=${groupId}`);

    const headerButton = page.locator('.queue-head a.btn-add-title');
    await expect(headerButton).toHaveText('+ Add a title');
    await expect(headerButton).toHaveAttribute('href', `search.php?group=${groupId}`);
    await expect(headerButton).toHaveClass(/\bbtn\b/);
    await expect(headerButton).not.toHaveClass(/btn-small/);

    await expect(page.locator('.queue-head + .empty-state')).toHaveText('Nothing queued yet. Search for a title to add.');
    await expect(page.locator('main a[href^="search.php"]')).toHaveCount(1); // one button, not two
    await headerButton.click();
    await expect(page).toHaveURL(new RegExp(`search\\.php\\?group=${groupId}$`));
  });
});

test.describe('titles_all.php', () => {
  test('distinct titles from my groups only, A-Z, with the description and count; nothing for someone else', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const stamp = Date.now();
    const groupName = `Flow Secret Group ${stamp}`;
    const groupA = await createGroup(page, groupName);
    const groupB = await createGroup(page, `Flow Other Group ${stamp}`);
    const note = `Private note ${stamp}`;
    const t = {
      shared: `Mango Marsh ${stamp}`,      // on two lists -> listed once
      watched: `apple Anchor ${stamp}`,    // watched only -> still listed (lowercase: A-Z ignores case)
      last: `Zebra Zither ${stamp}`,
      orphan: `Orphan Oboe ${stamp}`,      // in the catalog but on no list -> never listed
    };
    execTestDb(`
      INSERT INTO titles (media_type, name, release_year) VALUES ('movie', ${sql(t.shared)}, 2011);
      SET @shared = LAST_INSERT_ID();
      INSERT INTO group_titles (group_id, title_id, added_by, reason, genre_id) VALUES (${groupA}, @shared, 3, ${sql(note)}, 3);
      INSERT INTO group_titles (group_id, title_id, added_by, genre_id) VALUES (${groupB}, @shared, 3, 3);
      INSERT INTO titles (media_type, name, release_year) VALUES ('show', ${sql(t.watched)}, 2012);
      INSERT INTO group_titles (group_id, title_id, added_by, status, watched_at) VALUES (${groupA}, LAST_INSERT_ID(), 3, 'watched', NOW());
      INSERT INTO titles (media_type, name, release_year) VALUES ('movie', ${sql(t.last)}, NULL);
      INSERT INTO group_titles (group_id, title_id, added_by) VALUES (${groupB}, LAST_INSERT_ID(), 3);
      INSERT INTO titles (media_type, name) VALUES ('movie', ${sql(t.orphan)});
    `);

    // jordan is in neither group, so none of it shows.
    await login(page, 'jordan', 'movienight');
    await page.goto('/titles_all.php');
    for (const text of [...Object.values(t), groupName, 'Flow Other Group', note]) { await expect(page.locator('main')).not.toContainText(text); }

    await login(page, 'sam', 'popcorn42');
    await page.goto('/titles_all.php');
    await expect(page.locator('h1')).toHaveText('My titles');

    const headers = await page.locator('.titles-table thead th').allTextContents();
    expect(headers).toEqual(['Title', 'Your groups', 'Type', 'Year', 'Genre', 'Streaming on']);

    const names = await page.locator('.titles-table tbody tr td:first-child').allTextContents();
    expect(names.filter((n) => n === t.shared)).toHaveLength(1);
    expect(names).toContain(t.watched);
    expect(names).toContain(t.last);
    expect(names).not.toContain(t.orphan);
    // A-Z (case-insensitive): apple < Mango < Zebra.
    const ia = names.indexOf(t.watched);
    const im = names.indexOf(t.shared);
    const iz = names.indexOf(t.last);
    expect(ia).toBeLessThan(im);
    expect(im).toBeLessThan(iz);
    // The whole list is in A-Z order.
    const sorted = [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    expect(names).toEqual(sorted);

    const sharedRow = page.locator('.titles-table tbody tr', { hasText: t.shared });
    expect((await sharedRow.locator('td').allTextContents()).map((s) => s.trim())).toEqual([t.shared, expect.stringContaining(groupName), 'Movie', '2011', 'Comedy', '-']);
    const zebraRow = page.locator('.titles-table tbody tr', { hasText: t.last });
    expect((await zebraRow.locator('td').allTextContents()).map((s) => s.trim())).toEqual([t.last, expect.stringContaining('Flow Other Group'), 'Movie', '-', '-', '-']);

    // Never notes.
    const main = page.locator('main');
    await expect(main).not.toContainText(note);

    // Description and count = distinct titles on the lists of sam's groups (user 3).
    const expected = queryTestDb(
      'SELECT COUNT(DISTINCT title_id) AS n FROM group_titles WHERE group_id IN (SELECT group_id FROM group_members WHERE user_id = 3)'
    )[0].n;
    expect(names).toHaveLength(Number(expected));
    await expect(main.locator('p').first()).toHaveText(`Every title in your groups, queued or watched (${expected} so far).`);
  });
});

test.describe('add_title.php by direct URL', () => {
  test('still saves a typed-in title', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Flow Manual ${Date.now()}`);
    const name = `Hand Typed Heron ${Date.now()}`;

    await page.goto(`/add_title.php?group=${groupId}`);
    await expect(page.locator('#group_id')).toHaveValue(String(groupId));
    await page.fill('#name', name);
    await page.fill('#release_year', '2019');
    await page.selectOption('#genre_id', '5');
    await page.click('input[value="Add to the list"]');

    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    await expect(page.locator('.summary')).toContainText(name);
    const rows = queryTestDb(
      `SELECT t.tmdb_id, t.release_year, gt.genre_id FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id
        WHERE gt.group_id = ${groupId}`
    );
    expect(rows).toEqual([{ tmdb_id: 'NULL', release_year: '2019', genre_id: '5' }]);
  });
});
