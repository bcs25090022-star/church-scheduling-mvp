// Tick several people for one role, and find "Add a role" from the roster (team check, 26 Dec 2026).
import { test, expect, ADMIN_STATE, seedState, openAsAdmin, saved, nextMonth, sundaysOf, ORIGIN } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

const month = nextMonth();
const sun = sundaysOf(month)[1];
const names = ['Ann', 'Ben', 'Cat', 'Dan', 'Eve'];
const members = names.map((n, i) => ({ id: 'm-' + n, name: n + ' Lee', stage: 'Adults', interests: '', services: [0, 1], roles: i === 4 ? ['lit', 'us'] : ['us'] }));
const slot = (r) => `[data-slot-key="${sun}|0|${r}|0"]`; // one box for each role
const cellsOf = async (page) => (await (await page.request.get('/api/state')).json()).data.rosters[month].cells;
const tick = (page, n) => page.locator(`[data-tick-member="m-${n}"]`);

async function open(page, extra = {}) {
  await seedState(page, { members, month, roleCounts: { us: 3 }, ...extra });
  await openAsAdmin(page, '#roster');
  await page.click(`[data-cal-date="${sun}"]`);
}

test('tick up to the number of places, save once, and people who stay keep their place', async ({ page }) => {
  await open(page);
  await expect(page.locator(`[data-slot-key^="${sun}|0|us|"]`)).toHaveCount(1);
  await expect(page.locator(slot('us'))).toContainText('3 people needed');
  await expect(page.locator(slot('us'))).toContainText('Choose people');
  await page.click(slot('us'));
  await expect(page.getByText('Choose up to 3 people')).toBeVisible();
  await expect(page.getByText('0 of 3 chosen')).toBeVisible();
  for (const n of ['Ann', 'Ben', 'Cat']) await tick(page, n).click();
  await expect(page.getByText('3 of 3 chosen')).toBeVisible();
  // A fourth person is not taken
  await tick(page, 'Dan').click();
  await expect(tick(page, 'Dan')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('All 3 places are taken.')).toBeVisible();
  await page.click('#save-pick-btn');
  await saved(page);
  await expect(page.locator(slot('us'))).toContainText('Change');
  let c = await cellsOf(page);
  expect([0, 1, 2].map((i) => c[`${sun}|0|us|${i}`])).toEqual(['m-Ann', 'm-Ben', 'm-Cat']);

  // Take Ben off, add Dan: Ann and Cat stay where they were. Being in this role is not a clash.
  await page.click(slot('us'));
  await expect(tick(page, 'Ann')).toHaveAttribute('aria-pressed', 'true');
  await expect(tick(page, 'Ann')).not.toContainText('Already serving');
  await tick(page, 'Ben').click();
  await tick(page, 'Dan').click();
  await page.click('#save-pick-btn');
  await saved(page);
  c = await cellsOf(page);
  expect([0, 1, 2].map((i) => c[`${sun}|0|us|${i}`])).toEqual(['m-Ann', 'm-Dan', 'm-Cat']);

  // Cancel changes nothing
  await page.click(slot('us'));
  await tick(page, 'Ann').click();
  await page.click('#cancel-pick-btn');
  await expect(page.locator(slot('us'))).toContainText('Ann Lee');

  // Mark absent takes that person off and keeps the popup open
  await page.click(slot('us'));
  await page.getByRole('button', { name: 'Mark Cat Lee absent this Sunday' }).click();
  await expect(tick(page, 'Cat')).toContainText('Absent');
  await expect(page.getByText('2 of 3 chosen')).toBeVisible();
  await page.click('#save-pick-btn');
  await saved(page);
  c = await cellsOf(page);
  expect([0, 1, 2].map((i) => c[`${sun}|0|us|${i}`])).toEqual(['m-Ann', 'm-Dan', null]);
  await expect(page.locator(slot('us'))).toContainText('1 more needed');
});

test('a role with one place still takes one tap', async ({ page }) => {
  await open(page);
  await page.click(slot('lit'));
  await page.click('[data-pick-member="m-Eve"]');
  await saved(page);
  await expect(page.locator(slot('lit'))).toContainText('Eve Lee');
});

