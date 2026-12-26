// Teams: a coordinator asked to group volunteers (feedback form, 23 Dec 2026).
import { test, expect, ADMIN_STATE, seedState, openAsAdmin, saved, nextMonth, sundaysOf, ORIGIN } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

const month = nextMonth();
const R = ['lit', 'pt', 'sr', 'us', 'av'];
const people = (n) => Array.from({ length: n }, (_, i) => ({
  id: 'm-' + i, name: 'Person ' + String.fromCharCode(65 + (i % 26)) + (i > 25 ? '2' : ''), stage: 'Adults', interests: '', services: [0, 1], roles: [R[i % 5], R[(i + 2) % 5]]
}));
const stateOf = async (page) => (await (await page.request.get('/api/state')).json()).data;

test('make, edit and remove a team', async ({ page }) => {
  await seedState(page, { members: people(6), month });
  await openAsAdmin(page, '#members');
  await page.locator('#add-team-btn').click();
  await page.locator('#save-team-btn').click();
  await expect(page.getByText('Enter a team name.')).toBeVisible();
  await page.fill('#team-name-input', 'Worship Team A');
  await page.getByRole('button', { name: 'Person A', exact: true }).click();
  await page.locator('#save-team-btn').click();
  await expect(page.getByText('Choose at least two members.')).toBeVisible();
  await page.getByRole('button', { name: 'Person C', exact: true }).click();
  await expect(page.locator('#teams-panel .role-count')).toHaveText('2 members chosen');
  await page.locator('#save-team-btn').click();
  await expect(page.locator('#save-team-btn')).toHaveText('Added');
  await page.locator('#close-team-btn').click();
  await expect(page.locator('#teams-panel')).toContainText('Person A, Person C');

  await page.reload();
  await page.getByRole('button', { name: 'Edit Worship Team A' }).click();
  await page.getByRole('button', { name: 'Person B', exact: true }).click();
  await page.fill('#team-name-input', 'Team One');
  await page.keyboard.press('Enter');
  await expect(page.locator('#teams-panel')).toContainText('Person A, Person B, Person C');
  await saved(page);
  expect((await stateOf(page)).teams).toEqual([expect.objectContaining({ name: 'Team One', members: ['m-0', 'm-2', 'm-1'] })]);

  await page.getByRole('button', { name: 'Remove Team One' }).click();
  await page.getByRole('button', { name: 'Tap again to remove Team One' }).click();
  await expect.poll(async () => (await stateOf(page)).teams.length).toBe(0);
});

test('Generate puts teams in the same service, without breaking the other rules', async ({ page }) => {
  const members = people(24);
  const sundays = sundaysOf(month);
  const teams = [{ id: 'ta', name: 'Team A', members: ['m-0', 'm-1', 'm-2', 'm-3', 'm-4'] }, { id: 'tb', name: 'Team B', members: ['m-10', 'm-11', 'm-12'] }];
  await seedState(page, { members, month, teams, cap: 3, roleCounts: { us: 2 }, away: [{ id: 'a1', memberId: 'm-1', from: sundays[0], to: sundays[0] }] });
  await openAsAdmin(page, '#roster');
  await page.click('#generate-btn');
  for (const d of sundays) {
    await page.locator('[data-cal-date="' + d + '"]').click();
    if (await page.locator('[data-team-tag]').count()) break;
  }
  await expect(page.locator('[data-team-tag]').first()).toHaveText(/^Team [AB]$/);
  const runs = await page.evaluate(async (month) => {
    const { generateRosterForMonth } = await import('/js/core/generate.js');
    return Array.from({ length: 200 }, () => generateRosterForMonth(month).cells);
  }, month);
  const role = Object.fromEntries(members.map((m) => [m.id, m.roles]));
  let on = 0, whole = 0, one = 0, spread = 0, filled = 0, total = 0;
  for (const cells of runs) {
    const duty = {}, day = {};
    for (const [k, id] of Object.entries(cells)) {
      total += 1;
      if (!id) continue;
      filled += 1;
      const [d, , r] = k.split('|');
      expect(role[id]).toContain(r);
      expect(d === sundays[0] && id === 'm-1').toBe(false);
      day[d] = day[d] || [];
      expect(day[d]).not.toContain(id); // one duty a day
      day[d].push(id);
      duty[id] = (duty[id] || 0) + 1;
    }
    Object.values(duty).forEach((n) => expect(n).toBeLessThanOrEqual(3));
    const counts = members.map((m) => duty[m.id] || 0);
    spread += Math.max(...counts) - Math.min(...counts);
    for (const t of teams) {
      expect(sundays.some((d) => (day[d] || []).filter((id) => t.members.includes(id)).length > 1)).toBe(true);
      for (const d of sundays) {
        const able = t.members.filter((id) => !(d === sundays[0] && id === 'm-1'));
        const here = able.filter((id) => (day[d] || []).includes(id)).length;
        if (here) { on += 1; if (here === able.length) whole += 1;
          const svc = Object.entries(cells).filter(([k, id]) => k.startsWith(d) && able.includes(id)).map(([k]) => k.split('|')[1]);
          if (new Set(svc).size === 1) one += 1; }
      }
    }
  }
  expect(whole / on).toBeGreaterThan(0.8);
  expect(one / on).toBeGreaterThan(0.8);
  expect(filled / total).toBeGreaterThan(0.95);
  expect(spread / runs.length).toBeLessThan(2.5);
});

test('Generate roster warns before it replaces names already on the roster', async ({ page }) => {
  const key = sundaysOf(month)[0] + '|0|lit|0';
  const cells = { [key]: 'm-5' };
  await seedState(page, { members: people(10), month, roster: { month, cells }, rosters: { [month]: { month, cells } } });
  await openAsAdmin(page, '#roster');
  await page.click('#generate-btn');
  await expect(page.getByText('replaces the names already on it')).toBeVisible();
  expect((await stateOf(page)).rosters[month].cells).toEqual(cells); // nothing changed yet
  await page.getByRole('button', { name: 'Tap again to replace' }).click();
  await expect(page.getByText('replaces the names already on it')).toHaveCount(0);
  await expect.poll(async () => Object.values((await stateOf(page)).rosters[month].cells).filter(Boolean).length).toBeGreaterThan(10);
});

test('older "Serve together" links become teams of two, and an old page cannot wipe teams', async ({ page }) => {
  await seedState(page, {}); // no teams saved yet, as in data from before teams
  await seedState(page, { members: people(4), month, teams: undefined, pairs: [{ id: 'p1', a: 'm-0', b: 'm-2', type: 'together' }, { id: 'p2', a: 'm-1', b: 'm-3', type: 'apart' }] });
  await openAsAdmin(page, '#members');
  await expect(page.locator('#teams-panel')).toContainText('Person A and Person C');
  await expect(page.getByText('Keep apart')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Person A and Person C' }).click();
  await page.fill('#team-name-input', 'Duo');
  await page.locator('#save-team-btn').click();
  await expect.poll(async () => ((await stateOf(page)).teams || []).map((t) => t.name)).toEqual(['Duo']);
  const cur = await (await page.request.get('/api/state')).json();
  expect(cur.data.pairs.map((p) => p.type)).toEqual(['apart']);
  const { teams, ...old } = cur.data;
  expect((await page.request.put('/api/state', { data: { data: old, version: cur.version }, headers: { origin: ORIGIN } })).status()).toBe(426);
});
