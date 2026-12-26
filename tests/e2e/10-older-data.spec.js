// Data saved before "numbers for one day" existed must open, save and publish as before (26 Dec 2026).
import { test, expect, ADMIN_STATE, MEMBERS, openAsAdmin, saved, nextMonth, sundaysOf, ORIGIN } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

test('older saved data keeps its members, numbers, roster and published copy', async ({ page }) => {
  const month = nextMonth();
  const sun = sundaysOf(month)[1];
  const cells = { [`${sun}|0|us|0`]: 'm-joseph', [`${sun}|0|us|1`]: 'm-peter', [`${sun}|0|lit|0`]: 'm-grace' };
  const old = {
    members: MEMBERS, away: [], pairs: [], cap: 3, month, roster: { month, cells }, rosters: { [month]: { month, cells } }, serviceDays: 'sun',
    published: { [month]: new Date().toISOString() }, publishedCells: { [month]: cells }, events: [], customRoles: [], roleCounts: { us: 2 }, teams: []
  }; // no dayCounts, no publishedDayCounts
  const put = async () => {
    const { version } = await (await page.request.get('/api/state')).json();
    return page.request.put('/api/state', { data: { data: old, version }, headers: { origin: ORIGIN } });
  };
  expect((await put()).ok()).toBeTruthy(); // a page opened before the update can still save
  await openAsAdmin(page, '#roster');
  await page.click(`[data-cal-date="${sun}"]`);
  const box = page.locator(`[data-slot-key="${sun}|0|us|0"]`);
  await expect(box).toContainText('Joseph Wong');
  await expect(box).toContainText('Peter Lau');
  await expect(page.getByText('Volunteers can see this roster.')).toBeVisible(); // not shown as changed
  await page.click('#open-needs-btn');
  await page.fill('#need-us', '3');
  await page.click('#save-day-btn');
  await saved(page);
  const now = (await (await page.request.get('/api/state')).json()).data;
  expect(now.members.map((m) => m.name)).toEqual(MEMBERS.map((m) => m.name));
  expect(now.rosters[month].cells).toMatchObject(cells);
  expect((await put()).status()).toBe(426); // from now on an old page must reload first, so it cannot wipe the numbers
});
