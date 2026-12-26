import { onClick } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml } from '../core/format.js';
import { getMemberById, getRoles, getRosterSlotKeys } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { putPeople } from '../core/volunteer-data.js';
import { customRolesOf, dayCountOf, isSunday, MAX_CUSTOM_ROLES, MAX_ROLE_NAME, MAX_ROLE_SLOTS, neededOn, SERVICES } from '../shared/roster-rules.js';
import { renderRoleIcon } from '../ui/church-year.js';
import { isSaving, keepInView, savingButton, startSaving } from '../ui/feedback.js';

// Roster page: how many people each role needs, for the Sunday that was tapped or for every Sunday
// (team testing, 23 and 26 Dec 2026).
// It is here, not on Members, because the roster needs a number and a member does not.

// ---------- every saved month ----------
// Do something to every saved month of the roster, and to the copies volunteers see
export function eachRoster(fn) {
  var seen = [];
  Object.keys(state.rosters || {}).forEach(function (m) { if (state.rosters[m] && state.rosters[m].cells) { seen.push(state.rosters[m]); fn(state.rosters[m].cells, m, false); } });
  if (state.roster && state.roster.cells && seen.indexOf(state.roster) === -1) fn(state.roster.cells, state.roster.month, false);
  Object.keys(state.publishedCells || {}).forEach(function (m) { if (state.publishedCells[m]) fn(state.publishedCells[m], m, true); });
}

// Rosters already made get empty places for a new or bigger role
export function addEmptyPlaces() {
  eachRoster(function (cells, month, published) {
    if (published || !Object.keys(cells).length) return;
    getRosterSlotKeys(month).forEach(function (k) { if (!(k in cells)) cells[k] = null; });
  });
}

// ---------- the panel ----------
function valuesFor(date) {
  var values = {};
  getRoles().forEach(function (r) { values[r.id] = String(neededOn(state, date, 0, r.id)); });
  return values;
}

// Under the calendar, for the Sunday that was tapped. Added services and events have their own numbers (Edit).
export function roleNeedsHtml(date) {
  if (!isSunday(date)) return '';
  if (ui.roleNeeds && ui.roleNeeds.date !== date) ui.roleNeeds = null; // another day was tapped
  var open = ui.roleNeeds;
  var total = getRoles().reduce(function (n, r) { return n + neededOn(state, date, 0, r.id); }, 0);
  var own = getRoles().some(function (r) { return dayCountOf(state, date, 0, r.id) !== null; });
  // Closed until the arrow is tapped, so the roster stays easy to see
  var head = '<h3 id="needs-heading" class="needs-head"><button type="button" id="open-needs-btn" aria-expanded="' + !!open + '">' +
    '<span><span class="panel-title">People needed</span><span class="panel-sub">' + total + ' people for each service</span>' +
      (own ? '<span class="panel-sub">Different from the usual Sunday</span>' : '') + '</span>' +
    '<svg class="needs-arrow" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
  '</button></h3>';
  if (!open) return '<section class="panel needs-panel" aria-labelledby="needs-heading">' + head + '</section>';
  var btn = function (id, cls, forWhat, label) {
    return '<button type="button" class="btn ' + cls + '" id="' + id + '">' + (open.warn && open.warnFor === forWhat ? 'Save anyway' : label) + '</button>';
  };
  return '<section class="panel needs-panel" aria-labelledby="needs-heading">' + head +
    '<ul class="needs-rows">' + getRoles().map(function (r) {
      var id = 'need-' + r.id;
      return '<li class="needs-row"><label for="' + id + '">' + renderRoleIcon(r.icon) + '<span>' + escapeHtml(r.name) + '</span></label>' +
        '<div class="stepper">' +
          '<button type="button" class="btn btn-secondary" data-step="-1" data-step-for="' + id + '" aria-label="One less ' + escapeHtml(r.name) + '">−</button>' +
          '<input id="' + id + '" data-need="' + r.id + '" class="input" type="number" inputmode="numeric" min="0" max="' + MAX_ROLE_SLOTS + '" step="1" value="' + escapeHtml(open.values[r.id]) + '" />' +
          '<button type="button" class="btn btn-secondary" data-step="1" data-step-for="' + id + '" aria-label="One more ' + escapeHtml(r.name) + '">+</button>' +
        '</div>' +
        (open.bad === r.id ? '<span class="field-msg" role="alert">' + open.badText + '</span>' : '') + '</li>';
    }).join('') + '</ul>' + addRoleHtml(open.add) +
    (open.warn ? '<div class="form-msg" role="alert">' + escapeHtml(open.warn) + '</div>' : '') +
    '<div class="coord-actions">' + btn('save-day-btn', 'btn-primary', 'day', 'Save for this day') + btn('save-needs-btn', 'btn-secondary', 'all', 'Save for every Sunday') +
    '<button type="button" class="btn btn-quiet" id="close-needs-btn">Cancel</button></div>' +
    '<p class="form-note">Both services on a day need the same number. A Sunday with its own number keeps it.</p></section>';
}

