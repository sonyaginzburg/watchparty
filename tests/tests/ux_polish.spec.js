// UX polish: one-time notices (flash), the join-code Copy button, empty
// states, and 6-character join codes with a failed-attempt limit.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { uniqueUsername, login, createGroup, createdJoinCode } = require('../helpers/users');
const { queryTestDb, execTestDb } = require('../helpers/db');

const flash = (page) => page.locator('.flash');

async function registerUser(page) {
  const username = uniqueUsername('ux');
  const password = 'TestPass123';
  await page.goto('/logout.php');
  await page.goto('/register.php');
  await page.fill('#username', username);
  await page.fill('#email', `${username}@example.com`);
  await page.fill('#password', password);
  await page.fill('#confirm', password);
  await page.click('input[type="submit"]');
  return { username, password };
}

// The notice is on this page, and gone after a reload.
async function expectShownOnce(page, text, kind = 'success') {
  await expect(flash(page)).toHaveText(text);
  await expect(flash(page)).toHaveClass(new RegExp(`notice-${kind}`));
  await expect(flash(page)).toHaveAttribute('role', 'status');
  await page.reload();
  await expect(flash(page)).toHaveCount(0);
}

async function addManualTitle(page, groupId, name) {
  await page.goto(`/add_title.php?group=${groupId}`);
  await page.fill('#name', name);
  await page.selectOption('#genre_id', '3');
  await page.click('input[value="Add to the list"]');
  await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
  return Number(page.url().match(/id=(\d+)/)[1]);
}

