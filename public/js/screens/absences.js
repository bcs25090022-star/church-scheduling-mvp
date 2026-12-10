import { onClick } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml, formatLongDate } from '../core/format.js';
import { getMemberById } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';

export function renderAvailabilityScreen() {
  var sortedMembers = state.members.slice().sort(function (a, b) {
    return a.name.localeCompare(b.name);
  });

  if ((!ui.awayFormMemberId || !getMemberById(ui.awayFormMemberId)) && sortedMembers.length > 0) {
    ui.awayFormMemberId = sortedMembers[0].id;
  }

  var optionsHtml = sortedMembers.map(function (m) {
    var sel = m.id === ui.awayFormMemberId ? ' selected' : '';
    return '<option value="' + escapeHtml(m.id) + '"' + sel + '>' + escapeHtml(m.name) + '</option>';
  }).join('');

  if (sortedMembers.length === 0) {
    return (
      '<section class="panel" aria-labelledby="add-away-heading">' +
        '<h2 id="add-away-heading" class="panel-title">Record absence dates</h2>' +
        '<p class="empty-note">No members yet. Add members on the <a href="#members">Members</a> page first, then record their absence dates here.</p>' +
      '</section>'
    );
  }

  var formHtml =
    '<section class="panel" aria-labelledby="add-away-heading">' +
      '<h2 id="add-away-heading" class="panel-title">Record absence dates</h2>' +
      '<form id="add-away-form" style="margin-top:12px;display:flex;flex-direction:column;gap:12px;">' +
        '<div class="away-form-grid">' +
          '<div class="field">' +
            '<label for="away-member-select">Member</label>' +
            '<select id="away-member-select" class="input">' + optionsHtml + '</select>' +
          '</div>' +
          '<div class="field">' +
            '<label for="away-from-input">From</label>' +
            '<input id="away-from-input" class="input" type="date" required value="' + escapeHtml(ui.awayFormFrom) + '" />' +
          '</div>' +
          '<div class="field">' +
            '<label for="away-to-input">To</label>' +
            '<input id="away-to-input" class="input" type="date" required value="' + escapeHtml(ui.awayFormTo) + '" />' +
          '</div>' +
          '<div class="field">' +
            '<label for="away-note-input">Reason (optional)</label>' +
            '<input id="away-note-input" class="input" type="text" placeholder="e.g. Work trip" value="' + escapeHtml(ui.awayFormNote) + '" />' +
          '</div>' +
          '<button type="submit" class="btn btn-primary">Add absence dates</button>' +
        '</div>' +
        (ui.awayFormError ? '<div class="form-error" role="alert">' + escapeHtml(ui.awayFormError) + '</div>' : '') +
      '</form>' +
    '</section>';

  var sortedAway = state.away.slice().sort(function (a, b) {
    if (a.from !== b.from) return a.from.localeCompare(b.from);
    var mA = getMemberById(a.memberId);
    var mB = getMemberById(b.memberId);
    return (mA ? mA.name : '').localeCompare(mB ? mB.name : '');
  });

  var awayItemsHtml = sortedAway.length === 0
    ? '<p class="empty-note">No absence dates yet. When a member tells you they can\'t serve, add the dates above.</p>'
    : sortedAway.map(function (a) {
        var m = getMemberById(a.memberId);
        var name = m ? m.name : 'Removed member';
        var range = a.from === a.to
          ? formatLongDate(a.from)
          : formatLongDate(a.from) + ' – ' + formatLongDate(a.to);
        return (
          '<article class="away-card">' +
            '<div class="away-row">' +
              '<div>' +
                '<div class="away-name">' + escapeHtml(name) + '</div>' +
                '<div style="font-size:0.94rem;font-weight:700;color:var(--text-muted);font-variant-numeric:tabular-nums;">' + escapeHtml(range) + '</div>' +
                (a.note ? '<div style="font-size:0.92rem;color:var(--text-muted);margin-top:2px;">' + escapeHtml(a.note) + '</div>' : '') +
              '</div>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-remove-away="' + escapeHtml(a.id) + '">Remove</button>' +
            '</div>' +
          '</article>'
        );
      }).join('');

  return (
    formHtml +
    '<section class="panel" aria-labelledby="away-list-heading">' +
      '<h2 id="away-list-heading" class="panel-title">Absence dates (' + sortedAway.length + ')</h2>' +
      '<p class="panel-sub">Members are not scheduled on their absence dates.</p>' +
      '<div class="away-list">' + awayItemsHtml + '</div>' +
    '</section>'
  );
}

// Away list buttons
export function absencesClicks() {
  // Away: Remove entry
  onClick('[data-remove-away]', function (removeAwayBtn) {
    var awayId = removeAwayBtn.getAttribute('data-remove-away');
    state.away = state.away.filter(function (a) { return a.id !== awayId; });
    saveState();
    render();
  });
}
