// The logged-in home page (index.php): greeting, ticket and top-pick cards from
// the database. All titles are invented and inserted straight into watchparty_test.
const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, createGroup, voteCounts } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const VOTERS = [1, 2, 3]; // maya, jordan, sam: enough for scores from -3 to +3

const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Puts invented titles on a group's list. Each item:
// { name, score, addedAt, status?, poster?, year?, genreId?, mediaType? }
function seedQueue(groupId, items) {
  const statements = [];
  for (const it of items) {
    statements.push(
      `INSERT INTO titles (media_type, name, release_year, poster_path, genre_id)
       VALUES (${sql(it.mediaType || 'movie')}, ${sql(it.name)}, ${it.year || 'NULL'},
               ${it.poster ? sql(it.poster) : 'NULL'}, ${it.genreId || 'NULL'});`,
      `INSERT INTO group_titles (group_id, title_id, added_by, status, added_at, watched_at)
       VALUES (${groupId}, LAST_INSERT_ID(), 3, ${sql(it.status || 'queued')}, ${sql(it.addedAt)},
               ${it.status === 'watched' ? 'NOW()' : 'NULL'});`,
      'SET @gt = LAST_INSERT_ID();'
    );
    const value = it.score >= 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(it.score); i++) {
      statements.push(`INSERT INTO votes (group_title_id, user_id, value) VALUES (@gt, ${VOTERS[i]}, ${value});`);
    }
  }
  execTestDb(statements.join('\n'));
}

async function registerAndLogin(page) {
  const username = uniqueUsername('car');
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

// Poster URLs point at TMDB's image CDN; answer them locally so tests never
// fetch anything from the real TMDB.
test.beforeEach(async ({ page }) => {
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 404, body: '' }));
});

const cardTitles = (page) => page.locator('.demo-title').allTextContents();

// Nothing to show yet: the hero with buttons only, and none of the old slides.
async function expectHeroOnly(page, username, lede) {
  await expect(page.locator('h1')).toHaveText(`Hi ${username}, what are we watching?`);
  await expect(page.locator('.v-lede')).toHaveText(lede);
  await expect(page.locator('#ticket, .demo-card, #top-picks-heading, .rslides, #queue, .how, main img')).toHaveCount(0);
}

