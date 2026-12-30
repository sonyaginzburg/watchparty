// titles_all.php ("My titles"): the "Your groups" column, and that titles and groups of
// other people never show. privacy.spec.js covers the rest of the site.
const { test, expect } = require('@playwright/test');
const { login, uniqueUsername } = require('../helpers/users');
const { execTestDb, queryTestDb } = require('../helpers/db');

let codes = 0;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const user = (prefix) => {
  const name = uniqueUsername(prefix);
  execTestDb(`INSERT INTO users (username, email, password_hash)
              SELECT '${name}', '${name}@example.com', password_hash FROM users WHERE username = 'sam';`);
  return name;
};
const idOf = (name) => `(SELECT user_id FROM users WHERE username = '${name}')`;
function group(name, members) {
  const code = `${Date.now().toString(36).slice(-4)}${String(codes++).padStart(2, '0')}`.toUpperCase();
  execTestDb(`INSERT INTO watch_groups (name, join_code, owner_id) VALUES (${q(name)}, '${code}', ${idOf(members[0])}); SET @g = LAST_INSERT_ID();
    ${members.map((m) => `INSERT INTO group_members (group_id, user_id) VALUES (@g, ${idOf(m)});`).join('\n')}`);
  return Number(queryTestDb(`SELECT group_id FROM watch_groups WHERE join_code = '${code}'`)[0].group_id);
}
// lists: [[groupId, 'queued' | 'watched'], ...]
function title(name, addedBy, lists) {
  execTestDb(`INSERT INTO titles (media_type, name) VALUES ('movie', ${q(name)}); SET @t = LAST_INSERT_ID();
    ${lists.map(([g, status]) => `INSERT INTO group_titles (group_id, title_id, added_by, reason, status, watched_at)
      VALUES (${g}, @t, ${idOf(addedBy)}, 'Secret note', '${status}', ${status === 'watched' ? 'NOW()' : 'NULL'});`).join('\n')}`);
}
const row = (page, name) => page.locator('.titles-table tbody tr', { has: page.locator('td:first-child', { hasText: name }) });
// The "Your groups" cell as [text, href] pairs.
const groupsOf = (page, name) => row(page, name).locator('.title-groups li').evaluateAll((items) => items.map((li) => (
  [li.textContent.trim().replace(/\s+/g, ' '), li.querySelector('a').getAttribute('href')])));

test('one group, two groups (queued and watched, A to Z) and none; the links open the group', async ({ page }) => {
  const [me, other] = [user('mine'), user('other')];
  const t = Date.now();
  const [b, a, theirs] = [group('Beta Club', [me]), group('Alpha <b>Club</b>', [me]), group('Hidden Club', [other])];
  title(`Single ${t}`, me, [[b, 'queued']]);
  title(`Double ${t}`, me, [[b, 'queued'], [a, 'watched']]);
  title(`Nowhere ${t}`, other, [[theirs, 'queued']]);

  await login(page, me, 'popcorn42');
  await page.goto('/titles_all.php');
  expect(await groupsOf(page, `Single ${t}`)).toEqual([['Beta Club · Queued', `group.php?id=${b}`]]);
  expect(await groupsOf(page, `Double ${t}`)).toEqual([
    ['Alpha <b>Club</b> · Watched', `group.php?id=${a}`], ['Beta Club · Queued', `group.php?id=${b}`]]);
  await expect(page.locator('.title-groups b')).toHaveCount(0); // HTML in a name is text
  await expect(row(page, `Nowhere ${t}`)).toHaveCount(0); // only in someone else's group
  await expect(page.locator('main p').first()).toHaveText('Every title in your groups, queued or watched (2 so far).');

  await row(page, `Double ${t}`).getByRole('link', { name: 'Beta Club' }).click();
  await expect(page.locator('h1')).toHaveText('Beta Club');
});

