// Contact moved from the main menu to the footer; the TMDB attribution must
// stay unchanged; the slimmenu mobile menu must still work without it.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { login } = require('../helpers/users');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const ATTRIBUTION =
  'This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

test.describe('Contact link', () => {
  test('is in the footer and not in the menu, logged out and logged in', async ({ page }) => {
    for (const loggedIn of [false, true]) {
      if (loggedIn) {
        await login(page, 'jordan', 'movienight');
      }
      for (const p of ['/index.php', '/login.php', '/groups.php']) {
        await page.goto(p);
        const footerLink = page.locator('footer').getByRole('link', { name: 'Contact', exact: true });
        await expect(footerLink).toBeVisible();
        await expect(footerLink).toHaveAttribute('href', 'contact.php');
        await expect(page.locator('#navigation a[href="contact.php"]')).toHaveCount(0);
        await expect(page.locator('.site-nav')).not.toContainText('Contact');
      }
    }
  });

  test('the footer link opens the contact page', async ({ page }) => {
    // contact.php loads config.php (the real SMTP settings). Only check that the
    // file exists - never read it. Without it the page can't load at all.
    const hasConfig = fs.existsSync(path.join(PROJECT_ROOT, 'config.php'));
    test.skip(!hasConfig, 'Skipped: config.php does not exist on this machine, so contact.php cannot load. '
      + 'Create config.php (it is not in git) to run this test.');

    await page.goto('/index.php');
    await page.locator('footer').getByRole('link', { name: 'Contact', exact: true }).click();
    await expect(page).toHaveURL(/contact\.php$/);
    await expect(page.locator('form')).toHaveCount(1);
    await expect(page.locator('textarea#message')).toBeVisible();
    // Only opened, never submitted: nothing is emailed.
  });
});

test.describe('TMDB attribution', () => {
  test('logo and exact sentence are still in the footer on several pages', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    for (const p of ['/index.php', '/groups.php', '/search.php', '/group.php?id=1']) {
      await page.goto(p);
      await expect(page.locator('footer img.tmdb-logo[src="images/tmdb-logo.svg"]')).toBeVisible();
      await expect(page.locator('footer .tmdb-attribution')).toHaveText(ATTRIBUTION);
    }
  });
});

test.describe('site-wide look', () => {
  test('the footer is centered, copyright and Contact first, then the attribution', async ({ page }) => {
    await page.goto('/login.php');
    await expect(page.locator('.site-footer')).toHaveCSS('text-align', 'center');
    const lines = page.locator('.footer-row p');
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveText(`© ${new Date().getFullYear()} WatchParty · Contact`);
    await expect(lines.nth(1)).toHaveClass('tmdb-attribution');
  });

  test('both fonts really load', async ({ page }) => {
    await page.goto('/login.php');
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')).sort();
    });
    expect(loaded).toEqual(['Bricolage Grotesque', 'Figtree']);
  });
});

test.describe('slimmenu on a phone-width screen', () => {
  test('the menu button still opens and closes the menu, which has no Contact item', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto('/index.php');

    const toggle = page.locator('.site-nav .collapse-button');
    const menu = page.locator('#navigation');
    await expect(toggle).toBeVisible();
    await expect(menu).toBeHidden();

    await toggle.click();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Log in', exact: true })).toBeVisible();
    await expect(menu.locator('a[href="contact.php"]')).toHaveCount(0);

    await menu.getByRole('link', { name: 'Log in', exact: true }).click();
    await expect(page).toHaveURL(/login\.php$/);
  });
});
