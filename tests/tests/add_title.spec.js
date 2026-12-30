const { test, expect } = require('@playwright/test');
const { login, createGroup } = require('../helpers/users');

test.describe('?group= preselect', () => {
  test('a group I belong to is preselected', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Add Title Preselect ${Date.now()}`);

    await page.goto(`/add_title.php?group=${groupId}`);
    await expect(page.locator('#group_id')).toHaveValue(String(groupId));
  });

  test('a group I do not belong to is ignored', async ({ page }) => {
    // group_id 2 (Apartment 4B, seeded) - maya is never a member of it.
    await login(page, 'maya', 'watchparty123');
    await page.goto('/add_title.php?group=2');
    await expect(page.locator('#group_id')).toHaveValue('');
  });
});

test.describe('confirmation page links', () => {
  test('"Back to the queue" and "Add another title" both work', async ({ page }) => {
    await login(page, 'sam', 'popcorn42');
    const groupId = await createGroup(page, `Add Title Confirm ${Date.now()}`);

    await page.goto(`/add_title.php?group=${groupId}`);
    await page.fill('#name', `Confirm Link Test ${Date.now()}`);
    await page.selectOption('#genre_id', { index: 1 }); // first real genre
    await page.click('input[value="Add to the list"]');
    await expect(page).toHaveURL(/add_title_confirm\.php\?id=\d+/);
    const confirmUrl = page.url();

    const backLink = page.locator('a:has-text("Back to the queue")');
    await expect(backLink).toHaveAttribute('href', `group.php?id=${groupId}`);
    await backLink.click();
    await expect(page).toHaveURL(new RegExp(`group\\.php\\?id=${groupId}`));

    await page.goto(confirmUrl);
    const addAnotherLink = page.locator('a:has-text("Add another title")');
    // "Add another title" goes to search (the main way to add), for the same group.
    await expect(addAnotherLink).toHaveAttribute('href', `search.php?group=${groupId}`);
    await addAnotherLink.click();
    await expect(page).toHaveURL(new RegExp(`search\\.php\\?group=${groupId}$`));
  });
});
