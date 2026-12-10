import { onClick, onClickWhen } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml, formatShortSun } from '../core/format.js';
import { computeDutyCounts, computeSundayCounts, getMemberById, getPartners, getRoleById, getSlotWarnings, isMemberAwayOnDate, parseSlotKey, servesAt, serviceLabelFor } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';

// Slot Editor Modal
export function openSlotModal(slotKey, triggerEl) {
  ui.editingSlotKey = slotKey;
  ui.lastFocusedElement = triggerEl || document.activeElement;
  var modal = document.getElementById('slot-modal');
  modal.classList.remove('hidden');
  renderSlotModal();
  var closeBtn = document.getElementById('modal-close-btn');
  if (closeBtn) closeBtn.focus();
}

export function closeSlotModal() {
  ui.editingSlotKey = null;
  var modal = document.getElementById('slot-modal');
  modal.classList.add('hidden');
  if (ui.lastFocusedElement && typeof ui.lastFocusedElement.focus === 'function') {
    ui.lastFocusedElement.focus();
  }
  ui.lastFocusedElement = null;
}

export function renderSlotModal() {
  var slotKey = ui.editingSlotKey;
  if (!slotKey || !state.roster) return;

  var info = parseSlotKey(slotKey);
  var role = getRoleById(info.roleId);
  var roleLabel = (role.slotsPerService > 1 || info.slotIndex > 0) ? role.name + ' #' + (info.slotIndex + 1) : role.name;
  var svcLabel = serviceLabelFor(info.date, info.serviceIndex);

  document.getElementById('modal-title').textContent = roleLabel;
  document.getElementById('modal-sub').textContent = formatShortSun(info.date) + ' · ' + svcLabel;

  var dutyCounts = computeDutyCounts(state.roster);
  var sundayCounts = computeSundayCounts(state.roster, info.date);
  var sundayCountsByDate = {};
  sundayCountsByDate[info.date] = sundayCounts;

  var currentMemberId = state.roster.cells[slotKey];
  var currentMember = currentMemberId ? getMemberById(currentMemberId) : null;
  var currentWarnings = currentMemberId ? getSlotWarnings(slotKey, state.roster, dutyCounts, sundayCountsByDate) : [];

  var currentHtml = '';
  if (currentMemberId) {
    var warnText = currentWarnings.length > 0
      ? '<div class="warn-note">' + escapeHtml(currentWarnings.join(' · ')) + '</div>'
      : '';

    var markAwayBtn = currentMember
      ? '<button type="button" id="modal-mark-away-btn" class="btn btn-warn btn-sm">Mark absent this Sunday</button>'
      : '';

    currentHtml =
      '<div class="current-box">' +
        '<div>' +
          '<div style="font-size:0.86rem;font-weight:700;color:var(--text-muted);">Currently assigned</div>' +
          '<div style="font-size:1.1rem;font-weight:700;">' + (currentMember ? escapeHtml(currentMember.name) : 'Deleted member') + '</div>' +
          warnText +
        '</div>' +
        '<div class="current-actions">' +
          markAwayBtn +
          '<button type="button" id="modal-clear-slot-btn" class="btn btn-secondary btn-sm">Clear this slot</button>' +
        '</div>' +
      '</div>';
  } else {
    currentHtml =
      '<div class="current-box">' +
        '<div style="font-weight:700;color:var(--warn-text);">This slot needs someone. Choose a volunteer below.</div>' +
      '</div>';
  }

  // Swap with list: everyone with that role except current person
  var candidates = state.members.filter(function (m) {
    return m.roles.indexOf(info.roleId) !== -1 && m.id !== currentMemberId;
  }).map(function (m) {
    var issues = [];
    var count = dutyCounts[m.id] || 0;
    var sunCount = sundayCounts[m.id] || 0;

    if (isMemberAwayOnDate(m.id, info.date)) {
      issues.push('Absent');
    }
    if (!servesAt(m, info.serviceIndex)) {
      issues.push(m.services[0] === 0 ? 'Morning only' : 'Evening only');
    }
    var soft = [];
    if (count >= state.cap) {
      soft.push('Will have ' + (count + 1) + ' duties this month');
    }
    if (sunCount > 0) {
      issues.push('Already serving this Sunday');
    }
    if (m.onBreak) {
      issues.push('Paused');
    }
    getPartners(m.id, 'apart').forEach(function (pid) {
      if ((sundayCounts[pid] || 0) > 0) issues.push('Kept apart from ' + getMemberById(pid).name);
    });
    var withPartner = getPartners(m.id, 'together').filter(function (pid) {
      return (sundayCounts[pid] || 0) > 0;
    }).map(function (pid) { return getMemberById(pid).name; });

    return {
      member: m,
      count: count,
      issues: issues,
      soft: soft,
      withPartner: withPartner
    };
  });

  candidates.sort(function (a, b) {
    if (a.issues.length !== b.issues.length) {
      return a.issues.length - b.issues.length;
    }
    if (a.soft.length !== b.soft.length) {
      return a.soft.length - b.soft.length;
    }
    if ((a.withPartner.length > 0) !== (b.withPartner.length > 0)) {
      return a.withPartner.length > 0 ? -1 : 1;
    }
    if (a.count !== b.count) {
      return a.count - b.count;
    }
    return a.member.name.localeCompare(b.member.name);
  });

  var allClash = candidates.length > 0 && candidates.every(function (c) { return c.issues.length > 0; });
  var swapHtml = candidates.length === 0
    ? '<p style="color:var(--text-muted);">No other volunteers have ' + escapeHtml(role.name) + ' ticked yet.</p>'
    : candidates.map(function (c, idx) {
        var hasIssues = c.issues.length > 0;
        var isBest = idx === 0 && !hasIssues;
        var issueTags = (isBest ? '<span class="best-tag">Best choice</span>' : '') +
          c.soft.map(function (tag) {
            return '<span class="soft-tag">' + escapeHtml(tag) + '</span>';
          }).join('') +
          c.issues.map(function (tag) {
            return '<span class="issue-tag">' + escapeHtml(tag) + '</span>';
          }).join('');

        return (
          '<button type="button" class="swap-btn' + (hasIssues ? ' swap-btn--has-issues' : '') + (isBest ? ' swap-btn--best' : '') + '" data-pick-member="' + escapeHtml(c.member.id) + '">' +
            '<div style="min-width:0;">' +
              '<div style="font-weight:700;font-size:1rem;">' + escapeHtml(c.member.name) + '</div>' +
              (isBest || hasIssues || c.soft.length || c.withPartner.length ? '<div class="swap-issues">' +
                (c.withPartner.length ? '<span class="good-tag">Serves with ' + escapeHtml(c.withPartner.join(', ')) + '</span>' : '') +
                issueTags + '</div>' : '') +
            '</div>' +
            '<span class="swap-count">' + c.count + ' ' + (c.count === 1 ? 'duty' : 'duties') + '</span>' +
          '</button>'
        );
      }).join('');

  document.getElementById('modal-body').innerHTML =
    currentHtml +
    '<div>' +
      '<h3 style="font-size:1.02rem;margin-bottom:4px;">Swap with</h3>' +
      '<p class="panel-sub" style="margin:0 0 10px;">Best matches are at the top. Amber names are absent, paused or already serving this Sunday.</p>' +
      (allClash ? '<p class="no-free">No free ' + escapeHtml(role.name.toLowerCase()) + ' this day. Everyone below has a clash, so pick carefully or ask someone new.</p>' : '') +
      '<div class="swap-list">' + swapHtml + '</div>' +
    '</div>';
}

