import { onClick } from '../app/clicks.js';
import { render } from '../app/render.js';
import { SERVICES, STAGES } from '../core/config.js';
import { escapeHtml } from '../core/format.js';
import { getMemberById, getRosterSlotKeys, getRoles, serviceLabel } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { customRolesOf, MAX_CUSTOM_ROLES, MAX_ROLE_NAME, MAX_ROLE_SLOTS, ROLES } from '../shared/roster-rules.js';
import { renderRoleIcon } from '../ui/church-year.js';
import { isSaving, keepInView, savingButton, startSaving } from '../ui/feedback.js';

function roleCountText(n) { return n ? n + (n === 1 ? ' role chosen' : ' roles chosen') : 'No role chosen yet'; }

// The church's roles: the 5 built-in ones, and any it adds, with how many people each service needs
function peopleText(n) { return n + (n === 1 ? ' person per service' : ' people per service'); }

// A number you can type, or change with − and +
function stepperHtml(id, value) {
  return '<div class="stepper">' +
    '<button type="button" class="btn btn-secondary" data-step="-1" data-step-for="' + id + '" aria-label="One less">−</button>' +
    '<input id="' + id + '" class="input" type="number" inputmode="numeric" min="1" max="' + MAX_ROLE_SLOTS + '" step="1" value="' + escapeHtml(value) + '" />' +
    '<button type="button" class="btn btn-secondary" data-step="1" data-step-for="' + id + '" aria-label="One more">+</button>' +
  '</div>';
}

function peopleNumber(value) {
  var v = String(value).trim();
  var n = /^\d+$/.test(v) ? Number(v) : 0;
  return n >= 1 && n <= MAX_ROLE_SLOTS ? n : 0;
}

var PEOPLE_ERROR = 'Enter a number from 1 to ' + MAX_ROLE_SLOTS + '.';

function ownRoleHtml(r) {
  var sure = ui.roleConfirm === r.id;
  var edit = ui.roleEdit && ui.roleEdit.id === r.id ? ui.roleEdit : null;
  return '<li class="own-role">' +
    '<span class="own-role-name">' + renderRoleIcon(r.icon) + '<span><strong>' + escapeHtml(r.name) + '</strong><br><small>' + peopleText(r.slotsPerService) + '</small></span></span>' +
    (edit
      ? '<div class="role-edit"><label for="role-edit-input">People per service</label>' + stepperHtml('role-edit-input', edit.slots) +
          (edit.error ? '<span class="field-msg" role="alert">' + escapeHtml(edit.error) + '</span>' : '') +
          '<div class="coord-actions"><button type="button" class="btn btn-primary btn-sm" id="save-people-btn">' + (edit.sure ? 'Save anyway' : 'Save') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="cancel-people-btn">Cancel</button></div></div>'
      : '<span class="own-role-actions"><button type="button" class="btn btn-sm btn-secondary" data-people-role="' + r.id + '" aria-label="Change how many people for ' + escapeHtml(r.name) + '">Change number</button>' +
          '<button type="button" class="btn btn-sm ' + (sure ? 'btn-warn-solid' : 'btn-quiet') + '" data-remove-role="' + r.id + '" aria-label="' + (sure ? 'Tap again to remove ' : 'Remove ') + escapeHtml(r.name) + '">' + (sure ? 'Tap again to remove' : 'Remove') + '</button></span>' +
        (sure ? '<span class="panel-sub">This takes the role off all members and rosters.</span>' : '')) +
  '</li>';
}