test.describe('top picks for a member', () => {
  test('cards in rank order, heading with the group name, same order as group.php', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const name = `Carousel <Crew> & Co ${Date.now()}`; // checks escaping too
    const groupId = await createGroup(page, name);
    const tag = Date.now();
    seedQueue(groupId, [
      { name: `Moonlit Spoon Duel ${tag}`, score: 1, addedAt: '2026-01-01 10:00:00' },
      { name: `The Gravel Waltz ${tag}`, score: 3, addedAt: '2026-01-03 10:00:00' },
      { name: `Unvoted Pebble ${tag}`, score: 0, addedAt: '2026-01-02 10:00:00' },
      { name: `Grumbling Kettles ${tag}`, score: -1, addedAt: '2026-01-01 09:00:00' },
    ]);

    await page.goto('/index.php');
    await expect(page.locator('#top-picks-heading')).toHaveText(`Top picks in ${name}`);
    const expected = [
      `The Gravel Waltz ${tag}`, `Moonlit Spoon Duel ${tag}`, `Unvoted Pebble ${tag}`, `Grumbling Kettles ${tag}`,
    ];
    expect(await cardTitles(page)).toEqual(expected);
    expect(await page.locator('.demo-rank').allTextContents()).toEqual(["Tonight's pick", '#2', '#3', '#4']);
    const counts = [];
    for (const card of await page.locator('.demo-card').all()) { counts.push(await voteCounts(card)); }
    expect(counts).toEqual(['3/0', '1/0', '0/0', '0/1']);
    // sam voted only on the first; the others' votes are counted but not highlighted.
    await expect(page.locator('.demo-card .vote-count.is-active')).toHaveCount(1);
    await expect(page.locator('.demo-card').first().locator('.vote-count.is-active')).toHaveText('3 up (your vote)');
    await expect(page.locator('.demo-card button')).toHaveCount(0); // no voting here
    const links = page.locator('.demo-card');
    for (let i = 0; i < 4; i++) {
      await expect(links.nth(i)).toHaveAttribute('href', `group.php?id=${groupId}`);
      await expect(links.nth(i)).toBeVisible(); // all at once: no slideshow
    }
    await expect(page.locator('.demo-card.is-top')).toHaveCount(1);
    await expect(page.locator('.rslides, .rslides_tabs, .vote-btn, #queue')).toHaveCount(0);

    // The greeting, the buttons and the ticket are about the same group and title.
    await expect(page.locator('h1')).toHaveText('Hi sam, what are we watching?');
    await expect(page.locator('.v-lede')).toHaveText(`Tonight's pick in ${name}, by votes so far.`);
    await expect(page.getByRole('link', { name: 'Add a title', exact: true })).toHaveAttribute('href', `search.php?group=${groupId}`);
    await expect(page.getByRole('link', { name: 'Open group', exact: true })).toHaveAttribute('href', `group.php?id=${groupId}`);
    await expect(page.locator('.ticket-title')).toHaveText(expected[0]);
    await expect(page.locator('.ticket-meta')).toHaveText('Movie');
    expect(await voteCounts(page.locator('#ticket'))).toBe('3/0');
    await expect(page.locator('#ticket .vote-count.is-active')).toHaveText('3 up (your vote)');

    // Same ordering as the group page's queue table.
    await page.goto(`/group.php?id=${groupId}`);
    const groupOrder = await page.locator('.data-table').first().locator('tbody tr td:nth-child(2) strong').allTextContents();
    expect(groupOrder).toEqual(expected);
  });

  test('mixed votes: both counts show, my down vote is highlighted, and ups minus downs still ranks', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Mixed ${Date.now()}`);
    const t = Date.now();
    seedQueue(groupId, [
      { name: `Split ${t}`, score: 2, addedAt: '2026-01-01 10:00:00' }, // maya and jordan up...
      { name: `Liked ${t}`, score: 2, addedAt: '2026-01-02 10:00:00' },
    ]);
    execTestDb(`INSERT INTO votes (group_title_id, user_id, value) SELECT gt.group_title_id, 3, -1 FROM group_titles gt
                JOIN titles t ON t.title_id = gt.title_id WHERE t.name = 'Split ${t}';`); // ...and sam down
    await page.goto('/index.php');
    expect(await cardTitles(page)).toEqual([`Liked ${t}`, `Split ${t}`]);
    const split = page.locator('.demo-card').nth(1);
    expect(await voteCounts(split)).toBe('2/1');
    await expect(split.locator('.vote-count.is-active')).toHaveText('1 down (your vote)');
    await page.goto(`/group.php?id=${groupId}`);
    expect(await page.locator('#queue-scroll tbody strong').allTextContents()).toEqual([`Liked ${t}`, `Split ${t}`]);
    expect(await voteCounts(page.locator('#queue-scroll tbody tr').nth(1))).toBe('2/1');
  });

  test('a poster that does not load leaves the box with the title, on the card and the ticket', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Broken ${Date.now()}`);
    const name = `Broken Poster ${Date.now()}`;
    seedQueue(groupId, [{ name, score: 1, addedAt: '2026-01-01 10:00:00', poster: '/broken.jpg' }]);
    await page.goto('/index.php', { waitUntil: 'networkidle' }); // the route above answers 404
    await expect(page.locator('main img')).toHaveCount(0);
    for (const box of ['.demo-poster', '.ticket-poster']) {
      await expect(page.locator(`${box} > span`)).toHaveText(name);
      await expect(page.locator(`${box} > span`)).toBeVisible();
    }
  });

  test('a group with more than 5 queued titles shows them all in ranked order (ties: earliest added first)', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Seven ${Date.now()}`);
    const t = Date.now();
    seedQueue(groupId, [
      { name: `Seven A ${t}`, score: 2, addedAt: '2026-02-01 10:00:00' },
      { name: `Seven B ${t}`, score: 2, addedAt: '2026-01-15 10:00:00' }, // same score, added earlier -> first
      { name: `Seven C ${t}`, score: 3, addedAt: '2026-03-01 10:00:00' },
      { name: `Seven D ${t}`, score: 0, addedAt: '2026-01-01 10:00:00' },
      { name: `Seven E ${t}`, score: 1, addedAt: '2026-01-01 10:00:00' },
      { name: `Seven F ${t}`, score: -2, addedAt: '2026-01-01 10:00:00' },
      { name: `Seven G ${t}`, score: 0, addedAt: '2026-01-02 10:00:00' },
    ]);

    await page.goto('/index.php');
    expect(await cardTitles(page)).toEqual([
      `Seven C ${t}`, `Seven B ${t}`, `Seven A ${t}`, `Seven E ${t}`, `Seven D ${t}`, `Seven G ${t}`, `Seven F ${t}`,
    ]);
    await expect(page.locator('.picks-note')).toHaveText('7 titles, scroll sideways for more');
  });

  test('watched titles do not appear', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Watched ${Date.now()}`);
    const t = Date.now();
    seedQueue(groupId, [
      { name: `Already Seen Lagoon ${t}`, score: 3, addedAt: '2026-01-01 10:00:00', status: 'watched' },
      { name: `Still Queued Quarry ${t}`, score: 1, addedAt: '2026-01-02 10:00:00' },
    ]);

    await page.goto('/index.php');
    expect(await cardTitles(page)).toEqual([`Still Queued Quarry ${t}`]);
  });

  test('a valid poster shows on the card and the ticket; no poster or an invalid one gives a box with the title', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Posters ${Date.now()}`);
    const t = Date.now();
    seedQueue(groupId, [
      { name: `Poster Pelican ${t}`, score: 3, addedAt: '2026-01-01 10:00:00', poster: '/pelican-poster.jpg', year: 2020, genreId: 3 },
      { name: `Plain Pelican ${t}`, score: 2, addedAt: '2026-01-01 10:00:00', year: 2015, genreId: 5 },
      { name: `Sneaky Pelican ${t}`, score: 1, addedAt: '2026-01-01 10:00:00', poster: '../evil.jpg', mediaType: 'show' },
    ]);

    await page.unroute('https://image.tmdb.org/**'); // here the poster loads
    await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ path: require('path').resolve(__dirname, '..', '..', 'logo.png') }));
    await page.goto('/index.php');
    const cards = page.locator('.demo-card');
    await expect(cards).toHaveCount(3);
    const src = 'https://image.tmdb.org/t/p/w342/pelican-poster.jpg';
    await expect(cards.nth(0).locator('.demo-poster img')).toHaveAttribute('src', src);
    await expect(page.locator('#ticket .ticket-poster img')).toHaveAttribute('src', src);
    await expect(page.locator('.ticket-meta')).toHaveText('Movie · Comedy');

    await expect(cards.nth(1).locator('img')).toHaveCount(0);
    await expect(cards.nth(1).locator('.no-poster')).toHaveText(`Plain Pelican ${t}`);
    await expect(cards.nth(1).locator('.demo-meta')).toHaveText('Movie · Drama');

    // Invalid poster path: never turned into an image URL.
    await expect(cards.nth(2).locator('img')).toHaveCount(0);
    await expect(cards.nth(2).locator('.no-poster')).toHaveText(`Sneaky Pelican ${t}`);
    await expect(cards.nth(2).locator('.demo-meta')).toHaveText('TV show');
    expect(await page.content()).not.toContain('evil.jpg');

    // The top title without a poster: the ticket gets the box too.
    execTestDb(`UPDATE titles SET poster_path = NULL WHERE name = 'Poster Pelican ${t}';`);
    await page.goto('/index.php');
    await expect(page.locator('#ticket img')).toHaveCount(0);
    await expect(page.locator('#ticket .no-poster')).toHaveText(`Poster Pelican ${t}`);
  });

  test('a title with HTML in it is shown as text on the ticket and the card', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Escape ${Date.now()}`);
    const name = `<b id="sneaky">Bold</b> & "Quoted" ${Date.now()}`;
    seedQueue(groupId, [{ name, score: 1, addedAt: '2026-01-01 10:00:00' }]);
    await page.goto('/index.php');
    await expect(page.locator('.ticket-title')).toHaveText(name);
    await expect(page.locator('.demo-title')).toHaveText(name);
    await expect(page.locator('#sneaky')).toHaveCount(0);
  });
});

