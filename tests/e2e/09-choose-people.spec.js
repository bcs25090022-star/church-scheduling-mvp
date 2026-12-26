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
  await expect(page.getByText('All places are taken.', { exact: false })).toBeVisible();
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

test('from the Sunday card, add a role in People needed', async ({ page }) => {
  await open(page);
  await page.locator('.sunday-card').getByRole('button', { name: 'Add a new role' }).click();
  await expect(page.locator('#needs-role-name')).toBeInViewport();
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

test('one day can need a different number, and the other Sundays stay the same', async ({ page }) => {
  await open(page, { roleCounts: {} });
  const other = sundaysOf(month)[2];
  await page.click(slot('us')); // one place: the one-tap popup
  await expect(page.getByText('For both services on this day.')).toBeVisible();
  await page.click('#need-more-btn');
  await page.click('#need-more-btn');
  await expect(page.locator('#need-now')).toHaveText('3');
  await expect(page.getByText('Usual number: 1', { exact: true })).toBeVisible();
  await tick(page, 'Ann').click();
  await tick(page, 'Ben').click();
  await page.click('#save-pick-btn');
  await saved(page);
  await expect(page.locator(slot('us'))).toContainText('1 more needed');
  expect((await stateOf(page)).dayCounts).toEqual({ [`${sun}|0`]: { us: 3 }, [`${sun}|1`]: { us: 3 } });
  await expect(page.locator(`[data-slot-key="${sun}|1|us|0"]`)).toContainText('3 people needed'); // evening is the same
  await page.click(`[data-cal-date="${other}"]`);
  await expect(page.locator(`[data-slot-key="${other}|0|us|0"] [data-who-key]`)).toHaveCount(1);

  // Survives a reload, and Confirm fills the extra places
  await page.reload();
  await page.click('#generate-btn');
  if (await page.getByText('Tap again to replace').count()) await page.click('#generate-btn');
  await saved(page);
  const c = await cellsOf(page);
  expect(Object.keys(c).filter((k) => k.startsWith(`${sun}|0|us|`))).toHaveLength(3);
  expect(Object.keys(c).filter((k) => k.startsWith(`${other}|0|us|`))).toHaveLength(1);

  // Changing the usual number leaves that day alone
  await page.click('#open-needs-btn');
  await page.fill('#need-us', '2');
  await page.click('#save-needs-btn');
  await saved(page);
  const c2 = await cellsOf(page);
  expect(Object.keys(c2).filter((k) => k.startsWith(`${sun}|0|us|`))).toHaveLength(3);
  expect(Object.keys(c2).filter((k) => k.startsWith(`${other}|0|us|`))).toHaveLength(2);

  // The PDF still downloads
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#download-pdf-btn')]);
  expect(d.suggestedFilename()).toContain(month);
});

test('a day number is a draft until published, can be 0, and cannot be lower than the people ticked', async ({ page }) => {
  const cells = { [`${sun}|0|us|0`]: 'm-Ann', [`${sun}|0|us|1`]: 'm-Ben', [`${sun}|0|us|2`]: null };
  await open(page, { rosters: { [month]: { month, cells } }, roster: { month, cells } });
  await page.click('#publish-btn');
  await saved(page);
  expect(await publicUs(page, sun)).toBe(3);
  await page.click(slot('us'));
  await page.click('#need-less-btn');
  await page.click('#need-less-btn');
  await expect(page.getByText('Too many people ticked. Untick 1.')).toBeVisible();
  await page.click('#save-pick-btn');
  await expect(page.locator('#save-pick-btn')).toBeVisible(); // not saved
  await tick(page, 'Ann').click();
  await page.click('#save-pick-btn');
  await saved(page);
  const c = await cellsOf(page);
  expect(Object.keys(c).filter((k) => k.startsWith(`${sun}|0|us|`)).map((k) => c[k])).toEqual(['m-Ben']);
  expect(await publicUs(page, sun)).toBe(3); // still the published number
  await page.click('#publish-btn');
  await expect(page.getByRole('button', { name: 'Publish changes' })).toHaveCount(0);
  await expect.poll(() => publicUs(page, sun)).toBe(1);
  expect(await publicUs(page, sundaysOf(month)[2])).toBe(3);

  // Not needed at all, then back to the usual number
  await page.click(slot('us'));
  await page.click('#need-less-btn');
  await tick(page, 'Ben').click();
  await expect(page.getByText('Not needed on this day')).toBeVisible();
  await page.click('#save-pick-btn');
  await saved(page);
  await expect(page.locator(slot('us'))).toContainText('Not needed');
  await expect(page.locator(`[data-slot-key="${sun}|1|us|0"]`)).toContainText('Not needed');
  await page.click(slot('us'));
  for (let i = 0; i < 3; i++) await page.click('#need-more-btn');
  await page.click('#save-pick-btn');
  await saved(page);
  await expect(page.locator(slot('us'))).toContainText('3 people needed');
  expect((await stateOf(page)).dayCounts).toEqual({});
});

test('an added event changes its own number in the popup', async ({ page }) => {
  const day = month + '-0' + [1, 2, 3, 4, 5, 6, 7].find((n) => new Date(`${month}-0${n}T00:00:00Z`).getUTCDay() === 3);
  await open(page, { events: [{ id: 'ev1', date: day, name: 'Prayer night', time: '7:30 pm', roles: [{ roleId: 'us', count: 1 }] }] });
  await page.click(`[data-cal-date="${day}"]`);
  await page.click(`[data-slot-key="${day}|e:ev1|us|0"]`);
  await expect(page.locator('#need-less-btn')).toBeDisabled();
  await page.click('#need-more-btn');
  await tick(page, 'Cat').click();
  await tick(page, 'Dan').click();
  await page.click('#save-pick-btn');
  await saved(page);
  const s = await stateOf(page);
  expect(s.events[0].roles).toEqual([{ roleId: 'us', count: 2 }]);
  expect([s.rosters[month].cells[`${day}|e:ev1|us|0`], s.rosters[month].cells[`${day}|e:ev1|us|1`]].sort()).toEqual(['m-Cat', 'm-Dan']);
});

test('a smaller number asks first if it takes someone off the other service', async ({ page }) => {
  const cells = { [`${sun}|0|us|0`]: 'm-Ann', [`${sun}|0|us|1`]: null, [`${sun}|0|us|2`]: null, [`${sun}|1|us|0`]: null, [`${sun}|1|us|1`]: 'm-Ben', [`${sun}|1|us|2`]: 'm-Cat' };
  await open(page, { rosters: { [month]: { month, cells } }, roster: { month, cells } });
  await page.click(slot('us'));
  await page.click('#need-less-btn');
  await page.click('#need-less-btn');
  await page.click('#save-pick-btn');
  await expect(page.getByText('This also takes Cat Lee off the 5:00 pm service.')).toBeVisible();
  expect((await cellsOf(page))[`${sun}|1|us|2`]).toBe('m-Cat');
  await page.getByRole('button', { name: 'Save anyway' }).click();
  await saved(page);
  const c = await cellsOf(page);
  expect(Object.keys(c).filter((k) => k.startsWith(`${sun}|`) && k.includes('|us|')).sort().map((k) => c[k])).toEqual(['m-Ann', 'm-Ben']);
});