function rolesPanelHtml() {
  var box = ui.roleBox;
  var err = function (f) { return box.error && box.errorField === f ? '<span class="field-msg" role="alert">' + escapeHtml(box.error) + '</span>' : ''; };
  var own = customRolesOf(state);
  return '<section class="panel" id="roles-panel" aria-labelledby="roles-heading">' +
    '<h2 id="roles-heading" class="panel-title">Serving roles in your church</h2>' +
    '<p class="panel-sub">Set up the roles first, then give them to members below.</p>' +
    '<div class="role-tags">' + ROLES.map(function (r) { return '<span class="role-tag">' + renderRoleIcon(r.icon) + '<span>' + escapeHtml(r.name) + '</span></span>'; }).join('') + '</div>' +
    (own.length ? '<h3 class="feed-title">Roles you added</h3><ul class="own-roles">' + own.map(ownRoleHtml).join('') + '</ul>' : '') +
    (box
      ? '<div class="role-box" role="group" aria-label="Add a role">' +
          '<div class="role-box-row">' +
            '<div class="field"><label for="role-name-input">Role name</label><input id="role-name-input" class="input" type="text" autocomplete="off" maxlength="' + MAX_ROLE_NAME + '" placeholder="e.g. Sunday School" value="' + escapeHtml(box.name) + '" />' + err('name') + '</div>' +
            '<div class="field"><label for="role-slots-input">People per service</label>' + stepperHtml('role-slots-input', box.slots) + err('slots') + '</div>' +
          '</div>' +
          '<p class="form-note">The role joins every Sunday service. Assign people on the Roster page.</p>' +
          '<div class="coord-actions">' + savingButton('role', 'button', 'id="save-role-btn"', 'Add role') +
            '<button type="button" class="btn btn-secondary" id="close-role-btn">Close</button></div>' +
        '</div>'
      : '<button type="button" class="btn btn-secondary" id="add-role-btn">+ Add a role</button>') +
  '</section>';
}