// Slot editor buttons: open, close, mark away, clear, pick a replacement
export function slotEditorClicks() {
  // Open slot editor
  onClick('[data-slot-key]', function (slotBtn) {
    openSlotModal(slotBtn.getAttribute('data-slot-key'), slotBtn);
  });
  // Modal close
  onClickWhen(function (target) {
    if (!target.closest('#modal-close-btn') && target.id !== 'slot-modal') return false;
    closeSlotModal();
    return true;
  });
  // Modal: Mark away this Sunday (keeps editor open)
  onClick('#modal-mark-away-btn', function () {
    if (!ui.editingSlotKey || !state.roster) return;
    var info = parseSlotKey(ui.editingSlotKey);
    var personId = state.roster.cells[ui.editingSlotKey];
    if (!personId) return;

    if (!isMemberAwayOnDate(personId, info.date)) {
      state.away.push({
        id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6),
        memberId: personId,
        from: info.date,
        to: info.date,
        note: 'Marked absent on roster'
      });
    }

    // Clear all of that person's slots on that Sunday
    Object.keys(state.roster.cells).forEach(function (k) {
      if (k.indexOf(info.date + '|') === 0 && state.roster.cells[k] === personId) {
        state.roster.cells[k] = null;
      }
    });

    ui.copyStatus = '';
    ui.copyFallbackText = '';
    saveState();
    render();
  });
  // Modal: Clear this slot
  onClick('#modal-clear-slot-btn', function () {
    if (!ui.editingSlotKey || !state.roster) return;
    state.roster.cells[ui.editingSlotKey] = null;
    ui.copyStatus = '';
    ui.copyFallbackText = '';
    saveState();
    closeSlotModal();
    render();
  });
  // Modal: Pick replacement
  onClick('[data-pick-member]', function (pickBtn) {
    if (!ui.editingSlotKey || !state.roster) return;
    state.roster.cells[ui.editingSlotKey] = pickBtn.getAttribute('data-pick-member');
    ui.copyStatus = '';
    ui.copyFallbackText = '';
    saveState();
    closeSlotModal();
    render();
  });
}
