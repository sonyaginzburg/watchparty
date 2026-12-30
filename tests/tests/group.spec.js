const { test, expect } = require('@playwright/test');
const { login, voteCounts } = require('../helpers/users');
const { queryTestDb } = require('../helpers/db');

// The first queue row's counts, as "ups/downs". Waits, because voting reloads the page.
const expectCounts = (page, counts) => expect.poll(() => voteCounts(page.locator('#queue-scroll tbody tr').first())).toBe(counts);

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

    const up = (name) => page.getByRole('button', { name: `Vote up for ${name}`, exact: true });
    const down = (name) => page.getByRole('button', { name: `Vote down for ${name}`, exact: true });

    // Parasite: maya +1
    await expect(up('Parasite')).toHaveClass(/is-active/);
    await expect(up('Parasite')).toHaveAttribute('aria-pressed', 'true');
    await expect(down('Parasite')).toHaveAttribute('aria-pressed', 'false');
    // Everything Everywhere: maya +1
    await expect(up('Everything Everywhere All at Once')).toHaveClass(/is-active/);
    // Severance: maya -1
    await expect(down('Severance')).toHaveClass(/is-active/);
    await expect(down('Severance')).toHaveAttribute('aria-pressed', 'true');
    await expect(up('Severance')).toHaveAttribute('aria-pressed', 'false');
    await expect(up('Severance')).not.toHaveClass(/is-active/);
  });

  test('the counts beside the thumbs match the votes, and there is no score column', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=1');
    const rows = page.locator('#queue-scroll tbody tr');
    const saved = queryTestDb(`SELECT t.name, SUM(v.value = 1) AS ups, SUM(v.value = -1) AS downs FROM group_titles gt
      JOIN titles t ON t.title_id = gt.title_id JOIN votes v ON v.group_title_id = gt.group_title_id
      WHERE gt.group_id = 1 AND gt.status = 'queued' GROUP BY gt.group_title_id`);
    expect(saved).toHaveLength(3);
    for (const { name, ups, downs } of saved) {
      const row = rows.filter({ hasText: name });
      expect(await voteCounts(row)).toBe(`${ups}/${downs}`);
      await expect(row).toContainText(`${ups} up, ${downs} down`); // for screen readers
    }
    await expect(page.locator('#queue-scroll th')).toHaveText(['Rank', 'Title', 'Genre', 'Streaming on', 'Why watch it', 'Added by', 'Votes', 'Owner actions']);
  });

  test('every queued title has thumbs up / down buttons with accessible names and tooltips', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=1');

    for (const name of ['Parasite', 'Everything Everywhere All at Once', 'Severance']) {
      const up = page.getByRole('button', { name: `Vote up for ${name}`, exact: true });
      const down = page.getByRole('button', { name: `Vote down for ${name}`, exact: true });
      const clear = page.getByRole('button', { name: `Clear my vote for ${name}`, exact: true });

      await expect(up).toHaveAttribute('type', 'submit');
      await expect(up).toHaveAttribute('title', 'Vote up');
      await expect(up.locator('svg.vote-icon')).toHaveCount(1);
      await expect(down).toHaveAttribute('type', 'submit');
      await expect(down).toHaveAttribute('title', 'Vote down');
      await expect(down.locator('svg.vote-icon')).toHaveCount(1);
      await expect(clear).toHaveText('Clear');
      // The stored values are unchanged: the buttons still submit action=up / action=down.
      await expect(up).toHaveAttribute('value', 'up');
      await expect(down).toHaveAttribute('value', 'down');
    }
    // No old "+1" / "-1" text buttons left.
    await expect(page.locator('.vote-form button', { hasText: /^[+-]1$/ })).toHaveCount(0);
  });

  test('the icon for my current vote is filled, the other is an outline', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=1');

    const fillOf = (loc) => loc.locator('svg.vote-icon').evaluate((el) => getComputedStyle(el).fill);
    const up = page.getByRole('button', { name: 'Vote up for Parasite', exact: true });
    const down = page.getByRole('button', { name: 'Vote down for Parasite', exact: true });
    expect(await fillOf(up)).not.toBe('none'); // maya voted up: solid thumb
    expect(await fillOf(down)).toBe('none');   // outline only
  });

  test('vote buttons are at least 44x44 px on a phone-width screen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=1');

    for (const label of ['Vote up for Parasite', 'Vote down for Parasite', 'Clear my vote for Parasite']) {
      const box = await page.getByRole('button', { name: label, exact: true }).boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('queue ranking (group 2, read-only)', () => {
  test('a title with no votes still appears, with 0 and 0', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=2');

    await expect(page.locator('.data-table tbody tr')).toHaveCount(1);
    await expectCounts(page, '0/0');
  });
});

