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

test('from the Sunday card or the popup to People needed, then add a role there', async ({ page }) => {
  await open(page);
  await page.locator('.sunday-card').getByRole('button', { name: 'Change for all Sundays' }).click();
  await expect(page.locator('#need-us')).toBeInViewport();
  await page.fill('#need-lit', '2'); // typed, not saved yet
  await page.click('#needs-add-role-btn');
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

  await page.click(slot('us'));
  await page.locator('#slot-modal').getByRole('button', { name: 'Change for all Sundays' }).click();
  await expect(page.locator('#slot-modal')).toBeHidden();
  await expect(page.locator('#need-us')).toBeVisible();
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