export function renderMembersScreen() {
  var roleChipsForm = getRoles().map(function (role) {
    var active = ui.memberFormRoles.indexOf(role.id) !== -1;
    return (
      '<button type="button" class="role-chip" data-add-role="' + role.id + '" aria-pressed="' + active + '">' +
        renderRoleIcon(role.icon) +
        '<span>' + escapeHtml(role.name) + '</span>' +
      '</button>'
    );
  }).join('');

  var stageOptions = function (selected) {
    return '<option value=""' + (selected ? '' : ' selected') + ' disabled>Choose a group</option>' + STAGES.map(function (st) {
      return '<option value="' + escapeHtml(st) + '"' + (selected === st ? ' selected' : '') + '>' + escapeHtml(st) + '</option>';
    }).join('');
  };
  var addErr = ui.memberFormErrors || {};
  var fieldErr = function (msg) { return msg ? '<span class="field-msg" role="alert">' + escapeHtml(msg) + '</span>' : ''; };
  var editErr = function (m, f) { return ui.memberEditError && ui.memberEditError.id === m.id && ui.memberEditError.field === f ? fieldErr(ui.memberEditError.msg) : ''; };
  var serviceChips = function (services, attr, memberId) {
    return SERVICES.map(function (label, sIdx) {
      var on = !!services && services.indexOf(sIdx) !== -1;
      return '<button type="button" class="role-chip" ' + attr + '="' + sIdx + '"' + (memberId ? ' data-member-id="' + escapeHtml(memberId) + '"' : '') + ' aria-pressed="' + on + '">' +
        '<span>' + (sIdx === 0 ? 'Morning, ' : 'Evening, ') + escapeHtml(label) + '</span></button>';
    }).join('');
  };

  var formHtml =
    '<section class="panel" aria-labelledby="add-member-heading">' +
      '<h2 id="add-member-heading" class="panel-title">Add Member</h2>' +
      '<form id="add-member-form" class="member-form">' +
        '<div class="form-row">' +
          '<div class="field">' +
            '<label for="member-name-input">Full name</label>' +
            '<input id="member-name-input" class="input" type="text" placeholder="e.g. Joseph Wong" value="' + escapeHtml(ui.memberFormName) + '" />' + fieldErr(addErr.name) +
          '</div>' +
          '<div class="field">' +
            '<label for="member-stage-input">Church group</label>' +
            '<select id="member-stage-input" class="input">' + stageOptions(ui.memberFormStage) + '</select>' + fieldErr(addErr.stage) +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label>Serving roles</label>' +
          '<p class="form-note role-hint">Tap to choose one or more roles.</p>' +
          '<div class="role-chips">' + roleChipsForm + '</div>' +
          '<p class="form-note role-count" aria-live="polite">' + roleCountText(ui.memberFormRoles.length) + '</p>' + fieldErr(addErr.roles) +
          '<button type="button" class="link-btn" id="role-missing-btn">Role not in the list? Add it above</button>' +
        '</div>' +
        '<div class="field">' +
          '<label>Usually available for</label>' +
          '<div class="role-chips">' + serviceChips(ui.memberFormServices, 'data-add-service') + '</div>' + fieldErr(addErr.services) +
          '<p class="form-note" style="margin:6px 0 0;">Tap the services this person usually comes to.</p>' +
        '</div>' +
        '<div class="field">' +
          '<label for="member-interests-input">Serving interests (optional)</label>' +
          '<input id="member-interests-input" class="input" type="text" maxlength="120" placeholder="e.g. Wants to learn AV, likes welcoming newcomers" value="' + escapeHtml(ui.memberFormInterests) + '" />' +
        '</div>' +
        '<div>' +
          savingButton('member', 'submit', '', 'Add Member') +
        '</div>' +
        (ui.memberFormError ? '<div class="form-error" role="alert">' + escapeHtml(ui.memberFormError) + '</div>' : '') +
      '</form>' +
    '</section>';


  var sorted = state.members.slice().sort(function (a, b) {
    return a.name.localeCompare(b.name);
  });

  var listHtml = sorted.map(function (m) {
    var isConfirming = ui.confirmDeleteMemberId === m.id;
    var isEditing = ui.editRolesMemberId === m.id;
    var tags = getRoles().filter(function (role) { return m.roles.indexOf(role.id) !== -1; }).map(function (role) {
      return '<span class="role-tag">' + renderRoleIcon(role.icon) + '<span>' + escapeHtml(role.name) + '</span></span>';
    }).join('') || '<span class="role-tag role-tag--none">No roles ticked yet</span>';
    var infoTags = '';
    if (serviceLabel(m)) infoTags += '<span class="role-tag">' + serviceLabel(m) + '</span>';
    tags = infoTags + tags;
    if (m.onBreak) tags = '<span class="break-tag">Paused, not scheduled</span>' + tags;
    var extraLine = m.interests ? 'Serving interests: ' + m.interests : '';
    var chips = getRoles().map(function (role) {
      var active = m.roles.indexOf(role.id) !== -1;
      return (
        '<button type="button" class="role-chip" data-member-id="' + escapeHtml(m.id) + '" data-toggle-role="' + role.id + '" aria-pressed="' + active + '">' +
          renderRoleIcon(role.icon) +
          '<span>' + escapeHtml(role.name) + '</span>' +
        '</button>'
      );
    }).join('');

    return (
      '<article class="member-card' + (m.onBreak && !isEditing ? ' member-card--break' : '') + '" data-member-name="' + escapeHtml(m.name.toLowerCase()) + '"' + (ui.memberSearch && m.name.toLowerCase().indexOf(ui.memberSearch.toLowerCase()) === -1 ? ' hidden' : '') + '>' +
        '<div class="member-top">' +
          '<span class="member-name">' + escapeHtml(m.name) + (m.stage ? ' <span class="member-group">· <span>' + escapeHtml(m.stage) + '</span></span>' : '') + '</span>' +
          '<div class="member-actions">' +
            '<button type="button" class="btn btn-sm btn-secondary" data-edit-roles="' + escapeHtml(m.id) + '" aria-expanded="' + isEditing + '">' + (isEditing ? 'Done' : 'Edit') + '</button>' +
          '</div>' +
        '</div>' +
        (isEditing
          ? '<div class="member-edit">' +
              '<div class="form-row">' +
                '<div class="field"><label for="edit-name-' + escapeHtml(m.id) + '">Full name</label><input id="edit-name-' + escapeHtml(m.id) + '" class="input" type="text" data-edit-field="name" data-member-id="' + escapeHtml(m.id) + '" value="' + escapeHtml(m.name) + '" />' + editErr(m, 'name') + '</div>' +
                '<div class="field"><label for="edit-stage-' + escapeHtml(m.id) + '">Church group</label><select id="edit-stage-' + escapeHtml(m.id) + '" class="input" data-edit-field="stage" data-member-id="' + escapeHtml(m.id) + '">' + stageOptions(m.stage) + '</select>' + editErr(m, 'stage') + '</div>' +
              '</div>' +
              '<div class="field"><label>Serving roles</label><p class="form-note role-hint">Tap to choose one or more roles.</p><div class="role-chips">' + chips + '</div>' + editErr(m, 'roles') + '</div>' +
              '<div class="field"><label>Usually available for</label><div class="role-chips">' + serviceChips(m.services, 'data-toggle-service', m.id) + '</div>' + editErr(m, 'services') +
              '</div>' +
              '<div class="form-row">' +
                '<div class="field"><label for="edit-interests-' + escapeHtml(m.id) + '">Serving interests</label><input id="edit-interests-' + escapeHtml(m.id) + '" class="input" type="text" data-edit-field="interests" data-member-id="' + escapeHtml(m.id) + '" value="' + escapeHtml(m.interests || '') + '" /></div>' +
              '</div>' +
              '<div class="field"><label>Serving status</label>' +
                '<div class="role-chips">' +
                  '<button type="button" class="role-chip" data-toggle-break="' + escapeHtml(m.id) + '" data-set="active" aria-pressed="' + !m.onBreak + '"><span>Active</span></button>' +
                  '<button type="button" class="role-chip" data-toggle-break="' + escapeHtml(m.id) + '" data-set="paused" aria-pressed="' + !!m.onBreak + '"><span>Paused</span></button>' +
                '</div>' +
                '<p class="panel-sub" style="margin:4px 0 0;">Pause a member who has asked for a rest. They are not scheduled until you set them back to Active.</p>' +
              '</div>' +
              '<p class="panel-sub" style="margin:0;">Changes save automatically.</p>' +
              '<div class="member-delete">' +
                '<button type="button" class="btn btn-sm ' + (isConfirming ? 'btn-warn-solid' : 'btn-secondary') + '" data-delete-member="' + escapeHtml(m.id) + '">' +
                  (isConfirming ? 'Tap again to delete ' + escapeHtml(m.name.split(' ')[0]) : 'Delete this member') +
                '</button>' +
                '<span class="panel-sub">' + (isConfirming ? 'They will be removed from every roster.' : 'Removes them from the list and every roster.') + '</span>' +
              '</div>' +
            '</div>'
          : '<div class="role-tags">' + tags + '</div>' + (extraLine ? '<p class="member-extra">' + escapeHtml(extraLine) + '</p>' : '')) +

      '</article>'
    );
  }).join('');

  var pairOptions = function (selected) {
    return '<option value="">Choose a member</option>' + sorted.map(function (m) {
      return '<option value="' + escapeHtml(m.id) + '"' + (selected === m.id ? ' selected' : '') + '>' + escapeHtml(m.name) + '</option>';
    }).join('');
  };
  var pairRows = (state.pairs || []).filter(function (p) {
    return getMemberById(p.a) && getMemberById(p.b);
  }).map(function (p) {
    return (
      '<div class="pair-row">' +
        '<span class="pair-names">' + escapeHtml(getMemberById(p.a).name) + ' and ' + escapeHtml(getMemberById(p.b).name) + '</span>' +
        '<span class="pair-type' + (p.type === 'apart' ? ' pair-type--apart' : '') + '">' + (p.type === 'apart' ? 'Keep apart' : 'Serve together') + '</span>' +
        '<button type="button" class="btn btn-sm btn-quiet" data-remove-pair="' + escapeHtml(p.id) + '">Remove</button>' +
      '</div>'
    );
  }).join('');
  var pairsHtml =
    '<section class="panel" aria-labelledby="pairs-heading">' +
      '<h2 id="pairs-heading" class="panel-title">Special arrangements</h2>' +
      '<p class="panel-sub">Link two members who should serve on the same Sunday, such as married couples.</p>' +
      (state.members.length < 2 ? '<p class="empty-note">Add at least two members first.</p>' : '<form id="add-pair-form" class="pair-form">' +
        '<div class="field"><label for="pair-a-select">Member</label><select id="pair-a-select" class="input">' + pairOptions(ui.pairA) + '</select></div>' +
        '<div class="field"><label for="pair-b-select">And member</label><select id="pair-b-select" class="input">' + pairOptions(ui.pairB) + '</select></div>' +
        '<input type="hidden" id="pair-type-select" value="together" />' +
        '<button type="submit" class="btn btn-primary">Serve together</button>' +
      '</form>') +
      (ui.pairError ? '<div class="form-error" role="alert" style="margin-top:10px;">' + escapeHtml(ui.pairError) + '</div>' : '') +
      (state.members.length < 2 ? '' : '<div class="pair-list">' + (pairRows || '<p class="empty-note">No special arrangements. Add one only if two members must serve together or apart.</p>') + '</div>') +
    '</section>';

  return (
    rolesPanelHtml() +
    formHtml +
    '<section class="panel" aria-labelledby="members-list-heading">' +
      '<h2 id="members-list-heading" class="panel-title">Church volunteers (' + state.members.length + ')</h2>' +
      (state.members.length ? '<p class="panel-sub">Tap Edit to change a member\'s details.</p>' : '') +
      (state.members.length === 0
        ? '<div class="empty-note">No members yet. Use Add Member above to get started.</div>'
        : '<div class="field member-search">' +
            '<label for="member-search-input">Find a member</label>' +
            '<input id="member-search-input" class="input" type="search" autocomplete="off" placeholder="Type a name" value="' + escapeHtml(ui.memberSearch) + '" />' +
          '</div>' +
          '<div class="member-list">' + listHtml + '</div>') +
      '<p class="member-empty-search" id="member-empty-search"' + (state.members.length === 0 || sorted.some(function (m) { return !ui.memberSearch || m.name.toLowerCase().indexOf(ui.memberSearch.toLowerCase()) !== -1; }) ? ' hidden' : '') + '>No member matches that name.</p>' +
    '</section>' +
    pairsHtml
  );
}

