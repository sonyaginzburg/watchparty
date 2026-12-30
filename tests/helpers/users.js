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

// The hidden CSRF token on the login page, for tests that post to login_response.php
// directly. login.php only shows its form while logged out.
async function loginToken(page) {
  await page.goto('/login.php');
  return page.locator('input[name="csrf"]').inputValue();
}

// Creates a brand-new group (via the UI, as the currently logged-in user)
// and returns its numeric group_id. Used by tests that need an isolated
// group to mutate, instead of touching the seeded groups other specs rely on.
async function createGroup(page, name) {
  await page.goto('/groups.php');
  await page.fill('#group_name', name);
  await page.click('input[value="Create group"]');
  // The redirect carries no id (the notice is a one-time flash), so read it
  // from that group's card on "Your groups". Names are unique
  // per test (they include a timestamp); match the whole heading exactly.
  const exact = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  const card = page.locator('.group-card').filter({ has: page.locator('h2', { hasText: exact }) });
  const href = await card.getAttribute('href');
  return Number(href.match(/id=(\d+)/)[1]);
}

// The join code from the "Group "X" created. Share join code ABC123 ..." flash.
async function createdJoinCode(page) {
  const text = await page.locator('.flash').innerText();
  return text.match(/Share join code ([A-Z0-9]+) with/)[1];
}

// The counts beside the thumbs inside `scope` (a card, a table row...), as "ups/downs".
async function voteCounts(scope) {
  const read = (dir) => scope.locator(`.vote-${dir} .vote-number`).first().textContent();
  return `${await read('up')}/${await read('down')}`;
}

// Marks a title watched from its card on the group page: Watched, then Save. `date` is
// YYYY-MM-DD; without it the date stays as filled in (today).
async function markWatched(card, date) {
  await card.getByRole('link', { name: /^Mark .* as watched$/ }).click();
  if (date) { await card.locator('#watched_on').fill(date); }
  await card.getByRole('button', { name: /^Save the date/ }).click();
}

module.exports = { markWatched, voteCounts, uniqueUsername, login, loginToken, createGroup, createdJoinCode };
