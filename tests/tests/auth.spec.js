const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { uniqueUsername, login } = require('../helpers/users');
const { queryTestDb } = require('../helpers/db');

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
    await expect(page).toHaveURL(/groups\.php$/);
    await expect(page.locator('.site-nav')).toContainText(`Log out (${username})`);
  });
});

test.describe('login', () => {
  test('wrong password is rejected', async ({ page }) => {
    await login(page, 'jordan', 'wrong-password');
    await expect(page.locator('.error')).toContainText('do not match');
  });

  test('right password goes to Your groups and the menu shows Log out', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await expect(page).toHaveURL(/groups\.php$/);
    await expect(page.locator('h1')).toHaveText('Your groups');
    await expect(page.locator('.site-nav')).toContainText('Log out (jordan)');
  });

  test('already logged in: login.php links to the groups page, and register.php goes there', async ({ page }) => {
    await login(page, 'jordan', 'movienight');
    await page.goto('/login.php');
    await expect(page.getByRole('link', { name: 'Go to your groups', exact: true })).toHaveAttribute('href', 'groups.php');
    await page.goto('/register.php');
    await expect(page).toHaveURL(/groups\.php$/);
  });

  test('the old members-only page is gone, and nothing links to it', async () => {
    const root = path.resolve(__dirname, '..', '..');
    expect(fs.existsSync(path.join(root, 'content.php'))).toBe(false);
    const pages = fs.readdirSync(root).filter((f) => f.endsWith('.php') && !f.startsWith('config'));
    expect(pages.filter((f) => fs.readFileSync(path.join(root, f), 'utf8').includes('content.php'))).toEqual([]);
  });
});

test.describe('a failed login clears the earlier one', () => {
  test('members pages close and contact.php forgets the earlier member', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/contact.php');
    await expect(page.locator('#name')).toHaveValue('maya'); // logged in: filled in for me
    await expect(page.locator('#email')).toHaveValue('maya@example.com');

    // login.php hides its form while logged in, so post straight to its handler.
    await page.request.post('/login_response.php', { form: { username: 'maya', password: 'wrong-password' } });

    await page.goto('/contact.php');
    await expect(page.locator('#name')).toHaveValue('');
    await expect(page.locator('#email')).toHaveValue('');
    await expect(page.locator('body')).not.toContainText('maya');

    // A message sent now is not saved under maya's account. (Test servers never send email.)
    const subject = `After failed login ${Date.now()}`;
    await page.fill('#name', 'Someone Else');
    await page.fill('#email', 'someone.else@example.com');
    await page.fill('#subject', subject);
    await page.fill('#message', 'An invented test message.');
    await page.click('input[value="Send message"]');
    await expect(page.locator('.flash')).toBeVisible();
    expect(queryTestDb(`SELECT user_id FROM contact_messages WHERE subject = '${subject}'`)).toEqual([{ user_id: 'NULL' }]);

    await page.goto('/groups.php');
    await expect(page).toHaveURL(/login\.php$/);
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
  for (const url of ['/groups.php', '/group.php?id=1', '/search.php', '/add_title.php', '/add_title_confirm.php?id=1', '/titles_all.php']) {
    test(`${url} redirects to login when logged out`, async ({ page }) => {
      // The redirect itself must not carry any of the page.
      const response = await page.request.get(url, { maxRedirects: 0 });
      expect([response.status(), response.headers().location, await response.text()]).toEqual([302, 'login.php', '']);
      await page.goto(url);
      await expect(page).toHaveURL(/login\.php$/);
    });
  }
  for (const url of ['/groups.php', '/add_title.php', '/vote.php', '/owner_action.php', '/leave_group.php']) {
    test(`a form sent to ${url} when logged out goes to login`, async ({ page }) => {
      const response = await page.request.post(url, { form: { action: 'up', group_id: '1', group_title_id: '1' }, maxRedirects: 0 });
      expect([response.status(), response.headers().location, await response.text()]).toEqual([302, 'login.php', '']);
    });
  }
});
