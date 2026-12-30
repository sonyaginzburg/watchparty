// Home-page carousel fed from the database (index.php). All titles here are
// invented and inserted straight into watchparty_test. No timing or
// auto-advance assertions: only what is rendered.
const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, createGroup } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const STATIC_SLIDES = ['images/slide1.png', 'images/slide2.png', 'images/slide3.png', 'images/slide4.png'];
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

const cardTitles = (page) => page.locator('.pick-slides .pick-title').allTextContents();

async function expectStaticSlides(page) {
  const imgs = page.locator('.slideshow .rslides img');
  await expect(imgs).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await expect(imgs.nth(i)).toHaveAttribute('src', STATIC_SLIDES[i]);
  }
  await expect(page.locator('.pick-card')).toHaveCount(0);
  await expect(page.locator('#top-picks-heading')).toHaveCount(0);
  await expect(page.locator('#queue .stub')).toHaveCount(3); // the example queue stays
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
    expect(await page.locator('.pick-rank').allTextContents()).toEqual(['#1', '#2', '#3', '#4']);
    expect(await page.locator('.pick-score strong').allTextContents()).toEqual(['+3', '+1', '0', '-1']);
    const links = page.locator('.pick-card');
    for (let i = 0; i < 4; i++) {
      await expect(links.nth(i)).toHaveAttribute('href', `group.php?id=${groupId}`);
    }
    // The real carousel replaces the example "+5" queue.
    await expect(page.locator('#queue')).toHaveCount(0);

    // Same ordering as the group page's queue table.
    await page.goto(`/group.php?id=${groupId}`);
    const groupOrder = await page.locator('.data-table').first().locator('tbody tr td:nth-child(2) strong').allTextContents();
    expect(groupOrder).toEqual(expected);
  });

  test('a group with more than 5 queued titles shows only the top 5 (ties: earliest added first)', async ({ page }) => {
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
      `Seven C ${t}`, `Seven B ${t}`, `Seven A ${t}`, `Seven E ${t}`, `Seven D ${t}`,
    ]);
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

  test('a valid poster gives an image card; no poster or an invalid one gives a text card', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Posters ${Date.now()}`);
    const t = Date.now();
    seedQueue(groupId, [
      { name: `Poster Pelican ${t}`, score: 3, addedAt: '2026-01-01 10:00:00', poster: '/pelican-poster.jpg', year: 2020, genreId: 3 },
      { name: `Plain Pelican ${t}`, score: 2, addedAt: '2026-01-01 10:00:00', year: 2015, genreId: 5 },
      { name: `Sneaky Pelican ${t}`, score: 1, addedAt: '2026-01-01 10:00:00', poster: '../evil.jpg', mediaType: 'show' },
    ]);

    await page.goto('/index.php');
    const cards = page.locator('.pick-card');
    await expect(cards).toHaveCount(3);

    await expect(cards.nth(0)).toHaveClass(/pick-card-poster/);
    const img = cards.nth(0).locator('img.pick-poster');
    await expect(img).toHaveAttribute('src', 'https://image.tmdb.org/t/p/w342/pelican-poster.jpg');
    await expect(img).toHaveAttribute('alt', `Poster Pelican ${t}`);

    await expect(cards.nth(1)).toHaveClass(/pick-card-text/);
    await expect(cards.nth(1).locator('img')).toHaveCount(0);
    await expect(cards.nth(1).locator('.pick-meta')).toHaveText('Movie, 2015 · Drama');

    // Invalid poster path: never turned into an image URL.
    await expect(cards.nth(2)).toHaveClass(/pick-card-text/);
    await expect(cards.nth(2).locator('img')).toHaveCount(0);
    await expect(cards.nth(2).locator('.pick-meta')).toHaveText('TV show');
    expect(await page.content()).not.toContain('evil.jpg');
  });
});

test.describe('fallback to the static slides', () => {
  test('logged out: none of the members carousel, its slides or its example queue (see home_visitor.spec.js)', async ({ page }) => {
    await page.goto('/index.php');
    await expect(page.locator('.pick-card, #top-picks-heading, #queue, .slideshow, img[src^="images/slide"]')).toHaveCount(0);
  });

  test('logged in but in no group', async ({ page }) => {
    await registerAndLogin(page);
    await page.goto('/index.php');
    await expectStaticSlides(page);
  });

  test('the group has no queued titles', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Empty ${Date.now()}`); // now sam's most recent group
    seedQueue(groupId, [
      { name: `Only Watched Wharf ${Date.now()}`, score: 2, addedAt: '2026-01-01 10:00:00', status: 'watched' },
    ]);
    await page.goto('/index.php');
    await expectStaticSlides(page);
  });
});

test.describe('which group the carousel uses', () => {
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
      await expect(page.locator('body')).not.toContainText('Back to');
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

test.describe('card layout', () => {
  const LONG_TITLE = 'The Extraordinarily Long and Winding Chronicle of the Seventeen Reluctant Lighthouse '
    + 'Keepers Who Accidentally Founded a Marching Band on the Far Side of the Fog '
    + 'Supercalifragilisticexpialidociouslyunbreakablewordthatgoesonandonandon';

  // The title must stay inside the card (wrapped/clipped), and the card keeps its fixed height.
  async function expectTitleInsideCard(page, cardHeight) {
    const card = page.locator('.pick-card').first();
    const title = card.locator('.pick-title');
    const c = await card.boundingBox();
    const ti = await title.boundingBox();
    expect(Math.round(c.height)).toBe(cardHeight);
    expect(ti.x + ti.width).toBeLessThanOrEqual(c.x + c.width + 1);
    expect(ti.y + ti.height).toBeLessThanOrEqual(c.y + c.height + 1);
    // Nothing overflows sideways inside the card.
    const overflow = await card.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    // Clipped to at most 3 lines.
    const lines = await title.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
    expect(lines).toBeLessThanOrEqual(3.05);
  }

  test('a very long title is wrapped and clipped inside the card, desktop and phone, text and poster card', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Carousel Long ${Date.now()}`);
    const name = `${LONG_TITLE} ${Date.now()}`.slice(0, 200); // titles.name is VARCHAR(200)
    seedQueue(groupId, [{ name, score: 1, addedAt: '2026-01-01 10:00:00', year: 2024, genreId: 1 }]);

    // A single slide: the plugin is not started, so no pager dots.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/index.php');
    await expect(page.locator('.pick-card')).toHaveCount(1);
    await expect(page.locator('.rslides_tabs')).toHaveCount(0);
    await expect(page.locator('.pick-title')).toHaveText(name); // full text is in the page, only visually clipped
    await expectTitleInsideCard(page, 340);

    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/index.php');
    await expectTitleInsideCard(page, 260);

    // Same title as a poster card (narrower text column).
    const titleId = queryTestDb(`SELECT title_id FROM group_titles WHERE group_id = ${groupId}`)[0].title_id;
    execTestDb(`UPDATE titles SET poster_path = '/long-title-poster.jpg' WHERE title_id = ${titleId};`);
    await page.goto('/index.php');
    await expect(page.locator('.pick-card-poster')).toHaveCount(1);
    await expectTitleInsideCard(page, 260);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/index.php');
    await expectTitleInsideCard(page, 340);
  });
});