test.describe('one-time notices (flash)', () => {
  test('create and join a group: shown once, gone after a reload', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const name = `UX Flash Group ${Date.now()}`;
    await page.goto('/groups.php');
    await page.fill('#group_name', name);
    await page.click('input[value="Create group"]');
    await expect(page).toHaveURL(/groups\.php$/);
    const code = await createdJoinCode(page);
    await expectShownOnce(page, `Group "${name}" created. Share join code ${code} with your friends.`);

    await login(page, 'jordan', 'movienight');
    await page.goto('/groups.php');
    await page.fill('#join_code', code);
    await page.click('input[value="Join group"]');
    await expect(page).toHaveURL(/groups\.php$/);
    await expectShownOnce(page, `You joined ${name}.`);
  });

  test('a group name with <script> is shown as text in the created and joined notices', async ({ page }) => {
    let ran = false;
    page.on('dialog', async (d) => { ran = true; await d.dismiss(); });
    const name = `<script>alert(1)</script> UX ${Date.now()}`;
    await login(page, 'sam', 'popcorn42');
    await page.goto('/groups.php');
    await page.fill('#group_name', name);
    await page.click('input[value="Create group"]');
    await expect(flash(page)).toContainText(`Group "${name}" created.`);
    await expect(flash(page).locator('script')).toHaveCount(0);
    expect(await flash(page).innerHTML()).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    const code = await createdJoinCode(page);

    await login(page, 'jordan', 'movienight');
    await page.goto('/groups.php');
    await page.fill('#join_code', code);
    await page.click('input[value="Join group"]');
    await expect(flash(page)).toHaveText(`You joined ${name}.`);
    await expect(flash(page).locator('script')).toHaveCount(0);
    expect(ran).toBe(false);
  });

  test('mark watched, remove and new join code name what changed, once', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `UX Owner Flash ${Date.now()}`);
    const watchName = `UX Watch Me ${Date.now()}`;
    const removeName = `UX Remove Me ${Date.now()}`;
    await addManualTitle(page, groupId, watchName);
    await addManualTitle(page, groupId, removeName);

    await page.goto(`/group.php?id=${groupId}`);
    await page.locator('tr', { hasText: watchName }).locator('button:has-text("Mark watched")').click();
    await expectShownOnce(page, `Marked ${watchName} as watched.`);

    await page.locator('tr', { hasText: removeName }).locator('a:has-text("Remove")').click();
    await page.click('button:has-text("Yes, remove")');
    await expectShownOnce(page, `Removed ${removeName} from the queue.`);

    await page.click('a:has-text("New join code")');
    await page.click('button:has-text("Yes, generate new code")');
    const code = queryTestDb(`SELECT join_code FROM watch_groups WHERE group_id = ${groupId}`)[0].join_code;
    await expectShownOnce(page, `New join code created: ${code}.`);
  });

  test('adding a title: "Added X to <group>." on the confirmation page, once; the page still names the group', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupName = `UX Added Group ${Date.now()}`;
    const groupId = await createGroup(page, groupName);
    const title = `UX Added Title ${Date.now()}`;
    await addManualTitle(page, groupId, title);

    await expect(page.locator('.lede')).toHaveText('Here is what we saved:');
    await expect(page.locator('main')).not.toContainText('Your title was added to');
    await expectShownOnce(page, `Added ${title} to ${groupName}.`);
    const summary = page.locator('.summary');
    await expect(summary.locator('dt').first()).toHaveText('Group');
    await expect(summary.locator('dd').first()).toHaveText(groupName);
    await expect(page.locator('a:has-text("Add another title")')).toHaveAttribute('href', `search.php?group=${groupId}`);
  });

  test('register and log out: shown once on the login page; logging out while logged out shows nothing', async ({ page }) => {
    const { username, password } = await registerUser(page);
    await expect(page).toHaveURL(/login\.php$/);
    await expectShownOnce(page, 'Account created. You can log in now.');

    await login(page, username, password);
    await page.goto('/logout.php');
    await expect(page).toHaveURL(/login\.php$/);
    await expectShownOnce(page, 'You have been logged out.');
    await expect(page.locator('.site-nav')).not.toContainText('Log out');

    await page.goto('/logout.php'); // already logged out
    await expect(flash(page)).toHaveCount(0);
  });

  test('an expired form token: a warning notice on Your groups, once', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/groups.php');
    for (const target of ['/vote.php', '/owner_action.php']) {
      await page.evaluate((action) => {
        const f = document.createElement('form');
        f.method = 'post';
        f.action = action;
        f.innerHTML = '<input name="csrf" value="stale"><input name="action" value="up"><input name="group_title_id" value="1">';
        document.body.appendChild(f);
        f.submit();
      }, target.slice(1));
      await expect(page).toHaveURL(/groups\.php$/);
      await expectShownOnce(page, 'Your session expired. Please try again.', 'warn');
    }
  });

  test('opening a group I am not in: a warning notice, once', async ({ page }) => {
    await login(page, 'maya', 'watchparty123');
    await page.goto('/group.php?id=2');
    await expect(page).toHaveURL(/groups\.php$/);
    await expectShownOnce(page, "You don't have access to that group.", 'warn');
  });

  test('contact form: the notice shows once (test servers never send real email)', async ({ page }) => {
    // contact.php loads config.php. Only check that the file exists; never read it.
    const hasConfig = fs.existsSync(path.join(__dirname, '..', '..', 'config.php'));
    test.skip(!hasConfig, 'Skipped: config.php does not exist on this machine, so contact.php cannot load.');
    // contact.php saves to contact_messages, which schema.sql does not define yet,
    // so the rebuilt test database may not have it.
    const hasTable = queryTestDb(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = 'watchparty_test' AND table_name = 'contact_messages'"
    )[0].n !== '0';
    test.skip(!hasTable, 'Skipped: the contact_messages table is not in schema.sql, so watchparty_test does not have it.');

    await page.goto('/contact.php');
    await page.fill('#name', 'UX Tester');
    await page.fill('#email', 'ux.tester@example.com');
    const subject = `UX flash ${Date.now()}`;
    await page.fill('#subject', subject);
    await page.fill('#message', 'An invented test message.');
    await page.click('input[value="Send message"]');

    await expect(page).toHaveURL(/contact\.php$/);
    // WATCHPARTY_MAIL_OFF=1 on the test server: saved, not emailed -> the "saved" notice.
    await expectShownOnce(page,
      'We saved your message, but the email could not be sent right now. We will still see it, so there is no need to send it again.',
      'warn');
    const saved = queryTestDb(`SELECT email_sent FROM contact_messages WHERE subject = '${subject}'`);
    expect(saved).toEqual([{ email_sent: '0' }]);
  });
});

