const { test, expect } = require('@playwright/test');
const { login, createGroup } = require('../helpers/users');

test.describe('search results', () => {
  test('a normal query renders invented result cards', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=wonderslug');

    await expect(page.locator('.search-card')).toHaveCount(2);
    await expect(page.locator('.search-card-body h3').first()).toHaveText('Wonderslug Rises');
    await expect(page.locator('.search-card-body h3').nth(1)).toHaveText('The Parchment Office');
  });

  test('no results shows the friendly message and the manual-entry link', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=zzzznoresults');

    await expect(page.locator('.notice-warn')).toContainText('No results for');
    await expect(page.locator('.notice-warn a:has-text("Add it manually")')).toHaveAttribute('href', 'add_title.php');
  });

  test('a TMDB 500 shows the friendly fallback with the manual link', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=zzzzerror500');

    await expect(page.locator('.notice-warn')).toContainText("couldn't reach TMDB");
    await expect(page.locator('.notice-warn a:has-text("Add it manually")')).toBeVisible();
  });

  test('a slow TMDB response times out and shows the friendly fallback', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=zzzzslow', { timeout: 15000 });

    await expect(page.locator('.notice-warn')).toContainText("couldn't reach TMDB");
  });

  test('a query under 2 characters is rejected without calling TMDB', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=a');

    await expect(page.locator('.notice-warn')).toContainText('at least 2 characters');
  });

  test('the rate limit kicks in after repeated searches', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    for (let i = 0; i < 10; i++) {
      await page.goto(`/search.php?q=ratelimittest${i}`);
    }
    await page.goto('/search.php?q=oneTooMany');

    await expect(page.locator('.notice-warn')).toContainText('searching too fast');
  });

  test('a logged-out visit redirects to login', async ({ page }) => {
    await page.goto('/search.php?q=anything');
    await expect(page).toHaveURL(/login\.php$/);
  });
});