test.describe('the Top picks box fits its cards', () => {
  async function groupWith(page, count) {
    await login(page, 'sam', 'popcorn42');
    const t = Date.now();
    const groupId = await createGroup(page, `Box ${count} ${t}`);
    const names = Array.from({ length: count }, (_, i) => `Pick ${i + 1} ${t}`);
    seedQueue(groupId, names.map((name, i) => ({ name, score: 0, addedAt: `2026-01-01 10:0${i}:00`, poster: '/pick.jpg' })));
    await page.goto('/index.php');
    await page.evaluate(() => document.fonts.ready);
    return { groupId, names };
  }
  // Positions of the box, the full page column and every card (the "Add more titles" card too).
  const measure = (page) => page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, width: b.width }; };
    const wrap = document.querySelector('.picks').parentElement;
    const pad = parseFloat(getComputedStyle(wrap).paddingLeft);
    const w = r(wrap);
    const scroller = document.querySelector('.picks-scroll');
    return {
      box: r(document.querySelector('.picks')), page: { left: w.left + pad, right: w.right - pad },
      cards: [...document.querySelectorAll('.demo-card, .add-card')].map(r),
      hidden: scroller.scrollWidth - scroller.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  const near = (a, b) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1.5);

  for (const count of [1, 2, 3, 4, 5]) {
    test(`${count} title${count === 1 ? '' : 's'}: the box is as wide as its cards, and centered`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      const { groupId, names } = await groupWith(page, count);
      expect(await cardTitles(page)).toEqual(names);

      const add = page.getByRole('link', { name: 'Add more titles', exact: true });
      await expect(add).toHaveCount(count < 3 ? 1 : 0);
      if (count < 3) {
        await expect(add).toHaveAttribute('href', `search.php?group=${groupId}`);
        await expect(page.locator('.demo-queue > li').last().locator('.add-card')).toHaveCount(1); // the next spot
      }
      const spots = count < 3 ? count + 1 : count;
      const m = await measure(page);
      expect(m.cards).toHaveLength(spots);
      expect(m.hidden).toBeLessThanOrEqual(1);
      expect(new Set(m.cards.map((c) => Math.round(c.top))).size).toBe(1);        // one row
      const inside = 28; // the box's own padding
      near(m.cards[0].left - m.box.left, inside);
      near(m.box.right - m.cards[spots - 1].right, inside);
      near(m.box.left - m.page.left, m.page.right - m.box.right);                  // centered
      const fullCard = (m.page.right - m.page.left - 2 * inside - 4 * 16) / 5;     // the same card size every time
      for (const c of m.cards) { near(c.width, fullCard); }

      // Phone: stacked rows, nothing to scroll sideways.
      await page.setViewportSize({ width: 375, height: 700 });
      const p = await measure(page);
      expect(p.hidden).toBeLessThanOrEqual(1);
      expect(p.pageOverflow).toBeLessThanOrEqual(0);
      expect(new Set(p.cards.map((c) => Math.round(c.top))).size).toBe(spots);
      if (count < 3) { expect((await add.boundingBox()).height).toBeGreaterThanOrEqual(44); }
    });
  }

  test('8 titles: 5 cards wide, the rest by scrolling, with the arrow keys or Tab', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const { names } = await groupWith(page, 8);
    expect(await cardTitles(page)).toEqual(names);
    await expect(page.locator('.add-card')).toHaveCount(0);

    const m = await measure(page);
    near(m.box.left, m.page.left);
    near(m.box.right, m.page.right);
    near(m.cards[4].right, m.box.right - 28);          // the fifth card ends at the box's inner edge
    expect(m.cards[5].left).toBeGreaterThan(m.cards[4].right);
    expect(m.hidden).toBeGreaterThan(300);
    expect(m.pageOverflow).toBeLessThanOrEqual(0);

    const row = page.getByRole('group', { name: 'Top picks, scrolls sideways' });
    const scrolled = () => row.evaluate((el) => el.scrollLeft);
    await row.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(scrolled).toBeGreaterThan(0);

    await row.evaluate((el) => { el.scrollLeft = 0; });
    await row.focus();
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); }
    const last = page.locator('.demo-card').last();
    await expect(last).toBeFocused();
    await expect(last.locator('.demo-title')).toBeInViewport({ ratio: 1 });
    expect(await scrolled()).toBeGreaterThan(300);
    await row.evaluate((el) => { el.scrollLeft = el.scrollWidth; }); // at the very end there is room for its focus outline
    const room = await last.evaluate((el) => el.closest('.picks-scroll').getBoundingClientRect().right - el.getBoundingClientRect().right);
    expect(room).toBeGreaterThanOrEqual(6);
  });

  test('8 titles on a phone: a swipe row of upright cards, with the next card peeking in', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await groupWith(page, 8);
    const m = await measure(page);
    expect(new Set(m.cards.map((c) => Math.round(c.top))).size).toBe(1);
    expect(m.cards[1].left).toBeLessThan(m.box.right);
    expect(m.cards[1].right).toBeGreaterThan(m.box.right - 12); // cut off, so it is clear there is more
    expect(m.hidden).toBeGreaterThan(600);
    expect(m.pageOverflow).toBeLessThanOrEqual(0);
  });

  test('posters after the fifth wait until they are scrolled near', async ({ page }) => {
    await groupWith(page, 8);
    // Read from the page's HTML: a poster that failed to load is no longer in the page itself.
    const html = await (await page.request.get('/index.php')).text();
    const lazy = [...html.matchAll(/class="demo-poster[^]*?<img ([^>]*)>/g)].map((m) => m[1].includes('loading="lazy"'));
    expect(lazy).toEqual([false, false, false, false, false, true, true, true]);
  });
});

