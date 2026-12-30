// Two separate groups: nobody can see, or work out, a title that only a group they are
// not in has. All titles are invented (typed in here, or from tests/fake-tmdb-server.js).
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { login, uniqueUsername } = require('../helpers/users');
const { execTestDb, queryTestDb } = require('../helpers/db');
const { rewriteForTestDb, runSql } = require('../global-setup');

const HULU = '3';
const GENRE = { Comedy: '3', Drama: '5', Horror: '6' };
const MISSING = 99999999; // an id nothing has

// A new member with sam's password, in a new group of their own.
let codes = 0;
function person(groupName = 'Twin Club') {
  const name = uniqueUsername('prv');
  const code = `${Date.now().toString(36).slice(-4)}${String(codes++).padStart(2, '0')}`.toUpperCase();
  execTestDb(`INSERT INTO users (username, email, password_hash)
      SELECT '${name}', '${name}@example.com', password_hash FROM users WHERE username = 'sam'; SET @u = LAST_INSERT_ID();
    INSERT INTO watch_groups (name, join_code, owner_id) VALUES ('${groupName}', '${code}', @u);
    INSERT INTO group_members (group_id, user_id) VALUES (LAST_INSERT_ID(), @u);`);
  return { name, code, group: Number(queryTestDb(`SELECT group_id FROM watch_groups WHERE join_code = '${code}'`)[0].group_id) };
}
const enter = (page, who) => login(page, who.name, 'popcorn42');

// Fills in and sends the add form. what: { tmdb } or { name, year }, plus genre and services.
async function add(page, who, what) {
  await page.goto(`/add_title.php?group=${who.group}${what.tmdb ? `&media_type=movie&tmdb_id=${what.tmdb}` : ''}`);
  if (what.name) { await page.fill('#name', what.name); }
  if (what.year) { await page.fill('#release_year', what.year); }
  if (what.genre) { await page.selectOption('#genre_id', what.genre); }
  for (const id of what.services || []) { await page.check(`input[name="services[]"][value="${id}"]`); }
  await page.click('input[value="Add to the list"]');
}
const myTitles = async (page) => {
  await page.goto('/titles_all.php');
  return page.locator('main').innerText();
};

test('two groups: neither sees the other\'s titles or their number, anywhere', async ({ page }) => {
  const t = Date.now();
  const people = [
    { ...person(`North ${t}`), club: `North ${t}`, titles: [`Northern Kettle ${t}`] },
    { ...person(`South ${t}`), club: `South ${t}`, titles: [`Southern Teapot ${t}`, `Southern Ladle ${t}`] },
  ];
  for (const p of people) {
    await enter(page, p);
    for (const name of p.titles) {
      await add(page, p, { name, genre: GENRE.Drama });
      await expect(page).toHaveURL(/add_title_confirm\.php/);
    }
  }
  for (const [me, other] of [people, [...people].reverse()]) {
    await enter(page, me);
    expect(await myTitles(page)).toContain(`(${me.titles.length} so far)`);
    await expect(page.locator('.titles-table tbody tr')).toHaveCount(me.titles.length);
    for (const url of ['/titles_all.php', '/index.php', '/groups.php', `/group.php?id=${me.group}`, `/group.php?id=${other.group}`,
      '/search.php?q=teapot', '/add_title.php', `/add_title.php?group=${other.group}`, `/search.php?group=${other.group}`]) {
      await page.goto(url);
      const html = await page.content();
      for (const secret of [other.club, ...other.titles]) {
        expect(html, `${secret} on ${url}`).not.toContain(secret);
      }
    }
  }
});

test('no titles: a short message with a link, even when other groups have many', async ({ page }) => {
  await enter(page, person());
  expect(await myTitles(page)).toMatch(/^My titles\s+No titles in your groups yet\. Add a title$/);
  await page.locator('main').getByRole('link', { name: 'Add a title' }).click();
  await expect(page).toHaveURL(/search\.php$/);
});

// Everything a person sees while adding one title, with the parts that always differ
// (names, ids, codes, times) replaced.
async function whatTheySee(page, who, what) {
  await enter(page, who);
  const seen = {};
  const keep = async (step) => {
    seen[step] = (await page.locator('main').innerHTML())
      .replaceAll(who.name, 'ME').replaceAll(who.code, 'CODE')
      .replace(/[0-9a-f]{32}/g, 'TOKEN')
      .replace(/((?:id|group|group_id|group_title_id|confirm_watch|confirm_remove)=|name="(?:group_id|group_title_id)" value="|<option value="|groupId = )\d+/g, '$1N')
      .replace(/[A-Z][a-z]{2} \d+, \d{4} \d+:\d\d [AP]M/g, 'TIME');
  };
  await page.goto('/search.php?q=wonderslug');
  await keep('search');
  await page.goto(`/add_title.php?group=${who.group}${what.tmdb ? `&media_type=movie&tmdb_id=${what.tmdb}` : ''}`);
  await keep('form');
  seen.genre = await page.locator('#genre_id').inputValue();
  await add(page, who, what);
  await expect(page).toHaveURL(/add_title_confirm\.php/);
  await keep('confirmation');
  await page.goto(`/group.php?id=${who.group}`);
  await keep('group page');
  await page.goto('/titles_all.php');
  await keep('My titles');
  await page.goto('/index.php');
  await keep('home');
  await add(page, who, what);
  await expect(page.locator('.error-box')).toContainText("already on this group's list");
  await keep('added twice');
  return seen;
}

