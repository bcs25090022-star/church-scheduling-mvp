// Ms Tian's feedback (23 Dec 2026): add the church's own roles, and see that a tap worked.
import { test, expect, ADMIN_STATE, MEMBERS, seedState, openAsAdmin, saved, nextMonth, sundaysOf, ORIGIN } from './helpers.js';

test.use({ storageState: ADMIN_STATE });

const month = nextMonth();
const sunday = sundaysOf(month)[0];
const stateOf = async (page) => (await (await page.request.get('/api/state')).json()).data;

async function addRole(page, name) {
  await page.locator('#add-role-btn').click();
  await page.fill('#role-name-input', name);
  await page.locator('#save-role-btn').click();
}

// Roster page: how many people a role needs
async function setNeed(page, id, n) {
  await page.click('a[data-route=roster]');
  await page.locator('#open-needs-btn').click();
  await page.fill('#need-' + id, String(n));
  await page.locator('#save-needs-btn').click();
}

test('add a role, give it to a member, and see it on the roster, public page and volunteer view', async ({ page }) => {
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#members');
  await addRole(page, 'Sunday School');
  await expect(page.locator('#save-role-btn')).toHaveText('Added');
  await expect(page.locator('#save-role-btn')).toHaveText('Add role');
  await page.locator('#close-role-btn').click();

  // Give it to Joseph, then reload: it must survive loading
  await page.locator('[data-edit-roles="m-joseph"]').click();
  await page.locator('[data-member-id="m-joseph"][data-toggle-role^="c_"]').click();
  await saved(page);
  await page.reload();
  await expect(page.locator('.member-card', { hasText: 'Joseph Wong' })).toContainText('Sunday School');
  const roleId = (await stateOf(page)).customRoles[0].id;
  expect((await stateOf(page)).members.find((m) => m.id === 'm-joseph').roles).toContain(roleId);

  // Roster: two places in each service, and Generate only uses people who have the role
  await setNeed(page, roleId, 2);
  await saved(page);
  await page.getByRole('button', { name: 'Generate roster', exact: true }).click();
  await page.locator('[data-cal-date="' + sunday + '"]').click();
  await expect(page.locator('[data-slot-key="' + sunday + '|0|' + roleId + '|0"]')).toContainText('Sunday School');
  await saved(page);
  const cells = (await stateOf(page)).roster.cells;
  const inRole = Object.keys(cells).filter((k) => k.includes('|' + roleId + '|')).map((k) => cells[k]).filter(Boolean);
  expect(inRole.every((id) => id === 'm-joseph')).toBeTruthy();

  // Put Joseph on it, publish, and look from outside
  const st = await page.request.get('/api/state').then((r) => r.json());
  Object.keys(st.data.roster.cells).forEach((k) => { if (st.data.roster.cells[k] === 'm-joseph') st.data.roster.cells[k] = null; });
  const key = sunday + '|0|' + roleId + '|0';
  st.data.roster.cells[key] = 'm-joseph';
  st.data.rosters[month] = st.data.roster;
  st.data.published = { [month]: new Date().toISOString() };
  st.data.publishedCells = { [month]: st.data.roster.cells };
  expect((await page.request.put('/api/state', { data: { data: st.data, version: st.version }, headers: { origin: ORIGIN } })).ok()).toBeTruthy();
  const cal = await (await page.request.get('/api/public/calendar?month=' + month)).json();
  const role = cal.days.find((d) => d.date === sunday).services[0].roles.find((r) => r.name === 'Sunday School');
  expect(role).toEqual({ name: 'Sunday School', total: 2, filled: 1 });

  const link = await (await page.request.post('/api/vol/links', { data: { memberId: 'm-joseph' }, headers: { origin: ORIGIN } })).json();
  const vol = await page.context().browser().newContext();
  const vp = await vol.newPage();
  await vp.goto(link.url || link.link || '/#v=' + link.token);
  await expect(vp.getByText(/Sunday School 1/).first()).toBeVisible();
  await vol.close();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 760 } });
  test('Added is not hidden behind the save bar', async ({ page }) => {
    await seedState(page, { members: MEMBERS });
    await openAsAdmin(page, '#members');
    await addRole(page, 'Sunday School');
    const btn = page.locator('#save-role-btn');
    await expect(btn).toHaveText('Added');
    const [b, bar] = [await btn.boundingBox(), await page.locator('#sync-bar').boundingBox()];
    expect(b.y + b.height).toBeLessThanOrEqual(bar.y);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  });
});