test.describe('nothing to show yet', () => {
  test('logged out: none of the members page (see home_visitor.spec.js)', async ({ page }) => {
    await page.goto('/index.php');
    await expect(page.locator('#top-picks-heading, a.demo-card, main a[href^="group.php"]')).toHaveCount(0);
    await expect(page.locator('h1')).not.toContainText('what are we watching');
  });

  test('in no group: one button, to create or join one', async ({ page }) => {
    const username = await registerAndLogin(page);
    await page.goto('/index.php');
    await expectHeroOnly(page, username, "You're not in a group yet.");
    await expect(page.locator('main a')).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Create or join a group', exact: true })).toHaveAttribute('href', 'groups.php');
  });

  test('an empty queue (only watched titles): Find a title and Open group', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const name = `Carousel <Empty> ${Date.now()}`;
    const groupId = await createGroup(page, name); // now sam's most recent group
    seedQueue(groupId, [
      { name: `Only Watched Wharf ${Date.now()}`, score: 2, addedAt: '2026-01-01 10:00:00', status: 'watched' },
    ]);
    await page.goto('/index.php');
    await expectHeroOnly(page, 'sam', `Nothing queued in ${name} yet.`);
    await expect(page.locator('main a')).toHaveCount(2);
    await expect(page.locator('main').getByRole('link', { name: 'Find a title', exact: true })).toHaveAttribute('href', `search.php?group=${groupId}`);
    await expect(page.getByRole('link', { name: 'Open group', exact: true })).toHaveAttribute('href', `group.php?id=${groupId}`);
  });
});