test('add a role in People needed, under the date', async ({ page }) => {
  await open(page);
  await page.click('#open-needs-btn');
  await page.click('#needs-add-role-btn');
  await page.fill('#need-lit', '2'); // typed, not saved yet
  await page.click('#needs-save-role-btn');
  await expect(page.getByText('Enter a role name.')).toBeVisible();
  await page.fill('#needs-role-name', 'usher');
  await page.click('#needs-save-role-btn');
  await expect(page.getByText('This role is already in the list.')).toBeVisible();
  await page.fill('#needs-role-name', 'Sunday School');
  await page.keyboard.press('Enter');
  await expect(page.locator('#needs-save-role-btn')).toHaveText('Added');
  await expect(page.locator('#need-lit')).toHaveValue('2');
  await page.locator('.needs-row', { hasText: 'Sunday School' }).getByRole('button', { name: /One more/ }).click();
  await page.click('#save-needs-btn');
  await saved(page);
  await expect(page.locator('.sunday-card')).toContainText('Sunday School');
  await expect(page.locator('.sunday-card')).toContainText('2 people needed');

});

test('volunteer replies show beside the right person, and a swap clears the old reply', async ({ page, browser }) => {
  const cells = { [`${sun}|0|us|0`]: 'm-Ann', [`${sun}|0|us|1`]: 'm-Ben', [`${sun}|0|us|2`]: 'm-Cat' };
  await open(page, { rosters: { [month]: { month, cells } }, roster: { month, cells } });
  await page.click('#publish-btn');
  await expect(page.getByText('Volunteers can see this roster.')).toBeVisible();
  await saved(page);
  const reply = async (id, kind) => {
    const link = await (await page.request.post('/api/vol/links', { data: { memberId: id }, headers: { origin: ORIGIN } })).json();
    const c = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    expect((await c.request.post(ORIGIN + '/api/v/session', { data: { token: link.token }, headers: { origin: ORIGIN } })).ok()).toBeTruthy();
    const slotKey = Object.keys(cells).find((k) => cells[k] === id);
    expect((await c.request.post(ORIGIN + '/api/v/' + kind, { data: { slotKey }, headers: { origin: ORIGIN } })).ok()).toBeTruthy();
    await c.close();
  };
  await reply('m-Ann', 'confirm');
  await reply('m-Ben', 'cant');
  await page.reload();
  await page.click(`[data-cal-date="${sun}"]`);
  const box = page.locator(slot('us'));
  await expect(box.locator(`[data-who-key="${sun}|0|us|0"]`)).toContainText('Confirmed');
  await expect(box).toContainText("Ben can't make it");
  await expect(box).toContainText('1 more needed');
  await box.click();
  await tick(page, 'Dan').click();
  await page.click('#save-pick-btn');
  await saved(page);
  await expect(box).toContainText('Dan Lee');
  await expect(box).not.toContainText("can't make it");
  await expect(box.locator(`[data-who-key="${sun}|0|us|0"]`)).toContainText('Confirmed');
  await expect.poll(async () => (await (await page.request.get('/api/vol/summary')).json()).slots.filter((x) => x.slotKey.startsWith(sun)).map((x) => x.slotKey)).toEqual([`${sun}|0|us|0`]);
});

const stateOf = async (page) => (await (await page.request.get('/api/state')).json()).data;
const publicUs = async (page, date) => {
  const r = (await (await page.request.get('/api/public/calendar?month=' + month)).json()).days.find((d) => d.date === date).services[0].roles.find((x) => x.name === 'Usher');
  return r ? r.total : 0;
};

const setDay = async (page, n, btn = '#save-day-btn') => {
  await page.click('#open-needs-btn');
  await page.fill('#need-us', String(n));
  await page.click(btn);
};
const usKeys = (c, date, sid) => Object.keys(c).filter((k) => k.startsWith(`${date}|${sid}|us|`)).sort();