for (const [kind, mine, theirs] of [
  ['TMDB', { tmdb: '900001' }, { tmdb: '900001', genre: GENRE.Comedy, services: [HULU] }],
  ['typed-in', { name: 'Dusty Kazoo', genre: GENRE.Drama }, { name: 'DUSTY kazoo', year: '2001', genre: GENRE.Horror, services: [HULU] }],
]) {
  test(`adding a ${kind} title looks exactly the same whether or not another group has it`, async ({ page }) => {
    // Start with nobody having it (watchparty_test only).
    const which = mine.tmdb ? `tmdb_id = ${mine.tmdb}` : "name = 'Dusty Kazoo'";
    execTestDb(`DELETE FROM group_titles WHERE title_id IN (SELECT title_id FROM titles WHERE ${which}); DELETE FROM titles WHERE ${which};`);
    const first = person();
    const alone = await whatTheySee(page, first, mine);
    execTestDb(`DELETE FROM group_titles WHERE title_id IN (SELECT title_id FROM titles WHERE ${which}); DELETE FROM titles WHERE ${which};`);

    // Now another group has it, with a different genre, a service, and (typed in) other capitals and a year.
    const other = person('Elsewhere');
    await enter(page, other);
    await add(page, other, theirs);
    await page.goto(`/group.php?id=${other.group}`);
    const theirCard = await page.locator('.queue-info').innerText();
    expect(theirCard).toContain('Hulu');

    const me = person();
    expect(await whatTheySee(page, me, mine)).toEqual(alone);
    expect(JSON.stringify(alone)).not.toMatch(/Streaming on (?!<)/);

    // And the other group sees no change either.
    await enter(page, other);
    await page.goto(`/group.php?id=${other.group}`);
    expect(await page.locator('.queue-info').innerText()).toBe(theirCard);
  });
}

test('typing a year does not fill it in for another group', async ({ page }) => {
  const name = `Yearless Yak ${Date.now()}`;
  const [other, me] = [person(), person()];
  await enter(page, other);
  await add(page, other, { name, genre: GENRE.Drama });
  await enter(page, me);
  await add(page, me, { name, year: '1987', genre: GENRE.Drama });
  await expect(page.locator('.summary')).toContainText('1987');
  await enter(page, other);
  await page.goto(`/group.php?id=${other.group}`);
  await expect(page.locator('.queue-info')).toContainText(name);
  await expect(page.locator('.queue-info')).not.toContainText('1987');
});

test("another group's ids get the same answers as ids that don't exist, and change nothing", async ({ page }) => {
  const [other, me] = [person('Elsewhere'), person()];
  const name = `Hidden Harp ${Date.now()}`;
  await enter(page, other);
  await add(page, other, { name, genre: GENRE.Drama });
  const entry = Number(new URL(page.url()).searchParams.get('id'));
  const state = () => queryTestDb(`SELECT gt.*, (SELECT COUNT(*) FROM votes v WHERE v.group_title_id = gt.group_title_id) AS votes,
    (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = gt.group_id) AS members FROM group_titles gt WHERE gt.group_id = ${other.group}`);
  const before = state();

  await enter(page, me);
  await page.goto('/groups.php');
  const csrf = await page.locator('input[name="csrf"]').first().inputValue();
  const answer = async (response) => [response.status(), response.headers().location || '', (await response.text()).replace(/[0-9a-f]{32}/g, 'TOKEN')];
  const get = async (url) => answer(await page.request.get(url, { maxRedirects: 0 }));
  const post = async (url, form) => answer(await page.request.post(url, { form: { csrf, ...form }, maxRedirects: 0 }));
  const ask = async (gt, group) => ({
    confirmation: await get(`/add_title_confirm.php?id=${gt}`),
    group: await get(`/group.php?id=${group}`),
    'remove on my page': await get(`/group.php?id=${me.group}&confirm_remove=${gt}`),
    'watch on my page': await get(`/group.php?id=${me.group}&confirm_watch=${gt}`),
    vote: await post('/vote.php', { action: 'up', group_title_id: gt, group_id: group }),
    remove: await post('/owner_action.php', { action: 'remove', group_title_id: gt, group_id: group }),
    watch: await post('/owner_action.php', { action: 'watch', watched_on: '2026-01-02', group_title_id: gt, group_id: group }),
    'new code': await post('/owner_action.php', { action: 'new_code', group_id: group }),
    leave: await post('/leave_group.php', { group_id: group, confirm_delete: '1' }),
    add: await post('/add_title.php', { group_id: group, media_type: 'movie', name, genre_id: GENRE.Drama }),
  });
  await page.goto('/index.php'); // use up any one-time notice first
  const theirs = await ask(entry, other.group);
  await page.goto('/index.php');
  expect(theirs).toEqual(await ask(MISSING, MISSING));
  expect(theirs.confirmation[2]).toContain('We could not find that entry.');
  expect(theirs.confirmation[2]).not.toContain(name);
  expect(theirs.add[2]).toContain('Please choose one of your groups.');
  expect(state()).toEqual(before);
});