test.describe('which group the page shows', () => {
  test('a non-member or garbage last_group cookie is ignored; the most recently joined group is used', async ({ page, context }) => {
    await registerAndLogin(page);
    const name = `Carousel Mine ${Date.now()}`;
    const groupId = await createGroup(page, name);
    seedQueue(groupId, [{ name: `Mine Marmot ${Date.now()}`, score: 1, addedAt: '2026-01-01 10:00:00' }]);

    // '2' is a real group this user is not in; '1%20OR%201%3D1' arrives in PHP as "1 OR 1=1".
    for (const value of ['2', 'abc', '1%20OR%201%3D1', '-5']) {
      await context.addCookies([{ name: 'last_group', value, domain: '127.0.0.1', path: '/' }]);
      await page.goto('/index.php');
      await expect(page.locator('#top-picks-heading')).toHaveText(`Top picks in ${name}`);
      await expect(page.getByRole('link', { name: 'Open group', exact: true })).toHaveAttribute('href', `group.php?id=${groupId}`);
    }
  });

  test('a valid member cookie wins over the most recently joined group', async ({ page, context }) => {
    await registerAndLogin(page);
    const older = `Carousel Older ${Date.now()}`;
    const olderId = await createGroup(page, older);
    const newer = `Carousel Newer ${Date.now()}`;
    const newerId = await createGroup(page, newer);
    seedQueue(olderId, [{ name: `Older Otter ${Date.now()}`, score: 1, addedAt: '2026-01-01 10:00:00' }]);
    seedQueue(newerId, [{ name: `Newer Newt ${Date.now()}`, score: 1, addedAt: '2026-01-01 10:00:00' }]);

    await page.goto('/index.php');
    await expect(page.locator('#top-picks-heading')).toHaveText(`Top picks in ${newer}`);

    await context.addCookies([{ name: 'last_group', value: String(olderId), domain: '127.0.0.1', path: '/' }]);
    await page.goto('/index.php');
    await expect(page.locator('#top-picks-heading')).toHaveText(`Top picks in ${older}`);
  });
});

