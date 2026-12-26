// Tick several people for one role, and find "Add a role" from the roster (team check, 26 Dec 2026).
import { test, expect, ADMIN_STATE, seedState, openAsAdmin, saved, nextMonth, sundaysOf } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

const month = nextMonth();
const sun = sundaysOf(month)[1];
const names = ['Ann', 'Ben', 'Cat', 'Dan', 'Eve'];
const members = names.map((n, i) => ({ id: 'm-' + n, name: n + ' Lee', stage: 'Adults', interests: '', services: [0, 1], roles: i === 4 ? ['lit', 'us'] : ['us'] }));
const slot = (r, i) => `[data-slot-key="${sun}|0|${r}|${i}"]`;
const cellsOf = async (page) => (await (await page.request.get('/api/state')).json()).data.rosters[month].cells;
const tick = (page, n) => page.locator(`[data-tick-member="m-${n}"]`);

async function open(page, extra = {}) {
  await seedState(page, { members, month, roleCounts: { us: 3 }, ...extra });
  await openAsAdmin(page, '#roster');
  await page.click(`[data-cal-date="${sun}"]`);
}

test('tick up to the number of places, save once, and people who stay keep their place', async ({ page }) => {
  await open(page);
  await expect(page.locator(slot('us', 0))).toContainText('Choose person');
  await page.click(slot('us', 1));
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
  await expect(page.locator(slot('us', 2))).toContainText('Change');
  let c = await cellsOf(page);
  expect([0, 1, 2].map((i) => c[`${sun}|0|us|${i}`])).toEqual(['m-Ann', 'm-Ben', 'm-Cat']);

  // Take Ben off, add Dan: Ann and Cat stay where they were. Being in this role is not a clash.
  await page.click(slot('us', 0));
  await expect(tick(page, 'Ann')).toHaveAttribute('aria-pressed', 'true');
  await expect(tick(page, 'Ann')).not.toContainText('Already serving');
  await tick(page, 'Ben').click();
  await tick(page, 'Dan').click();
  await page.click('#save-pick-btn');
  await saved(page);
  c = await cellsOf(page);
  expect([0, 1, 2].map((i) => c[`${sun}|0|us|${i}`])).toEqual(['m-Ann', 'm-Dan', 'm-Cat']);

  // Cancel changes nothing
  await page.click(slot('us', 0));
  await tick(page, 'Ann').click();
  await page.click('#cancel-pick-btn');
  await expect(page.locator(slot('us', 0))).toContainText('Ann Lee');

  // Mark absent takes that person off and keeps the popup open
  await page.click(slot('us', 0));
  await page.getByRole('button', { name: 'Mark Cat Lee absent this Sunday' }).click();
  await expect(tick(page, 'Cat')).toContainText('Absent');
  await expect(page.getByText('2 of 3 chosen')).toBeVisible();
  await page.click('#save-pick-btn');
  await saved(page);
  c = await cellsOf(page);
  expect([0, 1, 2].map((i) => c[`${sun}|0|us|${i}`])).toEqual(['m-Ann', 'm-Dan', null]);
});

test('a role with one place still takes one tap', async ({ page }) => {
  await open(page);
  await page.click(slot('lit', 0));
  await page.click('[data-pick-member="m-Eve"]');
  await saved(page);
  await expect(page.locator(slot('lit', 0))).toContainText('Eve Lee');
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
  await expect(page.locator('.sunday-card')).toContainText('Sunday School 2');
  await expect(page.locator('.sunday-card')).toContainText('Liturgist 2');

  await page.click(slot('us', 0));
  await page.locator('#slot-modal').getByRole('button', { name: 'Change for all Sundays' }).click();
  await expect(page.locator('#slot-modal')).toBeHidden();
  await expect(page.locator('#need-us')).toBeVisible();
});
