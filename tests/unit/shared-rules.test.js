// The roster rules shared by the website and the server
import test from 'node:test';
import assert from 'node:assert/strict';
import { datesOf, servicesOf, slotKeysOf, sundaysOf, allDaysOf, ROLES, rolesOf } from '../../public/js/shared/roster-rules.js';

test('Sundays and days of a month', () => {
  assert.deepEqual(sundaysOf('2026-12'), ['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27']);
  assert.equal(allDaysOf('2026-02').length, 28);
  assert.equal(allDaysOf('2028-02').length, 29);
});

test('slot keys: two Sunday services with every role, plus event roles', () => {
  const state = { events: [{ id: 'xmas', date: '2026-12-24', name: 'Christmas Eve', time: '8:00 pm', roles: [{ roleId: 'pt', count: 2 }, { roleId: 'gone', count: 1 }] }] };
  assert.deepEqual(datesOf('2026-12', state), ['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-24', '2026-12-27']);
  const keys = slotKeysOf('2026-12', state);
  assert.equal(keys.length, 4 * 2 * ROLES.length + 2);
  assert.ok(keys.includes('2026-12-06|1|av|0'));
  assert.ok(keys.includes('2026-12-24|e:xmas|pt|1'));
  assert.ok(!keys.some((k) => k.includes('|gone|')));
});

test('an event role never has more than 30 slots, the same as Sunday', () => {
  const state = { events: [{ id: 'big', date: '2026-12-02', name: 'Big day', roles: [{ roleId: 'us', count: 50 }] }] };
  assert.deepEqual(servicesOf('2026-12-02', state)[0].roles, [{ id: 'us', count: 30 }]);
});

test('a church can add its own roles: they join every Sunday service and events', () => {
  const state = {
    customRoles: [
      { id: 'c_ss1', name: ' Sunday School ', slotsPerService: 2 },
      { id: 'c_big', name: 'Welcome team', slotsPerService: 99 },
      { id: 'c_ss1', name: 'Same id', slotsPerService: 1 },
      { id: '"><img', name: 'Bad id', slotsPerService: 1 },
      { id: 'c_empty', name: '  ', slotsPerService: 1 }
    ],
    events: [{ id: 'x', date: '2026-12-24', name: 'Eve', roles: [{ roleId: 'c_ss1', count: 3 }] }]
  };
  assert.deepEqual(rolesOf(state).slice(ROLES.length).map((r) => [r.id, r.name, r.slotsPerService]), [['c_ss1', 'Sunday School', 2], ['c_big', 'Welcome team', 30]]);
  const keys = slotKeysOf('2026-12', state);
  assert.ok(keys.includes('2026-12-27|0|c_ss1|1'));
  assert.ok(keys.includes('2026-12-24|e:x|c_ss1|2'));
  assert.equal(rolesOf({}).length, 5);
});

test('built-in roles can need more people; nonsense numbers are kept in range', () => {
  const state = { roleCounts: { pt: 5, us: 999, sr: 'x', av: -2 } };
  assert.deepEqual(rolesOf(state).map((r) => r.slotsPerService), [1, 5, 1, 30, 1]);
  assert.ok(slotKeysOf('2026-12', state).includes('2026-12-27|1|pt|4'));
  assert.equal(ROLES[1].slotsPerService, 1);
});
