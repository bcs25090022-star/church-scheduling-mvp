// The roster rules shared by the website and the server
import test from 'node:test';
import assert from 'node:assert/strict';
import { datesOf, servicesOf, slotKeysOf, sundaysOf, allDaysOf, ROLES } from '../../public/js/shared/roster-rules.js';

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

test('an event role never has more than 10 slots', () => {
  const state = { events: [{ id: 'big', date: '2026-12-02', name: 'Big day', roles: [{ roleId: 'us', count: 50 }] }] };
  assert.deepEqual(servicesOf('2026-12-02', state)[0].roles, [{ id: 'us', count: 10 }]);
});