test.describe('join code Copy button (group.php)', () => {
  const copyButton = (page) => page.getByRole('button', { name: 'Copy join code', exact: true });

  test('owner: clicking Copy puts the code on the clipboard and announces "Copied!"', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:8081' });
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `UX Copy Owner ${Date.now()}`);
    const code = queryTestDb(`SELECT join_code FROM watch_groups WHERE group_id = ${groupId}`)[0].join_code;
    await page.goto(`/group.php?id=${groupId}`);

    const status = page.locator('#copy-status');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(copyButton(page)).toBeVisible();
    await expect(copyButton(page)).toHaveAttribute('type', 'button');
    await copyButton(page).click();

    await expect(status).toHaveText('Copied!');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  });

  test('owner: without the Clipboard API the code is selected instead, with a hint', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `UX Copy Fallback ${Date.now()}`);
    const code = queryTestDb(`SELECT join_code FROM watch_groups WHERE group_id = ${groupId}`)[0].join_code;
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });
    await page.goto(`/group.php?id=${groupId}`);

    await copyButton(page).click();
    await expect(page.locator('#copy-status')).toHaveText('Press Ctrl+C to copy the code.');
    expect(await page.evaluate(() => window.getSelection().toString())).toBe(code);
  });

  test('members see the code but no Copy button', async ({ page }) => {
    await login(page, 'jordan', 'movienight'); // a member, not the owner, of Friday Movie Night
    await page.goto('/group.php?id=1');
    await expect(page.locator('.join-code code')).toHaveText(/^[A-Z0-9]+$/);
    await expect(page.locator('#copy-code')).toHaveCount(0);
    await expect(page.locator('#copy-status')).toHaveCount(0);
  });

  test('without JavaScript the Copy button never appears', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await login(page, 'maya', 'watchparty123'); // owner of Friday Movie Night
    await page.goto('/group.php?id=1');
    await expect(page.locator('.join-code code')).toBeVisible();
    await expect(page.locator('#copy-code')).toBeHidden();
    await context.close();
  });
});