test("other people's groups never appear: not the name, id, link or number, also for a title we share", async ({ page }) => {
  const [me, other] = [user('priv'), user('stranger')];
  const t = Date.now();
  const mine = group(`Mine ${t}`, [me]);
  const hidden = [1, 2, 3].map((n) => group(`Hidden ${n} ${t}`, [other]));
  const shared = `Shared ${t}`;
  const foreign = `Foreign ${t}`;
  title(shared, me, [[mine, 'queued'], [hidden[0], 'watched'], [hidden[1], 'queued']]);
  title(foreign, other, [[hidden[0], 'queued'], [hidden[1], 'watched'], [hidden[2], 'queued']]);

  await login(page, me, 'popcorn42');
  await page.goto('/titles_all.php');
  expect(await groupsOf(page, shared)).toEqual([[`Mine ${t} · Queued`, `group.php?id=${mine}`]]);
  await expect(page.locator('.titles-table tbody tr')).toHaveCount(1);
  const html = await page.content();
  expect(html).not.toContain('Hidden');
  expect(html).not.toContain(foreign);
  expect(html).not.toContain('Secret note');
  expect(html).not.toContain(other);
  // Their ids: not in any link (a bare number could be the title count or an image size).
  for (const id of hidden) { expect(html).not.toMatch(new RegExp(`id="?${id}(?!\\d)`)); }
  // Every group link on the page is one of my groups.
  const links = await page.locator('a[href^="group.php"]').evaluateAll((as) => [...new Set(as.map((x) => x.getAttribute('href')))]);
  expect(links).toEqual([`group.php?id=${mine}`]);

  // The other person sees theirs for the same title, and not mine.
  await login(page, other, 'popcorn42');
  await page.goto('/titles_all.php');
  expect((await groupsOf(page, shared)).map(([text]) => text)).toEqual([`Hidden 1 ${t} · Watched`, `Hidden 2 ${t} · Queued`]);
  expect(await page.content()).not.toContain(`Mine ${t}`);
});

test('a group I left is gone from the page, and so are its titles', async ({ page }) => {
  const [me, other] = [user('leaver'), user('stayer')];
  const t = Date.now();
  const g = group(`Left ${t}`, [other, me]);
  title(`Kept ${t}`, me, [[g, 'queued']]);
  await login(page, me, 'popcorn42');
  await page.goto('/titles_all.php');
  expect(await groupsOf(page, `Kept ${t}`)).toHaveLength(1);

  await page.goto(`/group.php?id=${g}&confirm_leave=1`);
  await page.click('button:has-text("Leave group")');
  await expect(page).toHaveURL(/groups\.php$/);
  await page.goto('/titles_all.php');
  await expect(page.locator('main')).not.toContainText(`Kept ${t}`);
  await expect(page.locator('main')).not.toContainText(`Left ${t}`);
  await expect(page.locator('main .empty-state')).toHaveText('No titles in your groups yet. Add a title');
  await expect(page.locator('main').getByRole('link', { name: 'Add a title' })).toHaveAttribute('href', 'search.php');
  // Nothing was deleted: the other member still sees it.
  await login(page, other, 'popcorn42');
  await page.goto('/titles_all.php');
  await expect(row(page, `Kept ${t}`)).toHaveCount(1);
});

test('long names: no sideways scrolling of the page, and my groups are in sight on a phone', async ({ page }) => {
  const me = user('phone');
  const t = Date.now();
  const [g, g2] = [group('W'.repeat(50), [me]), group('Friday Movie Night', [me])];
  title(`${'T'.repeat(60)}${t}`, me, [[g, 'queued'], [g2, 'watched']]);
  title(`Everything Everywhere ${t}`, me, [[g2, 'watched']]);
  await login(page, me, 'popcorn42');
  await page.goto('/titles_all.php');
  for (const width of [320, 375, 640, 641, 800, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), String(width)).toBeLessThanOrEqual(0);
    if (width > 375) { continue; }
    const box = await page.locator('.table-scroll').boundingBox();
    // "Everything" and "Everywhere" stay whole: each word is on one line.
    expect(await row(page, `Everything Everywhere ${t}`).locator('strong').evaluate((el) => ['Everything', 'Everywhere'].map((word) => {
      const range = document.createRange();
      const at = el.firstChild.data.indexOf(word);
      range.setStart(el.firstChild, at);
      range.setEnd(el.firstChild, at + word.length);
      return range.getClientRects().length;
    })), `whole words at ${width}`).toEqual([1, 1]);
    for (const item of await page.locator('.title-groups li').all()) {
      const [li, link] = [await item.boundingBox(), await item.locator('a').boundingBox()];
      expect(li.x + li.width, `in sight at ${width}`).toBeLessThanOrEqual(box.x + box.width);
      expect(link.height).toBeGreaterThanOrEqual(44);
    }
  }
});