test('empty and repeated role names are refused', async ({ page }) => {
  await seedState(page, { members: MEMBERS });
  await openAsAdmin(page, '#members');
  await addRole(page, '   ');
  await expect(page.getByText('Enter a role name.')).toBeVisible();
  await page.fill('#role-name-input', 'usher');
  await page.keyboard.press('Enter'); // Enter adds the role, not the member
  await expect(page.getByText('This role is already in the list.')).toBeVisible();
  await expect(page.getByText('Enter a name.')).toHaveCount(0);
  expect((await stateOf(page)).customRoles || []).toEqual([]);
});

test('removing a role takes it off members and rosters; built-in roles stay', async ({ page }) => {
  const own = { id: 'c_test1', name: 'Welcome team', slotsPerService: 1 };
  const key = sunday + '|0|c_test1|0';
  await seedState(page, {
    month, customRoles: [own], members: [{ ...MEMBERS[0], roles: ['lit', 'c_test1'] }],
    rosters: { [month]: { month, cells: { [key]: 'm-joseph', [sunday + '|0|lit|0']: null } } },
    published: { [month]: 'x' }, publishedCells: { [month]: { [key]: 'm-joseph' } }
  });
  await openAsAdmin(page, '#members');
  await page.locator('#add-role-btn').click();
  await expect(page.locator('[data-remove-role]')).toHaveCount(1); // only the added one
  await page.locator('[data-remove-role]').click();
  await expect(page.locator('[data-remove-role]')).toHaveText('Tap again to remove');
  await page.locator('[data-remove-role]').click();
  await expect(page.locator('[data-add-role]')).toHaveCount(5);
  await expect(page.locator('#sync-bar')).toContainText('Saving');
  await saved(page);
  const st = await stateOf(page);
  expect(st.customRoles).toEqual([]);
  expect(st.members[0].roles).toEqual(['lit']);
  expect(JSON.stringify([st.rosters, st.publishedCells])).not.toContain('c_test1');
});

test('taps show that they worked: count, spring, and Added after saving', async ({ page }) => {
  await seedState(page, {});
  await openAsAdmin(page, '#members');
  await expect(page.locator('.role-count')).toHaveText('No role chosen yet');
  await page.getByRole('button', { name: 'Liturgist', exact: true }).click();
  await expect(page.locator('[data-add-role="lit"]')).toHaveClass(/tapped-on/);
  await page.getByRole('button', { name: 'Usher', exact: true }).click();
  await expect(page.locator('.role-count')).toHaveText('2 roles chosen');
  await page.fill('#member-name-input', 'Joseph Wong');
  await page.selectOption('#member-stage-input', 'Adults');
  await page.getByRole('button', { name: 'Morning, 7:30 am' }).click();
  const add = page.locator('#add-member-form button[type="submit"]');
  await add.click();
  await expect(add).toHaveClass(/is-saving/);
  await expect(add).toHaveText('Added');
  await expect(add).toHaveText('Add Member');
});

test('a double tap adds one role and shows no error', async ({ page }) => {
  await seedState(page, { members: MEMBERS });
  await openAsAdmin(page, '#members');
  await page.locator('#add-role-btn').click();
  await page.fill('#role-name-input', 'Welcome team');
  await page.locator('#save-role-btn').dblclick();
  await expect(page.locator('#save-role-btn')).toHaveText('Added');
  await expect(page.getByText('Enter a role name.')).toHaveCount(0);
  expect((await stateOf(page)).customRoles).toHaveLength(1);
});

