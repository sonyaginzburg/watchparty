const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');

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
    await expect(page.locator('a:has-text("Add it manually")')).toHaveAttribute('href', 'add_title.php');
  });

  test('a TMDB 500 shows the friendly fallback with the manual link', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/search.php?q=zzzzerror500');

    await expect(page.locator('.notice-warn')).toContainText("couldn't reach TMDB");
    await expect(page.locator('a:has-text("Add it manually")')).toBeVisible();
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

test.describe('?group= preselect', () => {
  test('a group id I am not a member of is ignored', async ({ page }) => {
    await login(page, 'maya', 'watchparty123'); // not a member of group 2 (Apartment 4B)
    await page.goto('/search.php?group=2&q=zzzznoresults');

    await expect(page.locator('a:has-text("Add it manually")')).toHaveAttribute('href', 'add_title.php');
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
    await expect(page.locator('a:has-text("Add it manually")')).toBeVisible();
  });
});