test('one title in two of my groups: listed once, with what both chose; a third group adds nothing', async ({ page }) => {
  const [me, other] = [person('First Club'), person('Elsewhere')];
  execTestDb(`INSERT INTO watch_groups (name, join_code, owner_id) SELECT 'Second Club', 'P${me.code.slice(1)}', user_id FROM users WHERE username = '${me.name}';
    INSERT INTO group_members (group_id, user_id) SELECT LAST_INSERT_ID(), user_id FROM users WHERE username = '${me.name}';`);
  const second = Number(queryTestDb(`SELECT group_id FROM watch_groups WHERE join_code = 'P${me.code.slice(1)}'`)[0].group_id);
  await enter(page, other);
  await add(page, other, { tmdb: '900001', genre: GENRE.Horror, services: ['8'] }); // Peacock
  await enter(page, me);
  await add(page, me, { tmdb: '900001', genre: GENRE.Comedy, services: [HULU] });
  await add(page, { group: second }, { tmdb: '900001', genre: GENRE.Drama, services: ['1'] }); // Netflix
  await page.goto('/titles_all.php');
  await expect(page.locator('.titles-table tbody tr')).toHaveCount(1);
  const cells = (await page.locator('.titles-table tbody td').allTextContents()).map((s) => s.trim());
  expect(cells.slice(4)).toEqual(['Comedy, Drama', 'Hulu, Netflix']);
  await expect(page.locator('.title-groups li')).toHaveCount(2);
});

test.describe('upgrade_private_titles.sql', () => {
  const sql = () => rewriteForTestDb(fs.readFileSync(path.resolve(__dirname, '..', '..', 'database/upgrade_private_titles.sql'), 'utf8'), 'upgrade_private_titles.sql');
  const all = (table, order) => queryTestDb(`SELECT * FROM ${table} ORDER BY ${order}`);

  test('copies genres and services to every group once, deletes nothing, and can run twice', async () => {
    expect(sql().match(/^USE \w+/gm)).toEqual(['USE watchparty_test']);
    expect(sql()).not.toMatch(/\b(DROP|DELETE FROM|TRUNCATE)\b/);
    const shape = () => queryTestDb("SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = SCHEMA() AND TABLE_NAME IN ('group_titles', 'group_title_services') ORDER BY 1, ORDINAL_POSITION");
    const fresh = shape();
    // Back to how an older database looks, keeping a copy of the current choices.
    execTestDb(`CREATE TABLE keep_genres AS SELECT group_title_id, genre_id FROM group_titles;
      CREATE TABLE keep_services AS SELECT * FROM group_title_services;
      ALTER TABLE group_titles DROP FOREIGN KEY fk_gt_genre; ALTER TABLE group_titles DROP COLUMN genre_id;
      DROP TABLE group_title_services;
      INSERT INTO title_services (title_id, service_id) VALUES (3, 6), (3, 1);`);
    try {
      const old = { titles: all('titles', 'title_id'), services: all('title_services', 'title_id, service_id'), lists: all('group_titles', 'group_title_id'), votes: all('votes', 'vote_id') };
      runSql(sql(), 'first run');
      expect(shape()).toEqual(fresh); // the same as a new install from schema.sql
      const genreOf = Object.fromEntries(old.titles.map((t) => [t.title_id, t.genre_id]));
      expect(all('group_titles', 'group_title_id')).toEqual(old.lists.map((g) => ({ ...g, genre_id: genreOf[g.title_id] })));
      // Severance (title 3) is on both demo groups' lists: entries 3 and 4 each get both services.
      expect(queryTestDb('SELECT * FROM group_title_services WHERE group_title_id IN (3, 4) ORDER BY 1, 2').map((r) => Object.values(r).join('-'))).toEqual(['3-1', '3-6', '4-1', '4-6']);
      expect([all('titles', 'title_id'), all('title_services', 'title_id, service_id'), all('votes', 'vote_id')]).toEqual([old.titles, old.services, old.votes]);

      // Choices made after the upgrade survive a second run.
      execTestDb('UPDATE group_titles SET genre_id = NULL WHERE group_title_id = 3; DELETE FROM group_title_services WHERE group_title_id = 3;');
      const after = [all('group_titles', 'group_title_id'), all('group_title_services', 'group_title_id, service_id')];
      runSql(sql(), 'second run');
      expect([all('group_titles', 'group_title_id'), all('group_title_services', 'group_title_id, service_id')]).toEqual(after);
    } finally {
      execTestDb(`DELETE FROM title_services; DELETE FROM group_title_services;
        INSERT INTO group_title_services SELECT * FROM keep_services;
        UPDATE group_titles gt JOIN keep_genres k ON k.group_title_id = gt.group_title_id SET gt.genre_id = k.genre_id;
        DROP TABLE keep_genres; DROP TABLE keep_services;`);
    }
  });
});