test.describe('empty states', () => {
  test('a member in no groups: Your groups, the add form and the home page point to a next step', async ({ page }) => {
    const { username, password } = await registerUser(page);
    await login(page, username, password);

    await page.goto('/groups.php');
    await expect(page.locator('.empty-state')).toHaveText(
      "You're not in any groups yet. Create one below, or join with a code a friend shared.");

    await page.goto('/add_title.php');
    await expect(page.locator('.empty-state')).toHaveText("You're not in any groups yet, so there is no list to add to.");
    await expect(page.getByRole('link', { name: 'Create or join a group', exact: true })).toHaveAttribute('href', 'groups.php');

    await page.goto('/index.php');
    await expect(page.locator('.home-next')).toHaveText("You're not in a group yet. Create or join one.");
    await expect(page.locator('.home-next a')).toHaveAttribute('href', 'groups.php');
  });

  test('home page: an empty queue points to search for that group', async ({ page }) => {
    const { username, password } = await registerUser(page);
    await login(page, username, password);
    const name = `UX Empty Home ${Date.now()}`;
    const groupId = await createGroup(page, name);

    await page.goto('/index.php');
    await expect(page.locator('.home-next')).toHaveText(`Nothing queued in ${name} yet. Find a title to add.`);
    await expect(page.locator('.home-next a')).toHaveAttribute('href', `search.php?group=${groupId}`);
  });

  test('home page: visitors get "Create an account" and "Log in"; members with top picks get no extra line', async ({ page, context }) => {
    await page.goto('/logout.php');
    await page.goto('/index.php');
    await expect(page.locator('.home-next a.btn')).toHaveText('Create an account');
    await expect(page.locator('.home-next a.btn')).toHaveAttribute('href', 'register.php');
    await expect(page.locator('.home-next a:not(.btn)')).toHaveAttribute('href', 'login.php');

    await login(page, 'maya', 'watchparty123');
    // Other tests make maya join new, empty groups, so pin the home page to
    // Friday Movie Night (group 1, which has queued titles) with the cookie.
    await context.addCookies([{ name: 'last_group', value: '1', domain: '127.0.0.1', path: '/' }]);
    await page.goto('/index.php');
    await expect(page.locator('#top-picks-heading')).toBeVisible();
    await expect(page.locator('.home-next')).toHaveCount(0);
  });

  test('group page: the Watched section explains what will appear there', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `UX Empty Watched ${Date.now()}`);
    await page.goto(`/group.php?id=${groupId}`);
    await expect(page.locator('h2:has-text("Watched") + .empty-state')).toHaveText(
      'Nothing watched yet. When the owner marks a title as watched, it moves here.');
  });

  test('search with no results suggests what to try, plus the manual link', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    await page.goto('/search.php?group=1&q=zzzznoresults');
    await expect(page.locator('.notice-warn p').first()).toHaveText(
      'No results for "zzzznoresults". Check the spelling or try fewer words.');
    await expect(page.locator('.notice-warn a:has-text("Add it manually")')).toBeVisible();
  });
});
test.describe('join codes: 6 characters, friendly errors, guessing limit', () => {
  const ALPHABET_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/; // no 0/O/1/I

  async function tryCode(page, code) {
    await page.goto('/groups.php');
    await page.fill('#join_code', code);
    await page.click('input[value="Join group"]');
  }

  test('new codes (on create and on "New join code") are 6 characters from the allowed alphabet', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    for (let i = 0; i < 3; i++) {
      await page.goto('/groups.php');
      await page.fill('#group_name', `UX Code Shape ${Date.now()} ${i}`);
      await page.click('input[value="Create group"]');
      expect(await createdJoinCode(page)).toMatch(ALPHABET_CODE);
    }
    const groupId = await createGroup(page, `UX Code Regen ${Date.now()}`);
    await page.goto(`/group.php?id=${groupId}&confirm_newcode=1`);
    await page.click('button:has-text("Yes, generate new code")');
    const newCode = (await flash(page).innerText()).match(/created: (\w+)\./)[1];
    expect(newCode).toMatch(ALPHABET_CODE);
    expect(queryTestDb(`SELECT join_code FROM watch_groups WHERE group_id = ${groupId}`)[0].join_code).toBe(newCode);
  });

  test('the demo codes EA7Z8J and KHZ5RA join; lowercase with spaces works; FRIDAY24 is rejected', async ({ page }) => {
    const { username, password } = await registerUser(page);
    await login(page, username, password);

    // The input allows up to 12 characters (so pasted spaces survive); the server
    // trims and then requires exactly 6, so the old 8-character code is rejected.
    await tryCode(page, 'FRIDAY24');
    await expect(page.locator('.error-box')).toContainText('A join code is 6 letters and numbers, like K7QM4X.');

    await tryCode(page, '  ea7z8j ');
    await expect(flash(page)).toHaveText('You joined Friday Movie Night.');
    await tryCode(page, 'KHZ5RA');
    await expect(flash(page)).toHaveText('You joined Apartment 4B.');
  });

  test('wrong length or characters give a friendly error and do not count as attempts', async ({ page }) => {
    const { username, password } = await registerUser(page);
    await login(page, username, password);
    const userId = queryTestDb(`SELECT user_id FROM users WHERE username = '${username}'`)[0].user_id;

    for (const bad of ['ABC12', 'ABCDEFG2', 'AB-C12', 'AB C12', 'ÄBC123']) {
      await page.goto('/groups.php');
      // Remove the input's maxlength so the server-side check is what is tested.
      await page.locator('#join_code').evaluate((el) => el.removeAttribute('maxlength'));
      await page.fill('#join_code', bad);
      await page.click('input[value="Join group"]');
      await expect(page.locator('.error-box')).toContainText('A join code is 6 letters and numbers, like K7QM4X.');
    }
    expect(queryTestDb(`SELECT COUNT(*) AS n FROM join_attempts WHERE user_id = ${userId}`)[0].n).toBe('0');
  });

  test('10 wrong codes, then even the right code is refused, also after logging in again; allowed after 10 minutes', async ({ page }) => {
    const { username, password } = await registerUser(page);
    await login(page, username, password);
    const userId = queryTestDb(`SELECT user_id FROM users WHERE username = '${username}'`)[0].user_id;

    for (let i = 0; i < 10; i++) {
      await tryCode(page, 'NQPZ7W');
      await expect(page.locator('.error-box')).toContainText("That join code didn't work. Check it with the person who shared it.");
    }

    await tryCode(page, 'EA7Z8J'); // a real code, but over the limit
    await expect(page.locator('.error-box')).toContainText('Too many attempts, try again in a few minutes.');
    await expect(page.locator('.error-box')).not.toContainText("didn't work");

    await login(page, username, password); // a new session must not reset it
    await tryCode(page, 'EA7Z8J');
    await expect(page.locator('.error-box')).toContainText('Too many attempts, try again in a few minutes.');
    expect(queryTestDb(`SELECT COUNT(*) AS n FROM group_members WHERE user_id = ${userId}`)[0].n).toBe('0');

    // Pretend 11 minutes passed: the window has moved on, so joining works again.
    execTestDb(`UPDATE join_attempts SET attempted_at = NOW() - INTERVAL 11 MINUTE WHERE user_id = ${userId}`);
    await tryCode(page, 'EA7Z8J');
    await expect(flash(page)).toHaveText('You joined Friday Movie Night.');
    expect(queryTestDb(`SELECT COUNT(*) AS n FROM join_attempts WHERE user_id = ${userId}`)[0].n).toBe('0'); // old rows cleaned up
  });

  test('the limit is per user: one user over the limit does not block another', async ({ page }) => {
    const first = await registerUser(page);
    await login(page, first.username, first.password);
    for (let i = 0; i < 10; i++) { await tryCode(page, 'NQPZ7W'); }
    await tryCode(page, 'KHZ5RA');
    await expect(page.locator('.error-box')).toContainText('Too many attempts');

    const second = await registerUser(page);
    await login(page, second.username, second.password);
    await tryCode(page, 'KHZ5RA');
    await expect(flash(page)).toHaveText('You joined Apartment 4B.');
  });
});