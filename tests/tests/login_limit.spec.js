// login_response.php: the limit on failed logins, and input that isn't a normal
// username or password. The test browser's address is always 127.0.0.1; other
// addresses are pretended by adding rows (203.0.113.x is reserved for examples).
const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, loginToken } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const PASSWORD = 'popcorn42';
const NO_MATCH = 'That username and password do not match. Check both and try again.';
const TOO_MANY = 'Too many failed logins. Please wait a few minutes and try again.';

// Every other spec logs in from the same address, so always start and end clean.
const clearAttempts = () => execTestDb('DELETE FROM login_attempts;');
test.beforeEach(clearAttempts);
test.afterEach(clearAttempts);

// An invented member who has sam's password.
function makeUser() {
  const username = uniqueUsername('lim');
  execTestDb(`INSERT INTO users (username, email, password_hash)
              SELECT '${username}', '${username}@example.com', password_hash FROM users WHERE username = 'sam';`);
  return username;
}

function addFailures(username, ip, howMany) {
  const rows = Array.from({ length: howMany }, () => `('${username}', '${ip}')`).join(',');
  execTestDb(`INSERT INTO login_attempts (username, ip_address) VALUES ${rows};`);
}

const attempts = (where = '1') => Number(queryTestDb(`SELECT COUNT(*) AS n FROM login_attempts WHERE ${where}`)[0].n);

async function expectLoggedIn(page, username) {
  await expect(page).toHaveURL(/groups\.php$/);
  await expect(page.locator('.site-nav')).toContainText(`Log out (${username})`);
}

test('10 failures, then the right password is refused, also in a new session; allowed after 10 minutes', async ({ page, browser }) => {
  const username = makeUser();
  for (let i = 0; i < 10; i++) {
    await login(page, username, 'wrong-password');
    await expect(page.locator('.error')).toHaveText(NO_MATCH);
  }

  await login(page, username.toUpperCase(), PASSWORD); // other capitals are the same account
  await expect(page.locator('h1')).toHaveText('Login failed');
  await expect(page.locator('.error')).toHaveText(TOO_MANY);

  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await login(other, username, PASSWORD);
  await expect(other.locator('.error')).toHaveText(TOO_MANY);
  await fresh.close();

  expect(attempts()).toBe(10); // refused tries are not counted, so the wait never grows

  execTestDb("UPDATE login_attempts SET attempted_at = NOW() - INTERVAL 11 MINUTE;");
  await login(page, username, PASSWORD);
  await expectLoggedIn(page, username);
});

test('a made-up username gets exactly the same pages as a real one', async ({ page }) => {
  const csrf = await loginToken(page);
  const pagesFor = async (username) => {
    const seen = [];
    for (let i = 0; i < 11; i++) {
      const response = await page.request.post('/login_response.php', { form: { csrf, username, password: 'wrong-password' } });
      seen.push(`${response.status()} ${await response.text()}`);
    }
    return seen;
  };
  const real = await pagesFor(makeUser());
  const madeUp = await pagesFor(uniqueUsername('nobody'));
  expect(madeUp).toEqual(real);
  expect(real[9]).toContain(NO_MATCH);
  expect(real[10]).toContain(TOO_MANY);
});

test("failures from another address, or for another username, don't lock a member out", async ({ page }) => {
  const username = makeUser();
  addFailures(username, '203.0.113.9', 200);
  addFailures('someone_else', '127.0.0.1', 10);
  await login(page, username, PASSWORD);
  await expectLoggedIn(page, username);
});

test('50 failures from one address, spread over usernames, block that address', async ({ page }) => {
  const username = makeUser();
  for (let i = 0; i < 10; i++) { addFailures(`spray${i}`, '127.0.0.1', 5); }
  await login(page, username, PASSWORD);
  await expect(page.locator('.error')).toHaveText(TOO_MANY);

  execTestDb('DELETE FROM login_attempts LIMIT 1;'); // 49 is still allowed
  await login(page, username, PASSWORD);
  await expectLoggedIn(page, username);
});

test('a successful login clears the count for that username and address only', async ({ page }) => {
  const username = makeUser();
  addFailures(username, '127.0.0.1', 9);
  addFailures(username, '203.0.113.9', 3);
  addFailures('someone_else', '127.0.0.1', 4);
  await login(page, username, PASSWORD);
  await expectLoggedIn(page, username);
  expect(attempts(`username = '${username}' AND ip_address = '127.0.0.1'`)).toBe(0);
  expect(attempts()).toBe(7);
});

test('a form with a bad token is not counted, and is no way around the limit', async ({ page }) => {
  const username = makeUser();
  addFailures(username, '127.0.0.1', 9);
  for (const password of ['wrong-password', PASSWORD]) {
    await page.request.post('/login_response.php', { form: { csrf: 'not-the-real-token', username, password } });
  }
  expect(attempts()).toBe(9); // not added to, and not reset by the right password

  await login(page, username, 'wrong-password'); // the 10th real failure
  await expect(page.locator('.error')).toHaveText(NO_MATCH);
  await login(page, username, PASSWORD);
  await expect(page.locator('.error')).toHaveText(TOO_MANY);
  await page.request.post('/login_response.php', { form: { csrf: 'not-the-real-token', username, password: PASSWORD } });
  expect(attempts()).toBe(10);
  await page.goto('/groups.php');
  await expect(page).toHaveURL(/login\.php$/);
});

test('a failed login deletes rows older than 10 minutes', async ({ page }) => {
  addFailures('long_ago', '203.0.113.9', 3);
  execTestDb("UPDATE login_attempts SET attempted_at = NOW() - INTERVAL 11 MINUTE;");
  await login(page, makeUser(), 'wrong-password');
  expect(attempts("username = 'long_ago'")).toBe(0);
  expect(attempts()).toBe(1);
});

test('overlong or non-text input gives the normal "Login failed" page, with no error shown', async ({ page }) => {
  const username = makeUser();
  const csrf = await loginToken(page);
  const enc = encodeURIComponent;
  const bodies = {
    'array username': `username[]=${username}&password=${PASSWORD}`,
    'array password': `username=${username}&password[]=${PASSWORD}`,
    'nested arrays': `username[a][b]=x&password[a][b]=y`,
    'nothing but the token': '',
    '31-character username': `username=${'a'.repeat(31)}&password=x`,
    'huge username': `username=${'a'.repeat(100000)}&password=x`,
    'huge password': `username=${username}&password=${'p'.repeat(100000)}`,
    'real username plus padding': `username=${enc(username + ' '.repeat(40) + 'x')}&password=${PASSWORD}`,
    'broken UTF-8': `username=%ff%fe%80&password=%ff%fe`,
    'null bytes': `username=${username}%00x&password=${PASSWORD}%00x`,
    'emoji and quotes': `username=${enc("😀' OR 1=1 -- ")}&password=${enc("' OR '1'='1")}`,
  };
  for (const [what, data] of Object.entries(bodies)) {
    clearAttempts();
    const response = await page.request.post('/login_response.php', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: `csrf=${csrf}&${data}`,
    });
    const html = await response.text();
    expect(response.status(), what).toBe(200);
    expect(html, what).toContain('<h1>Login failed</h1>');
    expect(html, what).toContain(NO_MATCH);
    expect(html, what).not.toMatch(/Warning|Deprecated|Notice:|Fatal error|Uncaught|Exception|SQLSTATE/);
    expect(attempts(), what).toBe(1); // still counted, so odd input is no way around the limit
  }
});