// Do something to every saved month of the roster, and to the copies volunteers see
function eachRoster(fn) {
  var seen = [];
  Object.keys(state.rosters || {}).forEach(function (m) { if (state.rosters[m] && state.rosters[m].cells) { seen.push(state.rosters[m]); fn(state.rosters[m].cells, m, false); } });
  if (state.roster && state.roster.cells && seen.indexOf(state.roster) === -1) fn(state.roster.cells, state.roster.month, false);
  Object.keys(state.publishedCells || {}).forEach(function (m) { if (state.publishedCells[m]) fn(state.publishedCells[m], m, true); });
}

// Rosters already made get empty places for a new or bigger role
function addEmptyPlaces() {
  eachRoster(function (cells, month, published) {
    if (published || !Object.keys(cells).length) return;
    getRosterSlotKeys(month).forEach(function (k) { if (!(k in cells)) cells[k] = null; });
  });
}

function openRoleBox() {
  ui.roleBox = ui.roleBox || { name: '', slots: '1', error: '', errorField: '' };
  ui.roleEdit = null; ui.roleConfirm = null;
  render();
  var n = document.getElementById('role-name-input'); if (n) n.focus();
  keepInView(document.getElementById('save-role-btn'));
}

function addOwnRole() {
  var box = ui.roleBox;
  if (!box) return;
  var name = box.name.trim().replace(/\s+/g, ' ');
  if (!name && isSaving('role')) return; // a double tap: the first one is being saved
  var own = customRolesOf(state);
  var people = peopleNumber(box.slots);
  box.error = !name ? 'Enter a role name.'
    : getRoles().some(function (r) { return r.name.toLowerCase() === name.toLowerCase(); }) ? 'This role is already in the list.'
    : own.length >= MAX_CUSTOM_ROLES ? 'You can add up to 15 roles.' : '';
  box.errorField = box.error ? 'name' : '';
  if (!box.error && !people) { box.error = PEOPLE_ERROR; box.errorField = 'slots'; }
  if (box.error) {
    render();
    var again = document.getElementById(box.errorField === 'slots' ? 'role-slots-input' : 'role-name-input'); if (again) again.focus();
    return;
  }
  state.customRoles = own.concat([{ id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.slice(0, MAX_ROLE_NAME), slotsPerService: people }]);
  addEmptyPlaces();
  box.name = ''; box.slots = '1';
  saveState();
  startSaving('role');
  render();
}

