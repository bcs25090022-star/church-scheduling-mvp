import { test, expect, ADMIN_STATE, seedState, openAsAdmin, saved } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

test('add member needs every field except interests, then edit and delete', async ({ page }) => {
  await seedState(page, {});
  await openAsAdmin(page, '#members');

  // Nothing filled in: the form says what is missing and adds nobody
  await page.getByRole('button', { name: 'Add Member' }).click();
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page.getByText('Choose a church group.')).toBeVisible();
  await expect(page.getByText('Choose at least one serving role.')).toBeVisible();
  await expect(page.getByText('Choose at least one service.')).toBeVisible();
  await expect(page.getByText('Church volunteers (0)', { exact: false })).toBeVisible();

  await page.fill('#member-name-input', 'Joseph Wong');
  await page.selectOption('#member-stage-input', 'Adults');
  await page.getByRole('button', { name: 'Liturgist', exact: true }).click();
  await page.getByRole('button', { name: 'Usher', exact: true }).click();
  await page.getByRole('button', { name: 'Morning, 7:30 am' }).click();
  await page.getByRole('button', { name: 'Add Member' }).click();
  await expect(page.getByText('Joseph Wong · Adults')).toBeVisible();
  await saved(page);

  // The same name twice is refused
  await page.fill('#member-name-input', 'joseph wong');
  await page.selectOption('#member-stage-input', 'Youth');
  await page.getByRole('button', { name: 'Usher', exact: true }).click();
  await page.getByRole('button', { name: 'Morning, 7:30 am' }).click();
  await page.getByRole('button', { name: 'Add Member' }).click();
  await expect(page.getByText('joseph wong is already in the member list.')).toBeVisible();

  // Still there after a reload: it was saved on the server
  await page.reload();
  await expect(page.getByText('Joseph Wong · Adults')).toBeVisible();

  // Delete takes two taps
  await page.getByRole('button', { name: 'Edit' }).first().click();
  await page.getByRole('button', { name: 'Delete this member' }).click();
  await page.getByRole('button', { name: 'Tap again to delete Joseph' }).click();
  await expect(page.getByText('Joseph Wong · Adults')).toHaveCount(0);
  await saved(page);
  await expect(page.getByText('Church volunteers (0)', { exact: false })).toBeVisible();
});
