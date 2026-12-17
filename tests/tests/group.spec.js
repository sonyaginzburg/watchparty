const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');

// Combined locator: the score span is .score (nonzero) or .score-zero (exactly 0).
const SCORE_SELECTOR = '.score, .score-zero';

test.describe('queue ranking (group 1, read-only)', () => {
  test('a member sees the correct order, including the added_at tie-break', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=1');

    const titles = await page.locator('.data-table tbody tr td:nth-child(2) strong').allInnerTexts();
    expect(titles).toEqual(['Parasite', 'Everything Everywhere All at Once', 'Severance']);
  });

  test("maya's own vote is highlighted on each row", async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=1');

    const rows = page.locator('.data-table tbody tr');
    await expect(rows.nth(0).locator('.vote-up')).toHaveClass(/is-active/);   // Parasite: maya +1
    await expect(rows.nth(1).locator('.vote-up')).toHaveClass(/is-active/);   // Everything Everywhere: maya +1
    await expect(rows.nth(2).locator('.vote-down')).toHaveClass(/is-active/); // Severance: maya -1
  });
});

test.describe('queue ranking (group 2, read-only)', () => {
  test('a title with no votes still appears, with score 0', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=2');

    await expect(page.locator('.data-table tbody tr')).toHaveCount(1);
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('0');
  });
});

test.describe('access control', () => {
  test('a non-existent group and a group I am not in show the same notice', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');

    await page.goto('/group.php?id=999');
    await expect(page).toHaveURL(/groups\.php\?denied=1/);
    const noticeForMissing = await page.locator('.error-box').innerText();

    // Apartment 4B (group 2): maya is never a member of it in the seed data.
    await page.goto('/group.php?id=2');
    await expect(page).toHaveURL(/groups\.php\?denied=1/);
    const noticeForNotMine = await page.locator('.error-box').innerText();

    expect(noticeForMissing).toBe(noticeForNotMine);
  });

  test('logged-out visit redirects to login', async ({ page }) => {
    await page.goto('/group.php?id=1');
    await expect(page).toHaveURL(/login\.php$/);
  });
});

test.describe('voting', () => {
  test('up, down, and clear each update the score, and a repeat vote never doubles it', async ({ page }) => {
    // Uses group 2's lone, zero-vote item and ends on "clear", so this test
    // restores the exact state it found - no dependency on run order.
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');

    await page.locator('.vote-up').first().click();
    await expect(page).toHaveURL(/group\.php\?id=2/);
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('1');
    await expect(page.locator('.vote-up').first()).toHaveClass(/is-active/);

    // Clicking "up" again must update the one vote row, not add a second.
    await page.locator('.vote-up').first().click();
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('1');

    await page.locator('.vote-down').first().click();
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('-1');
    await expect(page.locator('.vote-down').first()).toHaveClass(/is-active/);

    await page.locator('.vote-clear').first().click();
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('0');
    await expect(page.locator('.vote-up').first()).not.toHaveClass(/is-active/);
    await expect(page.locator('.vote-down').first()).not.toHaveClass(/is-active/);
  });
});

test.describe('vote.php rejects invalid requests', () => {
  test('an invalid action returns 403 and changes nothing', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');
    const csrf = await page.locator('input[name="csrf"]').first().inputValue();

    const response = await page.request.post('/vote.php', {
      form: { csrf, group_title_id: '4', action: 'sideways' },
    });
    expect(response.status()).toBe(403);

    await page.goto('/group.php?id=2');
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('0');
  });

  test("voting on a group_title I'm not a member of returns 403 and changes nothing", async ({ page }) => {
    // group_title_id 4 belongs to group 2 (Apartment 4B); maya is not in it.
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=1');
    const csrf = await page.locator('input[name="csrf"]').first().inputValue();

    const response = await page.request.post('/vote.php', {
      form: { csrf, group_title_id: '4', action: 'up' },
    });
    expect(response.status()).toBe(403);

    await login(page, 'jordan', 'movienight'); // an actual group-2 member, to check it's untouched
    await page.goto('/group.php?id=2');
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('0');
  });

  test('a missing CSRF token is rejected and changes nothing', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');

    const response = await page.request.post('/vote.php', {
      form: { group_title_id: '4', action: 'up' }, // no csrf field at all
    });
    expect(response.url()).toMatch(/groups\.php\?expired=1/);
    const body = await response.text();
    expect(body).toContain('session expired');

    await page.goto('/group.php?id=2');
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('0');
  });

  test('a wrong CSRF token is rejected and changes nothing', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');

    const response = await page.request.post('/vote.php', {
      form: { csrf: 'not-the-real-token', group_title_id: '4', action: 'up' },
    });
    expect(response.url()).toMatch(/groups\.php\?expired=1/);
    const body = await response.text();
    expect(body).toContain('session expired');

    await page.goto('/group.php?id=2');
    await expect(page.locator(SCORE_SELECTOR).first()).toHaveText('0');
  });
});