// Change how many people a role needs. A smaller number warns first if it takes someone off a roster.
function savePeople() {
  var edit = ui.roleEdit;
  if (!edit) return;
  var people = peopleNumber(edit.slots);
  if (!people) {
    edit.error = PEOPLE_ERROR; edit.sure = null;
    render();
    var inp = document.getElementById('role-edit-input'); if (inp) inp.focus();
    return;
  }
  var gone = function (k) { var p = k.split('|'); return p[2] === edit.id && p[1].indexOf('e:') !== 0 && Number(p[3]) >= people; };
  var names = [];
  eachRoster(function (cells, month, published) {
    if (published) return;
    Object.keys(cells).forEach(function (k) {
      var m = cells[k] && gone(k) ? getMemberById(cells[k]) : null;
      if (m && names.indexOf(m.name) === -1) names.push(m.name);
    });
  });
  if (names.length && edit.sure !== people) {
    edit.sure = people;
    edit.error = 'This takes ' + names.join(', ') + ' off the roster for some services. Tap Save anyway to confirm.';
    render();
    return;
  }
  state.customRoles = customRolesOf(state).map(function (r) { return r.id === edit.id ? Object.assign({}, r, { slotsPerService: people }) : r; });
  // Volunteers keep seeing the published copy until the coordinator publishes again
  eachRoster(function (cells, month, published) {
    if (!published) Object.keys(cells).forEach(function (k) { if (gone(k)) delete cells[k]; });
  });
  addEmptyPlaces();
  var id = edit.id;
  ui.roleEdit = null;
  saveState();
  render();
  var b = document.querySelector('[data-people-role="' + id + '"]'); if (b) b.focus();
}

