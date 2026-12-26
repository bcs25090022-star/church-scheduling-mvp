import { test, expect, ADMIN_STATE, MEMBERS, seedState, openAsAdmin, saved, nextMonth } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

const month = nextMonth();
const weekday = month + '-15';

test('weekdays have no services; add a service or event with the clock picker and it is saved', async ({ page }) => {
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#roster');

  // Pick a non-Sunday
  let day = weekday;
  const dow = new Date(day + 'T00:00:00Z').getUTCDay();
  if (dow === 0) day = month + '-16';
  await page.click(`[data-cal-date="${day}"]`);
  await expect(page.getByText('No services on this day.')).toBeVisible();

  await page.click('#open-event-btn');
  // Starts with Sunday's numbers, and takes up to 30
  await expect(page.locator('[data-ev-role="us"]')).toHaveValue('1');
  await page.fill('[data-ev-role="us"]', '12');
  await page.fill('#ev-name', 'Christmas Eve service');
  // Time is required: tap the box, pick 7 o'clock, 30 minutes, then PM (which closes the clock)
  await page.click('#ev-time');
  await page.getByRole('button', { name: "7 o'clock" }).click();
  await page.getByRole('button', { name: '30 minutes' }).click();
  await page.locator('[data-clock-ap="pm"]').click();
  await expect(page.locator('#ev-time')).toHaveValue(/7:30\s?pm/i);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await saved(page);

  await expect(page.locator('#app-view')).toContainText('Christmas Eve service');
  await expect(page.locator('#app-view')).toContainText('7:30 pm');
  await expect(page.locator(`[data-slot-key^="${day}|"]`).first()).toBeVisible();

  await expect(page.locator(`[data-slot-key^="${day}|"][data-slot-key*="|us|"]`)).toContainText('12 people needed');

  // Survives a reload
  await page.reload();
  await page.click(`[data-cal-date="${day}"]`);
  await expect(page.locator('#app-view')).toContainText('Christmas Eve service');
});