// "+ Add a role" under the numbers: the same roles as on Members
function addRoleHtml(add) {
  if (!add) return '<button type="button" class="role-chip role-chip--add" id="needs-add-role-btn">+ Add a role</button>';
  return '<div class="role-box" role="group" aria-label="Add a role">' +
    '<div class="field"><label for="needs-role-name">New role name</label><input id="needs-role-name" class="input" type="text" autocomplete="off" maxlength="' + MAX_ROLE_NAME + '" placeholder="e.g. Sunday School" value="' + escapeHtml(add.name) + '" />' +
      (add.error ? '<span class="field-msg" role="alert">' + escapeHtml(add.error) + '</span>' : '') + '</div>' +
    '<p class="form-note">Then choose who can do it on the <a href="#members">Members</a> page.</p>' +
    '<div class="coord-actions">' + savingButton('role', 'button', 'id="needs-save-role-btn"', 'Add role') +
      '<button type="button" class="btn btn-secondary" id="needs-close-role-btn">Close</button></div>' +
  '</div>';
}

// Used here and on Members. Returns what is wrong, or '' once the role is added.
export function addRole(typed) {
  var name = typed.trim().replace(/\s+/g, ' ');
  var own = customRolesOf(state);
  var error = !name ? 'Enter a role name.'
    : getRoles().some(function (r) { return r.name.toLowerCase() === name.toLowerCase(); }) ? 'This role is already in the list.'
    : own.length >= MAX_CUSTOM_ROLES ? 'You can add up to 15 roles.' : '';
  if (error) return error;
  state.customRoles = own.concat([{ id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.slice(0, MAX_ROLE_NAME), slotsPerService: 1 }]);
  addEmptyPlaces();
  saveState();
  startSaving('role');
  return '';
}

function addRoleHere() {
  var open = ui.roleNeeds;
  if (!open || !open.add) return;
  if (!open.add.name.trim() && isSaving('role')) return; // a double tap: the first one is being saved
  open.add.error = addRole(open.add.name);
  if (!open.add.error) {
    open.add.name = '';
    // Numbers typed but not saved yet stay as they are
    getRoles().forEach(function (r) { if (!(r.id in open.values)) open.values[r.id] = String(r.slotsPerService); });
  }
  render();
  if (open.add.error) { var n = document.getElementById('needs-role-name'); if (n) n.focus(); }
}

function openNeeds(roleId) {
  if (!ui.roleNeeds) ui.roleNeeds = { date: ui.calDate, values: valuesFor(ui.calDate), bad: null, badText: '', warn: '', warnFor: '', sure: null, add: null };
  render();
  var b = document.getElementById('open-needs-btn');
  if (b) b.focus({ preventScroll: true }); // not a number box: that would open the phone keyboard
  var row = roleId && document.getElementById('need-' + roleId);
  if (row) row.scrollIntoView({ block: 'center' });
}

function closeNeeds() {
  ui.roleNeeds = null;
  render();
  var b = document.getElementById('open-needs-btn'); if (b) b.focus();
}