function removeOwnRole(id) {
  state.customRoles = customRolesOf(state).filter(function (r) { return r.id !== id; });
  state.members.forEach(function (m) { m.roles = (m.roles || []).filter(function (r) { return r !== id; }); });
  (state.events || []).forEach(function (e) { e.roles = (e.roles || []).filter(function (x) { return x.roleId !== id; }); });
  eachRoster(function (cells) { Object.keys(cells).forEach(function (k) { if (k.split('|')[2] === id) delete cells[k]; }); });
  ui.memberFormRoles = ui.memberFormRoles.filter(function (r) { return r !== id; });
  ui.roleConfirm = null;
  saveState();
  render();
}

var deleteTimer = null;

// Members screen buttons
export function membersClicks() {
  // Members: the church's own roles
  onClick('#add-role-btn', openRoleBox);
  onClick('#role-missing-btn', openRoleBox);
  onClick('#close-role-btn', function () {
    ui.roleBox = null;
    render();
    var b = document.getElementById('add-role-btn'); if (b) b.focus();
  });
  onClick('#save-role-btn', addOwnRole);
  onClick('[data-step]', function (btn) {
    var inp = document.getElementById(btn.getAttribute('data-step-for'));
    if (!inp) return;
    inp.value = Math.max(1, Math.min(MAX_ROLE_SLOTS, (parseInt(inp.value, 10) || 0) + Number(btn.getAttribute('data-step'))));
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  onClick('[data-people-role]', function (btn) {
    var id = btn.getAttribute('data-people-role');
    var role = customRolesOf(state).find(function (r) { return r.id === id; });
    if (!role) return;
    ui.roleBox = null; ui.roleConfirm = null;
    ui.roleEdit = { id: id, slots: String(role.slotsPerService), error: '', sure: null };
    render();
    var n = document.getElementById('role-edit-input'); if (n) n.focus();
    keepInView(document.getElementById('save-people-btn'));
  });
  onClick('#save-people-btn', savePeople);
  onClick('#cancel-people-btn', function () { ui.roleEdit = null; render(); });
  onClick('[data-remove-role]', function (btn) {
    var id = btn.getAttribute('data-remove-role');
    if (ui.roleConfirm === id) removeOwnRole(id);
    else { ui.roleConfirm = id; render(); }
  });
  document.addEventListener('input', function (e) {
    if (ui.roleBox && e.target.id === 'role-name-input') ui.roleBox.name = e.target.value;
    if (ui.roleBox && e.target.id === 'role-slots-input') ui.roleBox.slots = e.target.value;
    if (ui.roleEdit && e.target.id === 'role-edit-input') ui.roleEdit.slots = e.target.value;
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (e.target.id === 'role-name-input' || e.target.id === 'role-slots-input') { e.preventDefault(); addOwnRole(); }
    if (e.target.id === 'role-edit-input') { e.preventDefault(); savePeople(); }
  });
  // Members: Add form role chip toggle
  onClick('[data-add-role]', function (addRoleBtn) {
    var rId = addRoleBtn.getAttribute('data-add-role');
    var idx = ui.memberFormRoles.indexOf(rId);
    if (idx === -1) ui.memberFormRoles.push(rId);
    else ui.memberFormRoles.splice(idx, 1);
    if (ui.memberFormErrors && ui.memberFormRoles.length) delete ui.memberFormErrors.roles;
    render();
  });
  // Members: Add form service availability chips
  onClick('[data-add-service]', function (addSvcBtn) {
    var sv = Number(addSvcBtn.getAttribute('data-add-service'));
    var list = ui.memberFormServices.slice();
    var at = list.indexOf(sv);
    if (at === -1) list.push(sv);
    else list.splice(at, 1);
    ui.memberFormServices = list.sort();
    if (ui.memberFormErrors && list.length) delete ui.memberFormErrors.services;
    render();
  });
  // Members: Existing member service availability chips
  onClick('[data-toggle-service]', function (editSvcBtn) {
    var em = getMemberById(editSvcBtn.getAttribute('data-member-id'));
    if (em) {
      var sv2 = Number(editSvcBtn.getAttribute('data-toggle-service'));
      var cur = (em.services || []).slice();
      var at2 = cur.indexOf(sv2);
      ui.memberEditError = null;
      if (at2 !== -1 && cur.length === 1) {
        ui.memberEditError = { id: em.id, field: 'services', msg: 'Keep at least one service. Choose the other one first.' };
        render();
        return;
      }
      if (at2 === -1) cur.push(sv2);
      else cur.splice(at2, 1);
      em.services = cur.sort();
      saveState();
      render();
    }
  });
  // Members: Existing member role chip toggle
  onClick('[data-toggle-role]', function (memberRoleBtn) {
    var mId = memberRoleBtn.getAttribute('data-member-id');
    var roleId = memberRoleBtn.getAttribute('data-toggle-role');
    var member = getMemberById(mId);
    if (member) {
      var pos = member.roles.indexOf(roleId);
      ui.memberEditError = null;
      if (pos !== -1 && member.roles.length === 1) {
        ui.memberEditError = { id: member.id, field: 'roles', msg: 'Keep at least one serving role. Choose another role first.' };
        render();
        return;
      }
      if (pos === -1) member.roles.push(roleId);
      else member.roles.splice(pos, 1);
      saveState();
      render();
    }
  });
  // Members: Pause serving on / off (US9)
  onClick('[data-toggle-break]', function (breakBtn) {
    var bm = getMemberById(breakBtn.getAttribute('data-toggle-break'));
    if (bm) {
      bm.onBreak = breakBtn.getAttribute('data-set') === 'paused';
      saveState();
      render();
      var bAgain = document.querySelector('[data-toggle-break="' + bm.id + '"][data-set="' + breakBtn.getAttribute('data-set') + '"]');
      if (bAgain) bAgain.focus();
    }
  });
  // Members: Remove a special arrangement (US8)
  onClick('[data-remove-pair]', function (rmPair) {
    var pid = rmPair.getAttribute('data-remove-pair');
    state.pairs = (state.pairs || []).filter(function (p) { return p.id !== pid; });
    saveState();
    render();
  });
  // Members: Expand / collapse role editing
  onClick('[data-edit-roles]', function (editRolesBtn) {
    var erId = editRolesBtn.getAttribute('data-edit-roles');
    ui.memberEditError = null;
    if (ui.editRolesMemberId === erId) {
      // Done: every section must be filled (older members may have gaps)
      var dm = getMemberById(erId);
      var nameBox = document.getElementById('edit-name-' + erId);
      var miss = !dm ? null
        : (nameBox && !nameBox.value.trim()) ? ['name', 'Enter a name.']
        : !dm.stage ? ['stage', 'Choose a church group.']
        : !(dm.roles || []).length ? ['roles', 'Choose at least one serving role.']
        : !(dm.services || []).length ? ['services', 'Choose at least one service.'] : null;
      if (miss) { ui.memberEditError = { id: erId, field: miss[0], msg: miss[1] }; render(); return; }
    }
    ui.editRolesMemberId = ui.editRolesMemberId === erId ? null : erId;
    render();
    var again = document.querySelector('[data-edit-roles="' + erId + '"]');
    if (again) again.focus();
  });
  // Members: Delete member (two-tap confirm)
  onClick('[data-delete-member]', function (delBtn) {
    var delId = delBtn.getAttribute('data-delete-member');
    if (ui.confirmDeleteMemberId !== delId) {
      ui.confirmDeleteMemberId = delId;
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(function () {
        ui.confirmDeleteMemberId = null;
        render();
      }, 4000);
      render();
    } else {
      clearTimeout(deleteTimer);
      ui.confirmDeleteMemberId = null;
      state.members = state.members.filter(function (m) { return m.id !== delId; });
      state.away = state.away.filter(function (a) { return a.memberId !== delId; });
      state.pairs = (state.pairs || []).filter(function (p) { return p.a !== delId && p.b !== delId; });
      Object.keys(state.rosters || {}).forEach(function (rm) {
        var rr = state.rosters[rm];
        if (rr && rr.cells) Object.keys(rr.cells).forEach(function (k) { if (rr.cells[k] === delId) rr.cells[k] = null; });
      });
      if (state.roster && state.roster.cells) {
        Object.keys(state.roster.cells).forEach(function (k) {
          if (state.roster.cells[k] === delId) {
            state.roster.cells[k] = null;
          }
        });
      }
      if (ui.awayFormMemberId === delId) ui.awayFormMemberId = '';
      saveState();
      render();
    }
  });
}