test.describe('search relevance', () => {
  // See MANY_RESULTS in fake-tmdb-server.js: 16 results in "TMDB's order",
  // 11 of which pass the filter (votes >= 25 OR popularity >= 20).
  const titles = (page) => page.locator('.search-card-body h3').allTextContents();

  const KEPT_IN_TMDB_ORDER = [
    'Cobblestone Orchestra', 'Lantern Keepers', 'Glass Pigeons', 'Tin Harbor', 'Velvet Ferry',
    'Paper Comets', 'Hollow Mile', 'Saffron Tunnel', 'Brass Meadow', 'Kettle Island', 'ZzzzMany',
  ];
  const OBSCURE = ['Murmur of the Bog', 'Quiet Static', 'Dusty Ledger'];

  test('by default: obscure results hidden, TMDB order kept, at most 10 shown', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=zzzzmany%20order'); // no exact title match for this text

    const shown = await titles(page);
    // TMDB's order, cut to 10. Sorting by popularity would instead put Glass
    // Pigeons (55) second and Paper Comets (1.5) last.
    expect(shown).toEqual(KEPT_IN_TMDB_ORDER.slice(0, 10));
    for (const name of OBSCURE) {
      expect(shown).not.toContain(name);
    }
    // Kept by popularity alone (55, only 5 votes), and by the >= boundaries.
    expect(shown).toContain('Glass Pigeons');
    expect(shown).toContain('Tin Harbor');   // exactly 25 votes
    expect(shown).toContain('Velvet Ferry'); // exactly 20 popularity
    // Person and adult results never show.
    expect(shown).not.toContain('Invented Person');
    expect(shown).not.toContain('Invented Adult Feature');
    await expect(page.locator('.search-fallback')).toHaveCount(0);
  });

  test('an exact title match (any case) jumps to the top, the rest stay in TMDB order', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=ZZZZMANY');

    const shown = await titles(page);
    expect(shown).toHaveLength(10);
    expect(shown[0]).toBe('ZzzzMany'); // 16th in TMDB's list
    expect(shown.slice(1)).toEqual(KEPT_IN_TMDB_ORDER.slice(0, 9)); // Kettle Island now cut
  });

  test('"Show all results" reveals the hidden ones; "Show fewer results" goes back', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    const groupId = await createGroup(page, `Search Show All ${Date.now()}`);
    await page.goto(`/search.php?group=${groupId}&q=zzzzmany`);

    const showAll = page.locator('a:has-text("Show all results")');
    await expect(showAll).toHaveAttribute('href', `search.php?q=zzzzmany&group=${groupId}&all=1`);
    await showAll.click();

    const shown = await titles(page);
    expect(shown).toEqual([
      'ZzzzMany', 'Cobblestone Orchestra', 'Murmur of the Bog', 'Lantern Keepers', 'Glass Pigeons',
      'Tin Harbor', 'Quiet Static', 'Velvet Ferry', 'Paper Comets', 'Hollow Mile', 'Saffron Tunnel',
      'Dusty Ledger', 'Brass Meadow', 'Kettle Island',
    ]); // 16 minus the person and the adult title
    await expect(page.locator('a:has-text("Show all results")')).toHaveCount(0);
    // Choosing still carries the group (the button now names it: "Add to <group>").
    await expect(page.locator('.search-card .search-card-body a.btn').first())
      .toHaveAttribute('href', `add_title.php?tmdb_id=910016&media_type=movie&group=${groupId}`);

    await page.click('a:has-text("Show fewer results")');
    await expect(page).toHaveURL(new RegExp(`search\\.php\\?q=zzzzmany&group=${groupId}$`));
    expect(await titles(page)).toHaveLength(10);
  });

  test('no "Show all results" link when nothing is hidden', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=wonderslug'); // 2 results, both well known

    await expect(page.locator('.search-card')).toHaveCount(2);
    await expect(page.locator('a:has-text("Show all results")')).toHaveCount(0);
    await expect(page.locator('a:has-text("Show fewer results")')).toHaveCount(0);
  });

  test('when everything is obscure, the unfiltered list is shown with a note', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=zzzzallobscure');

    expect(await titles(page)).toEqual(['Lint Collector', 'Puddle Patrol', 'Faint Humming']);
    await expect(page.locator('.search-fallback')).toHaveText('No well-known matches, showing everything TMDB found.');
    await expect(page.locator('a:has-text("Show all results")')).toHaveCount(0); // nothing hidden
  });

  test('all=1 searches count toward the search rate limit', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    for (let i = 0; i < 9; i++) {
      await page.goto(`/search.php?q=ratelimitall${i}`);
    }
    await page.goto('/search.php?q=zzzzmany&all=1'); // 10th search: allowed
    await expect(page.locator('.search-card')).toHaveCount(14);

    await page.goto('/search.php?q=zzzzmany&all=1'); // 11th: refused
    await expect(page.locator('.notice-warn')).toContainText('searching too fast');
    await expect(page.locator('.search-card')).toHaveCount(0);
  });
});

test.describe('?group= preselect', () => {
  test('a group id I am not a member of is ignored', async ({ page }) => {
    await login(page, 'maya', 'watchparty123'); // not a member of group 2 (Apartment 4B)
    await page.goto('/search.php?group=2&q=zzzznoresults');

    await expect(page.locator('.notice-warn a:has-text("Add it manually")')).toHaveAttribute('href', 'add_title.php');
  });
});

test.describe('footer attribution', () => {
  test('the TMDB logo and exact attribution text appear on more than one page', async ({ page }) => {
    for (const path of ['/index.php', '/login.php']) {
      await page.goto(path);
      await expect(page.locator('footer img[src="images/tmdb-logo.svg"]')).toBeVisible();
      await expect(page.locator('footer')).toContainText(
        'This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.'
      );
    }
  });
});

test.describe('the token is never exposed', () => {
  test('the dummy TMDB token never appears in page source', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=wonderslug');

    const html = await page.content();
    expect(html).not.toContain('dummy-test-token-123');
  });
});

test.describe('missing token', () => {
  test('a missing TMDB token shows the fallback (separate server, no token configured)', async ({ page }) => {
    // This uses the third webServer (port 8083) from playwright.config.js,
    // which deliberately has no WATCHPARTY_TMDB_TOKEN set and no config.php.
    await page.goto('http://127.0.0.1:8083/login.php');
    await page.fill('#username', 'jordan');
    await page.fill('#password', 'movienight');
    await page.click('input[type="submit"]');

    await page.goto('http://127.0.0.1:8083/search.php?q=anything');
    await expect(page.locator('.notice-warn')).toContainText("couldn't reach TMDB");
    await expect(page.locator('.notice-warn a:has-text("Add it manually")')).toBeVisible();
  });
});