// forWhat: 'day' (this date only) or 'all' (the usual number for every Sunday)
function saveNeeds(forWhat) {
  var open = ui.roleNeeds;
  if (!open) return;
  var least = forWhat === 'day' ? 0 : 1;
  var counts = {};
  var bad = getRoles().find(function (r) {
    var v = String(open.values[r.id]).trim();
    counts[r.id] = /^\d+$/.test(v) ? Number(v) : -1;
    return counts[r.id] < least || counts[r.id] > MAX_ROLE_SLOTS;
  });
  open.bad = bad ? bad.id : null;
  if (bad) {
    open.badText = counts[bad.id] === 0 ? 'Every Sunday needs at least 1. For 0, use Save for this day.' : 'Enter a number from ' + least + ' to ' + MAX_ROLE_SLOTS + '.';
    open.warn = ''; open.sure = null;
    render();
    var inp = document.getElementById('need-' + bad.id); if (inp) inp.focus();
    return;
  }
  // The new number for a role in a regular service, or null when it does not change
  var newNeed = function (date, sid, roleId) {
    if (sid.indexOf('e:') === 0 || !(roleId in counts)) return null;
    if (date === open.date) return counts[roleId];
    return forWhat === 'all' && dayCountOf(state, date, sid, roleId) === null ? counts[roleId] : null;
  };
  // Every role with more places than it will need: who stays, and who comes off
  var smaller = [];
  eachRoster(function (cells, month, published) {
    if (published) return;
    var groups = {};
    Object.keys(cells).forEach(function (k) { var p = k.split('|'); var g = p[0] + '|' + p[1] + '|' + p[2]; groups[g] = Math.max(groups[g] || 0, Number(p[3]) + 1); });
    Object.keys(groups).forEach(function (g) {
      var p = g.split('|');
      var need = newNeed(p[0], p[1], p[2]);
      if (need === null || groups[g] <= need) return;
      var keys = function (n) { var out = []; for (var i = 0; i < n; i++) out.push(g + '|' + i); return out; };
      var people = keys(groups[g]).map(function (k) { return cells[k]; }).filter(function (id) { return id && getMemberById(id); });
      smaller.push({ cells: cells, old: keys(groups[g]), places: keys(need), keep: people.slice(0, need), off: people.slice(need) });
    });
  });
  var names = [];
  smaller.forEach(function (x) { x.off.forEach(function (id) { var n = getMemberById(id).name; if (names.indexOf(n) === -1) names.push(n); }); });
  var key = forWhat + JSON.stringify(counts);
  if (names.length && open.sure !== key) {
    open.sure = key; open.warnFor = forWhat;
    open.warn = 'This takes ' + names.join(', ') + ' off the roster for some services. Tap Save anyway to confirm.';
    render();
    keepInView(document.getElementById(forWhat === 'day' ? 'save-day-btn' : 'save-needs-btn'));
    return;
  }
  if (forWhat === 'all') {
    state.roleCounts = {};
    getRoles().forEach(function (r) { if (r.id.indexOf('c_') !== 0 && counts[r.id] !== 1) state.roleCounts[r.id] = counts[r.id]; });
    state.customRoles = customRolesOf(state).map(function (r) { return Object.assign({}, r, { slotsPerService: counts[r.id] }); });
  }
  // Only a number that differs from the usual one is kept for the day; morning and evening are the same
  var day = {};
  getRoles().forEach(function (r) { if (counts[r.id] !== r.slotsPerService) day[r.id] = counts[r.id]; });
  state.dayCounts = state.dayCounts || {};
  SERVICES.forEach(function (_, sIdx) {
    if (Object.keys(day).length) state.dayCounts[open.date + '|' + sIdx] = Object.assign({}, day); else delete state.dayCounts[open.date + '|' + sIdx];
  });
  // Volunteers keep seeing the published copy until the coordinator publishes again
  smaller.forEach(function (x) { putPeople(x.cells, x.old, x.places, x.keep); });
  addEmptyPlaces();
  saveState();
  closeNeeds();
}

export function roleNeedsClicks() {
  onClick('#open-needs-btn', function () {
    if (ui.roleNeeds) closeNeeds(); else openNeeds();
  });
  onClick('#needs-add-role-btn', function () {
    if (!ui.roleNeeds) return;
    ui.roleNeeds.add = { name: '', error: '' };
    render();
    var n = document.getElementById('needs-role-name'); if (n) n.focus();
    keepInView(document.getElementById('needs-save-role-btn'));
  });
  onClick('#needs-close-role-btn', function () {
    if (!ui.roleNeeds) return;
    ui.roleNeeds.add = null;
    render();
    var b = document.getElementById('needs-add-role-btn'); if (b) b.focus();
  });
  onClick('#needs-save-role-btn', addRoleHere);
  onClick('#close-needs-btn', closeNeeds);
  onClick('#save-day-btn', function () { saveNeeds('day'); });
  onClick('#save-needs-btn', function () { saveNeeds('all'); });
  // A role that is not needed that day: tap it to change the number
  onClick('[data-change-need]', function (btn) { openNeeds(btn.getAttribute('data-change-need')); });
  onClick('[data-step]', function (btn) {
    var inp = document.getElementById(btn.getAttribute('data-step-for'));
    if (!inp) return;
    inp.value = Math.max(0, Math.min(MAX_ROLE_SLOTS, (parseInt(inp.value, 10) || 0) + Number(btn.getAttribute('data-step'))));
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  document.addEventListener('input', function (e) {
    var id = e.target.getAttribute && e.target.getAttribute('data-need');
    if (id && ui.roleNeeds) ui.roleNeeds.values[id] = e.target.value;
    if (e.target.id === 'needs-role-name' && ui.roleNeeds && ui.roleNeeds.add) ui.roleNeeds.add.name = e.target.value;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.isComposing && e.target.getAttribute && e.target.getAttribute('data-need')) { e.preventDefault(); saveNeeds('day'); }
    if (e.key === 'Enter' && !e.isComposing && e.target.id === 'needs-role-name') { e.preventDefault(); addRoleHere(); }
  });
}
