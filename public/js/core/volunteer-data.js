import { dayCountsIn, neededOn } from '../shared/roster-rules.js';
import { render } from '../app/render.js';
import { auth } from '../auth/session.js';
import { api } from './api.js';
import { SERVICES } from './config.js';
import { formatShortSun } from './format.js';
import { getMemberById, getRoleById, parseSlotKey, serviceLabelFor } from './rules.js';
import { state, ui } from './state.js';

// =====================================================================
// Sprint 1: volunteers use the app too
//   Volunteers: personal link sign-in, My serving (confirm / can't make it),
//   Away dates, Open slots, Full roster.
//   Coordinators: Get link per member, Volunteer replies tab, Publish roster,
//   live slot status and a feed of the latest volunteer updates.
// Volunteer actions live in their own tables on the server and are laid on top
// of the coordinator's roster, so they never clash with a coordinator's save.
// =====================================================================
export var volData = { links: [], away: [], slots: [], log: [], loaded: false, timer: null };

export var vol = { active: false, me: null, msg: '', err: '', draft: null, busy: false, loading: false };

export function slotWords(key) {
  if (vol.active && vol.me && vol.me.info && vol.me.info[key]) return vol.me.info[key];
  var p = parseSlotKey(key);
  if (typeof p.serviceIndex !== 'number') {
    var rr = getRoleById(p.roleId);
    return { date: formatShortSun(p.date), svc: serviceLabelFor(p.date, p.serviceIndex), role: rr ? rr.name : p.roleId };
  }
  var role = getRoleById(p.roleId);
  var roleName = role ? (neededOn(state, p.date, p.serviceIndex, p.roleId) > 1 ? role.name + ' ' + (p.slotIndex + 1) : role.name) : p.roleId;
  return { date: formatShortSun(p.date), svc: (SERVICES[p.serviceIndex] || '') + ' service', role: roleName };
}

export function firstNameOf(id) {
  var m = getMemberById(id);
  return m ? m.name.split(' ')[0] : 'Someone';
}

// ---------- coordinator: volunteer data from the server ----------
export function volAwayHas(memberId, isoDate) {
  return volData.away.some(function (a) { return a.memberId === memberId && a.dates.indexOf(isoDate) !== -1; });
}

// Lay volunteer changes on top of the roster (same rules as the server)
export function applyVolOverlay() {
  if (!state.roster || !state.roster.cells) return;
  volData.slots.forEach(function (s) {
    if (!(s.slotKey in state.roster.cells)) return;
    if (s.kind === 'cant' && state.roster.cells[s.slotKey] === s.memberId) state.roster.cells[s.slotKey] = null;
    if (s.kind === 'took' && !state.roster.cells[s.slotKey]) state.roster.cells[s.slotKey] = s.memberId;
  });
}

// Has the coordinator changed the roster since it was published? (Volunteer changes don't count.)
export function rosterDraftChanged() {
  var r = state.roster && state.roster.month === state.month ? state.roster : null;
  if (!r) return false;
  state.publishedCells = state.publishedCells || {};
  var snap = state.publishedCells[state.month];
  if (!snap) { state.publishedCells[state.month] = JSON.parse(JSON.stringify(r.cells)); return false; } // published before drafts existed
  if (JSON.stringify(dayCountsIn(state, state.month)) !== JSON.stringify((state.publishedDayCounts || {})[state.month] || {})) return true;
  var eff = Object.assign({}, snap);
  volData.slots.forEach(function (s) {
    if (!(s.slotKey in eff)) return;
    if (s.kind === 'cant' && eff[s.slotKey] === s.memberId) eff[s.slotKey] = null;
    if (s.kind === 'took' && !eff[s.slotKey]) eff[s.slotKey] = s.memberId;
  });
  var keys = Object.keys(Object.assign({}, eff, r.cells));
  return keys.some(function (k) {
    if ((eff[k] || null) !== (r.cells[k] || null)) return true;
    return k.split('|')[1].indexOf('e:') !== 0 && (k in eff) !== (k in r.cells); // a role was added, or needs a different number of people
  });
}

// A coordinator changed who is in these places: the old replies no longer apply
export function clearSlotReplies(keys) {
  keys.forEach(function (key) {
    volData.slots = volData.slots.filter(function (s) { return s.slotKey !== key; });
    api('POST', '/api/vol/clear', { slotKey: key });
  });
}

// Put these people in a role's places, after the number of places may have changed.
// People who stay keep their own place; the others fill the empty ones.
export function putPeople(cells, old, places, people) {
  var all = places.length > old.length ? places : old;
  var before = all.map(function (k) { return cells[k] || null; });
  var left = people.slice();
  all.forEach(function (k) {
    var at = places.indexOf(k) === -1 ? -1 : left.indexOf(cells[k]);
    if (at !== -1) left.splice(at, 1);
    else if (places.indexOf(k) === -1) delete cells[k];
    else cells[k] = null;
  });
  places.forEach(function (k) { if (!cells[k] && left.length) cells[k] = left.shift(); });
  clearSlotReplies(all.filter(function (k, i) { return (cells[k] || null) !== before[i]; }));
}

export function slotStatus(key) {
  var s = volData.slots.find(function (x) { return x.slotKey === key; });
  if (!s || !state.roster) return null;
  var cell = state.roster.cells[key];
  if ((s.kind === 'ok' || s.kind === 'took') && cell === s.memberId) return { kind: 'ok', by: s.memberId };
  if (s.kind === 'cant' && !cell) return { kind: 'cant', by: s.memberId };
  return null;
}

export function refreshVolData(rerender) {
  if (!auth.user || vol.active) return Promise.resolve();
  return api('GET', '/api/vol/summary').then(function (r) {
    if (!r.ok) return;
    volData.links = r.body.links || [];
    volData.away = r.body.away || [];
    volData.slots = r.body.slots || [];
    volData.log = r.body.log || [];
    volData.loaded = true;
    volData.checkedAt = new Date();
    applyVolOverlay();
    if (rerender !== false && !ui.editingSlotKey && !document.activeElement.matches('input, textarea, select')) render();
  }).catch(function () {});
}

export function startVolPolling() {
  clearInterval(volData.timer);
  volData.timer = setInterval(function () { if (!document.hidden) refreshVolData(); }, 30000);
}
