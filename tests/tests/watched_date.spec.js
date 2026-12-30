// Marking a title watched asks for the date (group.php, owner_action.php, watch_date.php).
const { test, expect } = require('@playwright/test');
const { execFileSync } = require('child_process');
const path = require('path');
const { login, createGroup, markWatched } = require('../helpers/users');
const { execTestDb, queryTestDb } = require('../helpers/db');

const PHP_EXE = 'C:\\xampp\\php\\php.exe';
const BAD = 'Please choose today or a date in the past.';
// Days from today in New York, worked out without PHP.
const day = (offset) => {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
};
const shown = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
const card = (page, name) => page.locator('.queue-card', { has: page.locator('h3', { hasText: new RegExp(`^${name}$`) }) });
const watched = (page) => page.locator('.watched-list li');

// A new group of sam's with these queued titles. ids: { name: group_title_id }
async function setup(page, names) {
  await login(page, 'sam', 'popcorn42');
  const groupId = await createGroup(page, `Dates ${Date.now()}`);
  execTestDb(names.map((n) => `INSERT INTO titles (media_type, name) VALUES ('movie', '${n}');
    INSERT INTO group_titles (group_id, title_id, added_by) VALUES (${groupId}, LAST_INSERT_ID(), 3);`).join('\n'));
  const ids = Object.fromEntries(queryTestDb(`SELECT t.name, gt.group_title_id FROM group_titles gt JOIN titles t ON t.title_id = gt.title_id
    WHERE gt.group_id = ${groupId}`).map((r) => [r.name, r.group_title_id]));
  await page.goto(`/group.php?id=${groupId}`);
  return { groupId, ids };
}
const saved = (id) => queryTestDb(`SELECT status, watched_at FROM group_titles WHERE group_title_id = ${id}`)[0];

test('Watched opens a step with today filled in; opening and Cancel change nothing; Save saves it', async ({ page }) => {
  const { groupId, ids } = await setup(page, ['Alpha', 'Beta']);
  await card(page, 'Alpha').getByRole('link', { name: 'Mark Alpha as watched' }).click();
  const field = page.getByLabel('When did you watch it?');
  await expect(field).toHaveCount(1); // only on that card
  await expect(card(page, 'Alpha').locator('#watched_on')).toHaveValue(day(0));
  await expect(field).toHaveAttribute('type', 'date');
  await expect(field).toHaveAttribute('max', day(0));
  await expect(field).toHaveAttribute('required', '');
  await expect(card(page, 'Alpha').getByRole('link', { name: /^Remove/ })).toHaveCount(0);

  await card(page, 'Alpha').getByRole('link', { name: 'Cancel marking Alpha as watched' }).click();
  await expect(page).toHaveURL(new RegExp(`id=${groupId}$`));
  expect(saved(ids.Alpha)).toEqual({ status: 'queued', watched_at: 'NULL' });

  await markWatched(card(page, 'Alpha'));
  await expect(page.locator('.flash.notice-success')).toHaveText('Marked Alpha as watched.');
  expect(saved(ids.Alpha)).toEqual({ status: 'watched', watched_at: `${day(0)} 12:00:00` });
  await expect(watched(page)).toContainText(`Watched ${shown(day(0))} · Added by sam`);
});

test('any past date is saved and shown without a time, the latest first', async ({ page }) => {
  const dates = { Leap: '2024-02-29', First: '1970-01-01', Yesterday: day(-1), Summer: '2025-07-04' };
  const { ids } = await setup(page, Object.keys(dates));
  for (const [name, date] of Object.entries(dates)) {
    await markWatched(card(page, name), date);
    await expect(page.locator('.flash.notice-success')).toHaveText(`Marked ${name} as watched.`);
    expect(saved(ids[name]).watched_at).toBe(`${date} 12:00:00`);
  }
  await expect(watched(page).locator('strong')).toHaveText(['Yesterday', 'Summer', 'Leap', 'First']);
  await expect(watched(page).locator('p')).toHaveText([day(-1), '2025-07-04', '2024-02-29', '1970-01-01']
    .map((d) => `Movie · Watched ${shown(d)} · Added by sam`));
});

test('titles watched before this change keep their date and lose the time', async ({ page }) => {
  const { groupId, ids } = await setup(page, ['Old']);
  execTestDb(`UPDATE group_titles SET status = 'watched', watched_at = '2026-01-02 23:45:00' WHERE group_title_id = ${ids.Old};`);
  await page.goto(`/group.php?id=${groupId}`);
  await expect(watched(page)).toContainText('Watched Jan 2, 2026 · ');
  await expect(watched(page)).not.toContainText(/\d:\d\d|AM|PM/);
});