test('Added waits for this change, not an earlier save', async ({ page }) => {
  await seedState(page, { members: MEMBERS });
  await openAsAdmin(page, '#members');
  // Slow saves: the first is still on its way when the role is added; the second fails
  let n = 0;
  await page.route('**/api/state', async (r) => {
    if (r.request().method() !== 'PUT') return r.continue();
    n += 1;
    if (n > 1) return r.abort();
    await new Promise((ok) => setTimeout(ok, 900));
    return r.continue();
  });
  await page.locator('[data-edit-roles="m-mary"]').click();
  await page.locator('[data-member-id="m-mary"][data-toggle-role="us"]').click();
  await page.waitForTimeout(700);
  await page.locator('#add-role-btn').click();
  await page.fill('#role-name-input', 'Flowers');
  await page.waitForTimeout(500);
  await page.locator('#save-role-btn').click();
  await expect(page.locator('#sync-bar')).toContainText('Not saved');
  await expect(page.locator('#save-role-btn')).toHaveText('Add role');
  await expect(page.locator('#save-role-btn')).not.toHaveClass(/is-done|is-saving/);
});

test('a role added after publishing stays a draft; removing it frees a volunteer who took it; an old page cannot wipe roles', async ({ page }) => {
  const role = { id: 'c_new1', name: 'Welcome team', slotsPerService: 1 };
  const members = [{ ...MEMBERS[0], roles: ['lit', 'c_new1'] }];
  const key = sunday + '|0|c_new1|0';
  const base = { members, month, roster: { month, cells: { [sunday + '|0|lit|0']: null, [key]: null } }, rosters: { [month]: { month, cells: { [sunday + '|0|lit|0']: null, [key]: null } } } };
  const cal = async () => JSON.stringify(await (await page.request.get('/api/public/calendar?month=' + month)).json());
  const headers = { origin: ORIGIN };

  await seedState(page, { ...base, customRoles: [role], published: { [month]: 'x' }, publishedCells: { [month]: { [sunday + '|0|lit|0']: null } } });
  expect(await cal()).not.toContain('Welcome team');
  await seedState(page, { ...base, customRoles: [role], published: { [month]: 'x' }, publishedCells: { [month]: base.rosters[month].cells } });
  expect(await cal()).toContain('Welcome team');

  const link = await (await page.request.post('/api/vol/links', { data: { memberId: 'm-joseph' }, headers })).json();
  const token = (link.token || link.url || link.link).match(/[0-9a-f]{64}/)[0];
  const vol = await page.context().browser().newContext({ baseURL: ORIGIN, storageState: undefined });
  expect((await vol.request.post('/api/v/session', { data: { token }, headers })).ok()).toBeTruthy();
  expect((await vol.request.post('/api/v/take', { data: { slotKey: key }, headers })).ok()).toBeTruthy();

  // An old page sends data without customRoles: refused, nothing lost
  const cur = await (await page.request.get('/api/state')).json();
  const { customRoles, ...old } = cur.data;
  expect((await page.request.put('/api/state', { data: { data: old, version: cur.version }, headers })).status()).toBe(426);
  expect((await stateOf(page)).customRoles).toHaveLength(1);

  // Remove the role: Joseph can take the liturgist place that same day
  await openAsAdmin(page, '#members');
  await page.locator('#add-role-btn').click();
  await page.locator('[data-remove-role]').click();
  await page.locator('[data-remove-role]').click();
  await expect(page.locator('[data-add-role]')).toHaveCount(5);
  await expect.poll(async () => (await stateOf(page)).customRoles.length).toBe(0);
  const me = await (await vol.request.get('/api/v/me')).json();
  expect(JSON.stringify(me)).not.toContain('c_new1');
  expect(me.open).toContain(sunday + '|0|lit|0');
  await vol.close();
});

