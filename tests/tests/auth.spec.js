const { test, expect } = require('@playwright/test');
const { uniqueUsername, login } = require('../helpers/users');

test.describe('register', () => {
  test('shows validation errors for bad input', async ({ page }) => {
    await page.goto('/register.php');
    await page.fill('#username', 'ab');            // too short
    await page.fill('#email', 'not-an-email');
    await page.fill('#password', '123');
    await page.fill('#confirm', '456');
    await page.click('input[type="submit"]');

    const errorBox = page.locator('.error-box');
    await expect(errorBox).toBeVisible();
    await expect(errorBox).toContainText('Username must be 3 to 30 characters');
    await expect(errorBox).toContainText('valid email address');
    await expect(errorBox).toContainText('at least 8 characters');
    await expect(errorBox).toContainText('do not match');
  });

  test('rejects a duplicate username and email, ignoring case', async ({ page }) => {
    const username = uniqueUsername();
    const email = `${username}@example.com`;
    const password = 'TestPass123';

    await page.goto('/register.php');
    await page.fill('#username', username);
    await page.fill('#email', email);
    await page.fill('#password', password);
    await page.fill('#confirm', password);
    await page.click('input[type="submit"]');
    await expect(page).toHaveURL(/login\.php$/);

    // Same person, different case on both fields.
    await page.goto('/register.php');
    await page.fill('#username', username.toUpperCase());
    await page.fill('#email', email.toUpperCase());
    await page.fill('#password', password);
    await page.fill('#confirm', password);
    await page.click('input[type="submit"]');

    const errorBox = page.locator('.error-box');
    await expect(errorBox).toContainText('username is already taken');
    await expect(errorBox).toContainText('email is already registered');
  });

  test('a successful registration can then log in', async ({ page }) => {
    const username = uniqueUsername();
    const password = 'TestPass123';

    await page.goto('/register.php');
    await page.fill('#username', username);
    await page.fill('#email', `${username}@example.com`);
    await page.fill('#password', password);
    await page.fill('#confirm', password);
    await page.click('input[type="submit"]');
    await expect(page).toHaveURL(/login\.php$/);
    await expect(page.locator('.flash.notice-success')).toHaveText('Account created. You can log in now.');

    await login(page, username, password);
    await expect(page.locator('body')).toContainText('You are logged in');
    await expect(page.locator('.site-nav')).toContainText(`Log out (${username})`);
  });
});

test.describe('login', () => {
  test('wrong password is rejected', async ({ page }) => {
    await login(page, 'jordan', 'wrong-password');
    await expect(page.locator('.error')).toContainText('do not match');
  });

  test('right password logs in and the menu shows Log out', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await expect(page.locator('body')).toContainText('Welcome back, jordan');
    await expect(page.locator('.site-nav')).toContainText('Log out (jordan)');
  });
});

test.describe('logout', () => {
  test('ends the session and the menu reverts', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/logout.php');
    await expect(page).toHaveURL(/login\.php$/);
    await expect(page.locator('.flash.notice-success')).toHaveText('You have been logged out.');
    await expect(page.locator('.site-nav')).toContainText('Log in');
    await expect(page.locator('.site-nav')).not.toContainText('Log out');
  });
});

test.describe('members-only redirect', () => {
  for (const url of ['/groups.php', '/add_title.php', '/titles_all.php']) {
    test(`${url} redirects to login when logged out`, async ({ page }) => {
      await page.goto(url);
      await expect(page).toHaveURL(/login\.php$/);
    });
  }
});
