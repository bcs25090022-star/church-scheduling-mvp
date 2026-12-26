import { onClick } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml } from '../core/format.js';
import { getMemberById, getRoles, getRosterSlotKeys } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { customRolesOf, dayCountOf, MAX_CUSTOM_ROLES, MAX_ROLE_NAME, MAX_ROLE_SLOTS } from '../shared/roster-rules.js';
import { renderRoleIcon } from '../ui/church-year.js';
import { isSaving, keepInView, savingButton, startSaving } from '../ui/feedback.js';

// Roster page: how many people each role needs in a service (team testing, 23 Dec 2026).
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
function peopleNumber(value) {
  var v = String(value).trim();
  var n = /^\d+$/.test(v) ? Number(v) : 0;
  return n >= 1 && n <= MAX_ROLE_SLOTS ? n : 0;
}

export function roleNeedsHtml() {
  var open = ui.roleNeeds;
  var total = getRoles().reduce(function (n, r) { return n + r.slotsPerService; }, 0);
  // Closed until the arrow is tapped, so the calendar stays near the top
  var head = '<h2 id="needs-heading" class="needs-head"><button type="button" id="open-needs-btn" aria-expanded="' + !!open + '">' +
    '<span><span class="panel-title">People needed</span><span class="panel-sub">' + 'Usual number: ' + total + ' people for each Sunday service</span></span>' +
    '<svg class="needs-arrow" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
  '</button></h2>';
  if (!open) return '<section class="panel" aria-labelledby="needs-heading">' + head + '</section>';
  return '<section class="panel" aria-labelledby="needs-heading">' + head +
    '<p class="form-note">To change one day only, tap the role on that day.</p>' +
    '<ul class="needs-rows">' + getRoles().map(function (r) {
      var id = 'need-' + r.id;
      return '<li class="needs-row"><label for="' + id + '">' + renderRoleIcon(r.icon) + '<span>' + escapeHtml(r.name) + '</span></label>' +
        '<div class="stepper">' +
          '<button type="button" class="btn btn-secondary" data-step="-1" data-step-for="' + id + '" aria-label="One less ' + escapeHtml(r.name) + '">−</button>' +
          '<input id="' + id + '" data-need="' + r.id + '" class="input" type="number" inputmode="numeric" min="1" max="' + MAX_ROLE_SLOTS + '" step="1" value="' + escapeHtml(open.values[r.id]) + '" />' +
          '<button type="button" class="btn btn-secondary" data-step="1" data-step-for="' + id + '" aria-label="One more ' + escapeHtml(r.name) + '">+</button>' +
        '</div>' +
        (open.bad === r.id ? '<span class="field-msg" role="alert">Enter a number from 1 to ' + MAX_ROLE_SLOTS + '.</span>' : '') + '</li>';
    }).join('') + '</ul>' + addRoleHtml(open.add) +
    (open.warn ? '<div class="form-msg" role="alert">' + escapeHtml(open.warn) + '</div>' : '') +
    '<div class="coord-actions"><button type="button" class="btn btn-primary" id="save-needs-btn">' + (open.warn ? 'Save anyway' : 'Save') + '</button>' +
    '<button type="button" class="btn btn-secondary" id="close-needs-btn">Cancel</button></div></section>';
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

// Opens the box and brings it into view (from the Sunday card or the popup)
export function openNeeds(scroll, addRoleToo) {
  if (!ui.roleNeeds) {
    var values = {};
    getRoles().forEach(function (r) { values[r.id] = String(r.slotsPerService); });
    ui.roleNeeds = { values: values, bad: null, warn: '', sure: null, add: null };
  }
  if (addRoleToo && !ui.roleNeeds.add) ui.roleNeeds.add = { name: '', error: '' };
  render();
  if (addRoleToo) {
    var n = document.getElementById('needs-role-name');
    if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'center' }); }
    return;
  }
  var b = document.getElementById('open-needs-btn');
  if (b) { b.focus({ preventScroll: true }); if (scroll) b.scrollIntoView({ block: 'start' }); } // not a number box: that would open the phone keyboard
}

function closeNeeds() {
  ui.roleNeeds = null;
  render();
  var b = document.getElementById('open-needs-btn'); if (b) b.focus();
}

function saveNeeds() {
  var open = ui.roleNeeds;
  if (!open) return;
  var counts = {};
  var bad = getRoles().find(function (r) { counts[r.id] = peopleNumber(open.values[r.id]); return !counts[r.id]; });
  open.bad = bad ? bad.id : null;
  if (bad) {
    open.warn = ''; open.sure = null;
    render();
    var inp = document.getElementById('need-' + bad.id); if (inp) inp.focus();
    return;
  }
  // A smaller number warns first if it takes someone off a roster
  // (a day with its own number keeps it)
  var gone = function (k) { var p = k.split('|'); return p[1].indexOf('e:') !== 0 && dayCountOf(state, p[0], p[1], p[2]) === null && counts[p[2]] && Number(p[3]) >= counts[p[2]]; };
  var names = [];
  eachRoster(function (cells, month, published) {
    if (published) return;
    Object.keys(cells).forEach(function (k) {
      var m = cells[k] && gone(k) ? getMemberById(cells[k]) : null;
      if (m && names.indexOf(m.name) === -1) names.push(m.name);
    });
  });
  var key = JSON.stringify(counts);
  if (names.length && open.sure !== key) {
    open.sure = key;
    open.warn = 'This takes ' + names.join(', ') + ' off the roster for some services. Tap Save anyway to confirm.';
    render();
    keepInView(document.getElementById('save-needs-btn'));
    return;
  }
  state.roleCounts = {};
  getRoles().forEach(function (r) { if (r.id.indexOf('c_') !== 0 && counts[r.id] !== 1) state.roleCounts[r.id] = counts[r.id]; });
  state.customRoles = customRolesOf(state).map(function (r) { return Object.assign({}, r, { slotsPerService: counts[r.id] }); });
  // Volunteers keep seeing the published copy until the coordinator publishes again
  eachRoster(function (cells, month, published) {
    if (!published) Object.keys(cells).forEach(function (k) { if (gone(k)) delete cells[k]; });
  });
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
  onClick('#save-needs-btn', saveNeeds);
  onClick('[data-step]', function (btn) {
    var inp = document.getElementById(btn.getAttribute('data-step-for'));
    if (!inp) return;
    inp.value = Math.max(1, Math.min(MAX_ROLE_SLOTS, (parseInt(inp.value, 10) || 0) + Number(btn.getAttribute('data-step'))));
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  document.addEventListener('input', function (e) {
    var id = e.target.getAttribute && e.target.getAttribute('data-need');
    if (id && ui.roleNeeds) ui.roleNeeds.values[id] = e.target.value;
    if (e.target.id === 'needs-role-name' && ui.roleNeeds && ui.roleNeeds.add) ui.roleNeeds.add.name = e.target.value;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.isComposing && e.target.getAttribute && e.target.getAttribute('data-need')) { e.preventDefault(); saveNeeds(); }
    if (e.key === 'Enter' && !e.isComposing && e.target.id === 'needs-role-name') { e.preventDefault(); addRoleHere(); }
  });
}
