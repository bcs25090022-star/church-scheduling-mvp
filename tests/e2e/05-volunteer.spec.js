import { test, expect, ADMIN_STATE, MEMBERS, seedState, openAsAdmin, saved, nextMonth } from './helpers.js';

const month = nextMonth();

// The admin makes and publishes next month's roster.
async function publishRoster(browser) {
  const ctx = await browser.newContext({ storageState: ADMIN_STATE });
  const page = await ctx.newPage();
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#roster');
  await page.click('#generate-btn');
  await saved(page);
  await page.click('#publish-btn');
  await expect(page.getByText('Volunteers can see this roster.')).toBeVisible();
  await saved(page);
  await ctx.close();
}

async function signInAsVolunteer(page, name) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Volunteer/ }).click();
  await page.fill('#vol-name', name);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Hi ' + name.split(' ')[0], { exact: false })).toBeVisible();
}

test('volunteer signs in by name, sees serving days, marks a serving day not available; coordinator is warned', async ({ page, browser }) => {
  await publishRoster(browser);

  await signInAsVolunteer(page, 'Mary Tan');
  await expect(page.getByText('My serving days', { exact: false })).toBeVisible();

  // Go to next month (the published roster): her serving days are listed
  const next = page.locator('[data-v-month="' + month + '"]');
  if (await next.count()) await next.first().click();
  await expect(page.locator('.my-serving li').first()).toBeVisible();
  await expect(page.locator('.my-serving')).toContainText(/Praise team|Scripture reader/);

  // Tap a day she serves to mark it not available
  const servingDay = page.locator('[data-v-cal]', { hasText: 'Serving' }).first();
  await expect(servingDay).toBeVisible();
  const date = await servingDay.getAttribute('data-v-cal');
  await servingDay.click();
  await expect(page.getByText('Saved. You are on the roster that day, so the coordinator will be told.')).toBeVisible();

  // The coordinator sees it on the Availability page and on the roster slot
  const admin = await browser.newContext({ storageState: ADMIN_STATE });
  const ap = await admin.newPage();
  await openAsAdmin(ap, '#roster');
  await ap.click(`[data-cal-date="${date}"]`);
  await expect(ap.getByText('Not available. Find someone else').first()).toBeVisible();
  // (Opened from the tab: loading #availability directly leaves the save bar on "Loading", a known quirk)
  await ap.click('a[data-route=availability]');
  await expect(ap.locator('#app-view')).toContainText('Mary Tan');
  await admin.close();
});

test('volunteer name sign-in refuses an unknown name', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Volunteer/ }).click();
  await page.fill('#vol-name', 'Nobody Here');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#vol-name')).toBeVisible();
  await expect(page.getByText(/not find|no member|check the spelling|not on the list/i)).toBeVisible();
});

test('public roster shows counts and never names', async ({ page, browser }) => {
  await publishRoster(browser);
  await page.goto('/');
  await page.getByRole('button', { name: /^Worship Roster/ }).click();
  await expect(page.getByText('Names are shown only to people who sign in.').first()).toBeVisible();
  const next = page.getByRole('button', { name: 'Next month' });
  // Move to next month (the published one) if the page opened on this month
  const heading = page.getByRole('heading', { name: monthTitle(month) });
  for (let i = 0; i < 2 && !(await heading.count()); i++) await next.click();
  await expect(heading).toBeVisible();
  await expect(page.locator('body')).not.toContainText('The roster for this month is not out yet.');
  const text = await page.locator('body').innerText();
  for (const m of MEMBERS) expect(text).not.toContain(m.name);
  // Also the data behind the page has no names
  const api = await (await page.request.get('/api/public/calendar?month=' + month)).text();
  for (const m of MEMBERS) expect(api).not.toContain(m.name);
});

function monthTitle(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' }) + ' ' + y;
}