test('people needed: type it, step it, and refuse numbers outside 1 to 30; built-in roles too', async ({ page }) => {
  await seedState(page, { members: MEMBERS, month });
  await openAsAdmin(page, '#roster');
  const arrow = page.getByRole('button', { name: /People needed/ });
  await expect(arrow).toContainText('5 people for each service');
  await expect(page.locator('#need-pt')).toHaveCount(0);
  await arrow.click();
  await expect(page.locator('#need-pt')).toHaveValue('1');
  // Press right on the arrow, at the button's edge, the way a finger does: down, a moment, up
  const press = async () => { const b = await page.locator('.needs-arrow').boundingBox(); await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); };
  await press(); // the arrow closes it again
  await expect(page.locator('#need-pt')).toHaveCount(0);
  await press();
  for (const bad of ['100', '0', '2.5', '']) {
    await page.fill('#need-pt', bad);
    await page.locator('#save-needs-btn').click();
    await expect(page.getByText(bad === '0' ? 'Every Sunday needs at least 1.' : 'Enter a number from 1 to 30.')).toBeVisible();
  }
  await page.fill('#need-pt', '4');
  await page.getByRole('button', { name: 'One more Praise team' }).click();
  await page.locator('#save-needs-btn').click();
  await expect(arrow).toContainText('9 people for each service');
  await saved(page);
  expect((await stateOf(page)).roleCounts).toEqual({ pt: 5 });
  await page.reload();
  await page.click('#generate-btn');
  await page.click('[data-cal-date="' + sunday + '"]');
  await expect(page.locator('[data-slot-key^="' + sunday + '|0|pt|"] [data-who-key]')).toHaveCount(5);
});

test('change the number later: warns before taking someone off, and stays a draft until published', async ({ page }) => {
  for (const id of ['c_ch', 'pt']) {
    const k = (i) => sunday + '|0|' + id + '|' + i;
    const cells = { [k(0)]: 'm-mary', [k(1)]: 'm-joseph' };
    const own = id === 'c_ch';
    const name = own ? 'Choir' : 'Praise team';
    await seedState(page, {
      month, customRoles: own ? [{ id, name, slotsPerService: 2 }] : [], roleCounts: own ? {} : { pt: 2 },
      members: [{ ...MEMBERS[0], roles: ['lit', id] }, { ...MEMBERS[1], roles: [id] }],
      roster: { month, cells: { ...cells } }, rosters: { [month]: { month, cells: { ...cells } } },
      published: { [month]: new Date().toISOString() }, publishedCells: { [month]: { ...cells } }
    });
    const pub = async () => (await (await page.request.get('/api/public/calendar?month=' + month)).json()).days.find((d) => d.date === sunday).services[0].roles.find((r) => r.name === name).total;
    const count = async () => { const s = await stateOf(page); return own ? s.customRoles[0].slotsPerService : s.roleCounts.pt || 1; };
    await page.goto('about:blank');
    await openAsAdmin(page, '#roster');
    await page.locator('#open-needs-btn').click();
    await page.fill('#need-' + id, '1');
    await page.locator('#save-needs-btn').click();
    await expect(page.getByText('This takes Joseph Wong off the roster for some services.')).toBeVisible();
    expect(await count()).toBe(2);
    await page.getByRole('button', { name: 'Save anyway' }).click();
    await expect.poll(count).toBe(1);
    expect((await stateOf(page)).rosters[month].cells[k(1)]).toBeUndefined();
    expect(await pub()).toBe(2); // volunteers still see the published roster
    await setNeed(page, id, 4);
    await expect.poll(count).toBe(4);
    expect(await pub()).toBe(2);
    await page.getByRole('button', { name: 'Publish changes' }).click();
    await expect(page.getByRole('button', { name: 'Publish changes' })).toHaveCount(0);
    await expect.poll(pub).toBe(4);
  }
});
