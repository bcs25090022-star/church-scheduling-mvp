import { test, expect, ADMIN_STATE, MEMBERS, seedState, openAsAdmin, saved, nextMonth, sundaysOf } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

// Next month always has Sundays still to come, whatever today's date is.
const month = nextMonth();
const firstSunday = sundaysOf(month)[0];

test('generate fills the roster, empty slots say Not assigned, a slot can be changed by hand', async ({ page }) => {
  await seedState(page, { members: MEMBERS.slice(0, 3), month });
  await openAsAdmin(page, '#roster');

  await page.click('#generate-btn');
  await saved(page);
  await page.click(`[data-cal-date="${firstSunday}"]`);

  const slots = page.locator(`[data-slot-key^="${firstSunday}|"]`);
  await expect(slots).toHaveCount(10);
  // 3 members, 10 slots: some are filled and the rest say Not assigned
  await expect(slots.filter({ hasText: 'Not assigned' }).first()).toBeVisible();
  const filled = await slots.filter({ hasNotText: 'Not assigned' }).count();
  expect(filled).toBeGreaterThan(0);

  // Assign Joseph (Liturgist) by hand to the evening Liturgist slot if it is empty, or change it
  const evLit = page.locator(`[data-slot-key="${firstSunday}|1|lit|0"]`);
  await evLit.click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('#modal-close-btn') });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Joseph Wong/ }).click();
  await expect(evLit).toContainText('Joseph Wong');
  await saved(page);
  await page.reload();
  await page.click(`[data-cal-date="${firstSunday}"]`);
  await expect(page.locator(`[data-slot-key="${firstSunday}|1|lit|0"]`)).toContainText('Joseph Wong');
});

test('publish, then a change is a draft until Publish changes', async ({ page }) => {
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#roster');
  await page.click('#generate-btn');
  await saved(page);

  await page.click('#publish-btn');
  await expect(page.getByText('Volunteers can see this roster.')).toBeVisible();
  await saved(page);

  // Change one slot after publishing
  await page.click(`[data-cal-date="${firstSunday}"]`);
  await page.locator(`[data-slot-key="${firstSunday}|0|us|0"]`).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('#modal-close-btn') });
  await dialog.locator('button', { hasText: /Not assigned|Clear|Remove|Nobody/i }).first().click();
  await saved(page);
  await expect(page.getByRole('button', { name: 'Publish changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(page.getByRole('button', { name: 'Publish changes' })).toHaveCount(0);
  await expect(page.getByText('Volunteers can see this roster.')).toBeVisible();
});

test('generate never books someone on a day they are away', async ({ page }) => {
  const joseph = MEMBERS[0];
  await seedState(page, { members: MEMBERS, month, away: [{ id: 'a1', memberId: joseph.id, from: firstSunday, to: firstSunday }] });
  await openAsAdmin(page, '#roster');
  await page.click('#generate-btn');
  await saved(page);
  await page.click(`[data-cal-date="${firstSunday}"]`);
  const day = page.locator(`[data-slot-key^="${firstSunday}|"]`);
  await expect(day.first()).toBeVisible();
  await expect(day.filter({ hasText: joseph.name })).toHaveCount(0);
  // ...but he is booked on another Sunday
  await expect(page.locator('#app-view')).toContainText(joseph.name);
});

test('download the month as a PDF', async ({ page }) => {
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#roster');
  await page.click('#generate-btn');
  await saved(page);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-pdf-btn')]);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  const file = await download.path();
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(file).subarray(0, 5).toString()).toBe('%PDF-');
});

test('the Publish box is always there; Confirm makes the roster with the number just typed', async ({ page }) => {
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#roster');
  const data = async () => (await (await page.request.get('/api/state')).json()).data;
  await expect(page.getByText('Generate roster')).toHaveCount(0);
  await expect(page.getByText('Ready? Share it with volunteers')).toBeVisible();
  // Nothing to publish yet: it says what to do
  await page.click('#publish-btn');
  await expect(page.getByText('Nobody is on this roster yet.')).toBeVisible();
  expect((await data()).published).toEqual({});
  // One tap on Confirm, straight from the number box
  await page.fill('#cap-input', '1');
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await saved(page);
  await expect(page.getByText('Nobody is on this roster yet.')).toHaveCount(0);
  await expect(page.getByText('Ready? Share it with volunteers')).toBeVisible();
  const d = await data();
  expect(d.cap).toBe(1);
  const per = {};
  Object.values(d.rosters[month].cells).filter(Boolean).forEach((id) => { per[id] = (per[id] || 0) + 1; });
  expect(Math.max(...Object.values(per))).toBe(1);
  await page.click('#publish-btn');
  await expect(page.getByText('Volunteers can see this roster.')).toBeVisible();
});