test('the server refuses future, empty, impossible and too old dates; the title stays queued', async ({ page }) => {
  const { groupId, ids } = await setup(page, ['Gamma']);
  const csrf = await page.locator('input[name="csrf"]').first().inputValue();
  const form = { csrf, action: 'watch', group_title_id: ids.Gamma, group_id: String(groupId) };
  const TOO_OLD = 'Please choose a date from January 1, 1970 on.';
  for (const [extra, message] of [
    [{ watched_on: day(1) }, BAD], [{ watched_on: '2999-01-01' }, BAD], [{ watched_on: '' }, BAD], [{}, BAD],
    [{ watched_on: '2026-02-30' }, BAD], [{ watched_on: '2025-02-29' }, BAD], [{ watched_on: 'yesterday' }, BAD],
    [{ watched_on: '2026-1-2' }, BAD], [{ watched_on: '01/02/2026' }, BAD], [{ watched_on: '2026-01-02 10:00:00' }, BAD],
    [{ 'watched_on[]': '2026-01-02' }, BAD], [{ watched_on: "2026-01-02' OR 1=1" }, BAD],
    [{ watched_on: '1969-12-31' }, TOO_OLD], [{ watched_on: '0001-01-01' }, TOO_OLD],
  ]) {
    const response = await page.request.post('/owner_action.php', { form: { ...form, ...extra } });
    const what = JSON.stringify(extra);
    expect(response.status(), what).toBe(200);
    expect(response.url(), what).toMatch(new RegExp(`id=${groupId}&confirm_watch=${ids.Gamma}$`)); // the step is still open
    const html = await response.text();
    expect(html, what).toContain(message);
    expect(html, what).toContain('When did you watch it?');
    expect(html, what).not.toMatch(/Warning|Fatal error|Deprecated/);
    expect(saved(ids.Gamma), what).toEqual({ status: 'queued', watched_at: 'NULL' });
  }
});

test('outsiders get a 403 whatever the date; a confirm_watch id from elsewhere opens nothing', async ({ page }) => {
  const { groupId, ids } = await setup(page, ['Delta']);
  await login(page, 'maya', 'watchparty123');
  await page.goto('/group.php?id=1');
  const csrf = await page.locator('input[name="csrf"]').first().inputValue();
  for (const date of [day(0), day(5), '', 'x']) {
    const response = await page.request.post('/owner_action.php', {
      form: { csrf, action: 'watch', group_title_id: ids.Delta, group_id: String(groupId), watched_on: date }, maxRedirects: 0,
    });
    expect(response.status()).toBe(403);
  }
  expect(saved(ids.Delta).status).toBe('queued');
  for (const id of [ids.Delta, '99999999', 'abc', '']) {
    await page.goto(`/group.php?id=1&confirm_watch=${id}`);
    await expect(page.locator('.queue-list')).toBeVisible();
    await expect(page.locator('#watched_on')).toHaveCount(0);
  }
});

test('"today" is the day in New York, also when PHP is set to another time zone', () => {
  const moments = {
    '2026-12-31T04:59:59Z': '2026-12-30', // 11:59 PM in New York, already the 31st in Berlin
    '2026-12-31T05:00:00Z': '2026-12-31',
    '2026-07-04T03:59:59Z': '2026-07-03', // summer time: midnight is an hour earlier in UTC
    '2026-07-04T04:00:00Z': '2026-07-04',
    '2026-03-08T04:59:59Z': '2026-03-07', // the day the clocks go forward...
    '2026-03-09T04:00:00Z': '2026-03-09',
    '2026-11-01T04:00:00Z': '2026-11-01', // ...and back
    '2026-11-02T04:59:59Z': '2026-11-01',
  };
  for (const zone of ['Europe/Berlin', 'America/New_York', 'Pacific/Auckland']) {
    const code = `require 'watch_date.php'; foreach ([${Object.keys(moments).map((m) => Date.parse(m) / 1000)}] as $t) { echo watchDateToday($t), ' '; }`;
    const out = execFileSync(PHP_EXE, ['-d', `date.timezone=${zone}`, '-r', code], { cwd: path.join(__dirname, '..', '..'), encoding: 'utf8' });
    expect(out.trim().split(' '), zone).toEqual(Object.values(moments));
  }
});
