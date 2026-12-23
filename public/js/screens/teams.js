import { onClick } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml } from '../core/format.js';
import { getMemberById } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { MAX_TEAM_NAME } from '../core/teams.js';
import { isSaving, keepInView, savingButton, startSaving } from '../ui/feedback.js';

// Members page: teams who serve on the same Sunday
function byName(a, b) { return a.name.localeCompare(b.name); }

function chosenText(n) { return n + (n === 1 ? ' member chosen' : ' members chosen'); }

function teamFormHtml(box) {
  var err = function (f) { return box.error && box.field === f ? '<span class="field-msg" role="alert">' + escapeHtml(box.error) + '</span>' : ''; };
  return '<div class="role-box" role="group" aria-label="' + (box.id ? 'Edit team' : 'Make a team') + '">' +
    '<div class="field"><label for="team-name-input">Team name</label><input id="team-name-input" class="input" type="text" autocomplete="off" maxlength="' + MAX_TEAM_NAME + '" placeholder="e.g. Worship Team A" value="' + escapeHtml(box.name) + '" />' + err('name') + '</div>' +
    '<div class="field team-people"><span class="team-label" id="team-people-label">Members</span><p class="form-note role-hint">Tap everyone in this team.</p>' +
      '<div class="role-chips" role="group" aria-labelledby="team-people-label">' + state.members.slice().sort(byName).map(function (m) {
        return '<button type="button" class="role-chip" data-team-member="' + escapeHtml(m.id) + '" aria-pressed="' + (box.members.indexOf(m.id) !== -1) + '">' + escapeHtml(m.name) + '</button>';
      }).join('') + '</div>' +
      '<p class="form-note role-count" aria-live="polite">' + chosenText(box.members.length) + '</p>' + err('members') + '</div>' +
    '<div class="coord-actions">' + savingButton('team', 'button', 'id="save-team-btn"', box.id ? 'Save team' : 'Make team') +
      '<button type="button" class="btn btn-secondary" id="close-team-btn">Close</button></div>' +
  '</div>';
}

export function teamsHtml() {
  var box = ui.teamBox;
  var rows = state.teams.slice().sort(byName).map(function (t) {
    if (box && box.id === t.id) return '<li>' + teamFormHtml(box) + '</li>';
    var sure = ui.teamConfirm === t.id;
    var names = t.members.map(getMemberById).filter(Boolean).sort(byName).map(function (m) { return escapeHtml(m.name); }).join(', ');
    return '<li class="own-role"><span class="team-text"><strong>' + escapeHtml(t.name) + '</strong><span>' + names + '</span></span>' +
      '<span class="team-actions"><button type="button" class="btn btn-sm btn-secondary" data-edit-team="' + escapeHtml(t.id) + '" aria-label="Edit ' + escapeHtml(t.name) + '">Edit</button>' +
      '<button type="button" class="btn btn-sm ' + (sure ? 'btn-warn-solid' : 'btn-quiet') + '" data-remove-team="' + escapeHtml(t.id) + '" aria-label="' + (sure ? 'Tap again to remove ' : 'Remove ') + escapeHtml(t.name) + '">' + (sure ? 'Tap again to remove' : 'Remove') + '</button></span></li>';
  }).join('');
  return '<section class="panel" id="teams-panel" aria-labelledby="teams-heading">' +
    '<h2 id="teams-heading" class="panel-title">Teams</h2>' +
    '<p class="panel-sub">The roster keeps a team in the same service when there is room.</p>' +
    (rows ? '<ul class="own-roles">' + rows + '</ul>' : '') +
    (state.members.length < 2 ? '<p class="empty-note">Add at least two members first.</p>'
      : box && !box.id ? teamFormHtml(box)
      : '<button type="button" class="btn btn-secondary" id="add-team-btn">+ Make a team</button>') +
  '</section>';
}

function openBox(team) {
  ui.teamBox = team ? { id: team.id, name: team.name, members: team.members.slice(), error: '', field: '' } : { id: null, name: '', members: [], error: '', field: '' };
  ui.teamConfirm = null;
  render();
  var n = document.getElementById('team-name-input'); if (n) n.focus();
}

function closeBox() {
  var id = ui.teamBox && ui.teamBox.id;
  ui.teamBox = null;
  render();
  var b = (id && document.querySelector('[data-edit-team="' + CSS.escape(id) + '"]')) || document.getElementById('add-team-btn'); if (b) b.focus();
}

function saveTeam() {
  var box = ui.teamBox;
  if (!box) return;
  var name = box.name.trim().replace(/\s+/g, ' ');
  if (!name && isSaving('team')) return; // a double tap: the first one is being saved
  var taken = state.teams.some(function (t) { return t.id !== box.id && t.name.toLowerCase() === name.toLowerCase(); });
  box.error = !name ? 'Enter a team name.' : taken ? 'This team name is already used.' : box.members.length < 2 ? 'Choose at least two members.' : '';
  box.field = !name || taken ? 'name' : 'members';
  if (box.error) {
    render();
    if (box.field === 'name') { var again = document.getElementById('team-name-input'); if (again) again.focus(); }
    else keepInView(document.querySelector('#teams-panel .field-msg'));
    return;
  }
  if (box.id) {
    state.teams = state.teams.map(function (t) { return t.id === box.id ? { id: t.id, name: name, members: box.members.slice() } : t; });
    saveState();
    closeBox();
    return;
  }
  state.teams = state.teams.concat([{ id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name, members: box.members.slice() }]);
  box.name = ''; box.members = [];
  saveState();
  startSaving('team');
  render();
}

export function teamsClicks() {
  onClick('#add-team-btn', function () { openBox(null); });
  onClick('#close-team-btn', closeBox);
  onClick('#save-team-btn', saveTeam);
  onClick('[data-edit-team]', function (btn) {
    var t = state.teams.find(function (x) { return x.id === btn.getAttribute('data-edit-team'); });
    if (t) openBox(t);
  });
  onClick('[data-team-member]', function (btn) {
    var id = btn.getAttribute('data-team-member');
    var i = ui.teamBox.members.indexOf(id);
    if (i === -1) ui.teamBox.members.push(id); else ui.teamBox.members.splice(i, 1);
    if (ui.teamBox.field === 'members') ui.teamBox.error = '';
    render();
  });
  onClick('[data-remove-team]', function (btn) {
    var id = btn.getAttribute('data-remove-team');
    if (ui.teamConfirm !== id) { ui.teamConfirm = id; render(); return; }
    ui.teamConfirm = null;
    state.teams = state.teams.filter(function (t) { return t.id !== id; });
    saveState();
    render();
  });
  document.addEventListener('input', function (e) {
    if (ui.teamBox && e.target.id === 'team-name-input') ui.teamBox.name = e.target.value;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.isComposing && e.target.id === 'team-name-input') { e.preventDefault(); saveTeam(); }
  });
}
