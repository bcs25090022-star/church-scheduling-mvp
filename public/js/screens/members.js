import { ROLES, SERVICES, STAGES } from '../core/config.js';
import { escapeHtml } from '../core/format.js';
import { getMemberById, serviceLabel } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { renderRoleIcon } from '../ui/church-year.js';

export function renderMembersScreen() {
  var roleChipsForm = ROLES.map(function (role) {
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
          '<div class="role-chips">' + roleChipsForm + '</div>' + fieldErr(addErr.roles) +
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
          '<button type="submit" class="btn btn-primary">Add Member</button>' +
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
    var tags = ROLES.filter(function (role) { return m.roles.indexOf(role.id) !== -1; }).map(function (role) {
      return '<span class="role-tag">' + renderRoleIcon(role.icon) + '<span>' + escapeHtml(role.name) + '</span></span>';
    }).join('') || '<span class="role-tag role-tag--none">No roles ticked yet</span>';
    var infoTags = '';
    if (serviceLabel(m)) infoTags += '<span class="role-tag">' + serviceLabel(m) + '</span>';
    tags = infoTags + tags;
    if (m.onBreak) tags = '<span class="break-tag">Paused, not scheduled</span>' + tags;
    var extraLine = m.interests ? 'Serving interests: ' + m.interests : '';
    var chips = ROLES.map(function (role) {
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
              '<div class="field"><label>Serving roles</label><div class="role-chips">' + chips + '</div>' + editErr(m, 'roles') + '</div>' +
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