test('one day can need a different number: both services change, the other Sundays stay the same', async ({ page }) => {
  await open(page, { roleCounts: {} });
  const other = sundaysOf(month)[2];
  await setDay(page, 3);
  await saved(page);
  expect((await stateOf(page)).dayCounts).toEqual({ [`${sun}|0`]: { us: 3 }, [`${sun}|1`]: { us: 3 } });
  await expect(page.locator(slot('us'))).toContainText('3 people needed');
  await expect(page.locator(`[data-slot-key="${sun}|1|us|0"]`)).toContainText('3 people needed');
  await expect(page.locator('#open-needs-btn')).toContainText('7 people for each service');
  await expect(page.locator('#open-needs-btn')).toContainText('Different from the usual Sunday');
  // Another date: the box closes and shows that day
  await page.click('#open-needs-btn');
  await page.click(`[data-cal-date="${other}"]`);
  await expect(page.locator('#need-us')).toHaveCount(0);
  await expect(page.locator('#open-needs-btn')).toContainText('5 people for each service');

  // Survives a reload, and Confirm fills the extra places
  await page.reload();
  await page.click('#generate-btn');
  await saved(page);
  let c = await cellsOf(page);
  expect([usKeys(c, sun, 0).length, usKeys(c, sun, 1).length, usKeys(c, other, 0).length]).toEqual([3, 3, 1]);

  // "Every Sunday", saved from another date, leaves that day alone
  await page.click(`[data-cal-date="${other}"]`);
  await setDay(page, 2, '#save-needs-btn');
  await saved(page);
  c = await cellsOf(page);
  expect([usKeys(c, sun, 0).length, usKeys(c, other, 0).length]).toEqual([3, 2]);
  // Saved from the day itself, it goes back to being a usual Sunday
  await page.click(`[data-cal-date="${sun}"]`);
  await setDay(page, 4, '#save-needs-btn');
  await saved(page);
  expect((await stateOf(page)).dayCounts).toEqual({});
  await expect(page.locator('#open-needs-btn')).not.toContainText('Different');

  // The PDF still downloads
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#download-pdf-btn')]);
  expect(d.suggestedFilename()).toContain(month);
});

test('a day number is a draft until published, warns before taking someone off, and can be 0', async ({ page }) => {
  const cells = { [`${sun}|0|us|0`]: 'm-Ann', [`${sun}|0|us|1`]: null, [`${sun}|0|us|2`]: null, [`${sun}|1|us|0`]: null, [`${sun}|1|us|1`]: 'm-Ben', [`${sun}|1|us|2`]: 'm-Cat' };
  await open(page, { rosters: { [month]: { month, cells } }, roster: { month, cells } });
  await page.click('#publish-btn');
  await saved(page);
  expect(await publicUs(page, sun)).toBe(3);
  await setDay(page, 1);
  await expect(page.getByText('This takes Cat Lee off the roster')).toBeVisible();
  expect((await cellsOf(page))[`${sun}|1|us|2`]).toBe('m-Cat');
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await saved(page);
  const c = await cellsOf(page);
  expect([...usKeys(c, sun, 0), ...usKeys(c, sun, 1)].map((k) => c[k])).toEqual(['m-Ann', 'm-Ben']); // Ben moved into the place that is left
  expect(await publicUs(page, sun)).toBe(3); // still the published number
  await page.click('#publish-btn');
  await expect(page.getByRole('button', { name: 'Publish changes' })).toHaveCount(0);
  await expect.poll(() => publicUs(page, sun)).toBe(1);
  expect(await publicUs(page, sundaysOf(month)[2])).toBe(3);

  // Not needed at all; tapping it opens the box to change it back
  await setDay(page, 0);
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await saved(page);
  await expect(page.locator('.sunday-card [data-change-need="us"]')).toHaveCount(2);
  await page.locator('.sunday-card [data-change-need="us"]').first().click();
  await expect(page.locator('#need-us')).toBeInViewport();
  await page.fill('#need-us', '3');
  await page.click('#save-day-btn');
  await saved(page);
  await expect(page.locator(slot('us'))).toContainText('3 people needed');
  expect((await stateOf(page)).dayCounts).toEqual({});
});
