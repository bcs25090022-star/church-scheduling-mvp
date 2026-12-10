// Rule tests for the server's roster rules (src/routes/volunteer.js). No browser, a few seconds.
// Run with: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datesOf, servicesOf, effectiveCells } from '../../src/routes/volunteer.js';

const empty = { events: [] };

test('services are on Sundays only', () => {
  assert.deepEqual(datesOf('2027-01', empty), ['2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31']);
  assert.deepEqual(servicesOf('2027-01-05', empty), []); // a Tuesday
});

test('a Sunday has the 7:30 am and 5:00 pm services, each with the 5 duties', () => {
  const svcs = servicesOf('2027-01-03', empty);
  assert.deepEqual(svcs.map((s) => s.label), ['7:30 am service', '5:00 pm service']);
  for (const s of svcs) {
    assert.deepEqual(s.roles.map((r) => r.id), ['lit', 'pt', 'sr', 'us', 'av']);
    assert.ok(s.roles.every((r) => r.count === 1));
  }
});

test('a special event adds its day and its own duty counts', () => {
  const state = { events: [{ id: 'x1', date: '2027-01-06', name: 'Epiphany', time: '7:30 pm', roles: [{ roleId: 'us', count: 3 }, { roleId: 'lit', count: 0 }, { roleId: 'nope', count: 2 }] }] };
  assert.ok(datesOf('2027-01', state).includes('2027-01-06'));
  const svcs = servicesOf('2027-01-06', state);
  assert.equal(svcs.length, 1);
  assert.equal(svcs[0].sid, 'e:x1');
  assert.equal(svcs[0].label, 'Epiphany (7:30 pm)');
  // Zero-count and unknown duties are dropped
  assert.deepEqual(svcs[0].roles, [{ id: 'us', count: 3 }]);
});

test('an event on a Sunday comes after the two regular services', () => {
  const state = { events: [{ id: 'x2', date: '2027-01-03', name: 'Baptism', roles: [{ roleId: 'av', count: 1 }] }] };
  assert.deepEqual(servicesOf('2027-01-03', state).map((s) => s.sid), ['0', '1', 'e:x2']);
  // The date is not listed twice
  assert.equal(datesOf('2027-01', state).filter((d) => d === '2027-01-03').length, 1);
});

test('volunteer changes on top of the roster: "can\'t make it" frees the slot, "take" fills only an empty slot', () => {
  const cells = { a: 'm1', b: null, c: 'm2' };
  const out = effectiveCells(cells, [
    { kind: 'cant', slot_key: 'a', member_id: 'm1' },
    { kind: 'took', slot_key: 'b', member_id: 'm3' },
    { kind: 'took', slot_key: 'c', member_id: 'm3' }, // already filled: ignored
    { kind: 'cant', slot_key: 'c', member_id: 'm9' }  // not their slot: ignored
  ]);
  assert.deepEqual(out, { a: null, b: 'm3', c: 'm2' });
  assert.deepEqual(cells, { a: 'm1', b: null, c: 'm2' }, 'the original is not changed');
});
