// Shared helpers for the spec files.

// A username that is unique to this run: base-36 timestamp + random digits,
// letters/digits only so it always passes register.php's username regex.
function uniqueUsername(prefix = 'tuser') {
  const stamp = Date.now().toString(36);
  const rand = Math.floor(Math.random() * 1e4).toString(36);
  return (prefix + stamp + rand).slice(0, 30);
}

async function login(page, username, password) {
  // Always start from a clean slate: login.php shows an "already logged
  // in" message (no form) if a session is still active, which several
  // tests hit when switching identity mid-test.
  await page.goto('/logout.php');
  await page.goto('/login.php');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('input[type="submit"]');
}

// Creates a brand-new group (via the UI, as the currently logged-in user)
// and returns its numeric group_id. Used by tests that need an isolated
// group to mutate, instead of touching the seeded groups other specs rely on.
async function createGroup(page, name) {
  await page.goto('/groups.php');
  await page.fill('#group_name', name);
  await page.click('input[value="Create group"]');
  const match = page.url().match(/created=(\d+)/);
  return Number(match[1]);
}

module.exports = { uniqueUsername, login, createGroup };