test.describe('layout', () => {
  const LONG_TITLE = 'The Extraordinarily Long and Winding Chronicle of the Seventeen Reluctant Lighthouse '
    + 'Keepers Who Accidentally Founded a Marching Band '
    + 'Supercalifragilisticexpialidociouslyunbreakablewordthatgoesonandonandon';

  test('long titles, names and usernames fit at every width: no sideways scrolling, titles at most 3 lines', async ({ page }) => {
    const username = uniqueUsername('W').padEnd(30, 'W');
    execTestDb(`INSERT INTO users (username, email, password_hash)
                SELECT '${username}', '${username}@example.com', password_hash FROM users WHERE username = 'sam';`);
    await login(page, username, 'popcorn42');
    const groupId = await createGroup(page, `G${Date.now()}`.padEnd(50, 'W'));
    const t = Date.now();
    seedQueue(groupId, [5, 4, 3, 2, 1].map((n) => ({
      name: `${n} ${LONG_TITLE} ${t}`.slice(0, 200), score: n % 4, addedAt: '2026-01-01 10:00:00', genreId: 4,
      poster: n % 2 ? '/long-title-poster.jpg' : null,
    })));

    for (const width of [1280, 1024, 768, 641, 375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/index.php');
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('.demo-card')).toHaveCount(5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}`).toBeLessThanOrEqual(0);

      const problems = await page.evaluate(() => {
        const bad = [];
        // offsetHeight ignores the ticket's tilt, which would make a box look taller.
        for (const el of document.querySelectorAll('.ticket-title, .demo-title, .no-poster > span')) {
          if (el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight) > 3.1) { bad.push('lines: ' + el.className); }
        }
        for (const card of document.querySelectorAll('.demo-card')) {
          const c = card.getBoundingClientRect();
          for (const el of card.querySelectorAll('.demo-title, .demo-poster, .vote-counts')) {
            const r = el.getBoundingClientRect();
            if (r.right > c.right + 1 || r.bottom > c.bottom + 1) { bad.push('outside card: ' + el.className); }
          }
        }
        for (const el of document.querySelectorAll('main a')) {
          if (el.offsetHeight < 44) { bad.push('under 44px: ' + el.textContent.trim()); }
        }
        return bad;
      });
      expect(problems, `${width}`).toEqual([]);
    }
  });
});