test.describe('access control', () => {
  test('a non-existent group and a group I am not in show the same notice', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');

    await page.goto('/group.php?id=999');
    await expect(page).toHaveURL(/groups\.php$/);
    const noticeForMissing = await page.locator('.flash.notice-warn').innerText();

    // Apartment 4B (group 2): maya is never a member of it in the seed data.
    await page.goto('/group.php?id=2');
    await expect(page).toHaveURL(/groups\.php$/);
    const noticeForNotMine = await page.locator('.flash.notice-warn').innerText();

    expect(noticeForMissing).toBe("You don't have access to that group.");
    expect(noticeForMissing).toBe(noticeForNotMine);
  });

  test('logged-out visit redirects to login', async ({ page }) => {
    await page.goto('/group.php?id=1');
    await expect(page).toHaveURL(/login\.php$/);
  });
});

test.describe('voting', () => {
  test('up, down, and clear each update the counts, and a repeat vote never doubles it', async ({ page }) => {
    // Uses group 2's lone, zero-vote item and ends on "clear", so this test
    // restores the exact state it found - no dependency on run order.
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');

    const up = page.getByRole('button', { name: 'Vote up for Severance', exact: true });
    const down = page.getByRole('button', { name: 'Vote down for Severance', exact: true });
    const clear = page.getByRole('button', { name: 'Clear my vote for Severance', exact: true });

    await up.click();
    await expect(page).toHaveURL(/group\.php\?id=2/);
    await expectCounts(page, '1/0');
    await expect(up).toHaveClass(/is-active/);
    await expect(up).toHaveAttribute('aria-pressed', 'true');

    // Clicking "up" again must update the one vote row, not add a second.
    await up.click();
    await expectCounts(page, '1/0');

    await down.click();
    await expectCounts(page, '0/1');
    await expect(down).toHaveClass(/is-active/);
    await expect(down).toHaveAttribute('aria-pressed', 'true');
    await expect(up).toHaveAttribute('aria-pressed', 'false');

    await clear.click();
    await expectCounts(page, '0/0');
    await expect(up).not.toHaveClass(/is-active/);
    await expect(down).not.toHaveClass(/is-active/);
    await expect(up).toHaveAttribute('aria-pressed', 'false');
    await expect(down).toHaveAttribute('aria-pressed', 'false');
  });

  test('thumbs up / down from another member is counted beside its own thumb', async ({ page }) => {
    // Group 2, Severance (seeded with no votes): jordan up, sam down,
    // then both clear, so the seed state is restored.
    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=2');
    await page.getByRole('button', { name: 'Vote up for Severance', exact: true }).click();
    await expectCounts(page, '1/0');

    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');
    await page.getByRole('button', { name: 'Vote down for Severance', exact: true }).click();
    await expectCounts(page, '1/1'); // +1 and -1
    await page.getByRole('button', { name: 'Clear my vote for Severance', exact: true }).click();
    await expectCounts(page, '1/0');

    await login(page, 'jordan', 'movienight');
    await page.goto('/group.php?id=2');
    await page.getByRole('button', { name: 'Clear my vote for Severance', exact: true }).click();
    await expectCounts(page, '0/0');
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
    await expectCounts(page, '0/0');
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
    await expectCounts(page, '0/0');
  });

  test('a missing CSRF token is rejected and changes nothing', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');

    const response = await page.request.post('/vote.php', {
      form: { group_title_id: '4', action: 'up' }, // no csrf field at all
    });
    expect(response.url()).toMatch(/groups\.php$/);
    const body = await response.text();
    expect(body).toContain('session expired');

    await page.goto('/group.php?id=2');
    await expectCounts(page, '0/0');
  });

  test('a wrong CSRF token is rejected and changes nothing', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/group.php?id=2');

    const response = await page.request.post('/vote.php', {
      form: { csrf: 'not-the-real-token', group_title_id: '4', action: 'up' },
    });
    expect(response.url()).toMatch(/groups\.php$/);
    const body = await response.text();
    expect(body).toContain('session expired');

    await page.goto('/group.php?id=2');
    await expectCounts(page, '0/0');
  });
});
