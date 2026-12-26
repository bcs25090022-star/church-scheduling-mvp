import { onClick, onClickWhen } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml, formatShortSun } from '../core/format.js';
import { computeDutyCounts, computeSundayCounts, getMemberById, getPartners, getRoleById, getServicesForDate, getSlotWarnings, isMemberAwayOnDate, makeSlotKey, parseSlotKey, servesAt, serviceLabelFor } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { clearSlotReplies } from '../core/volunteer-data.js';
import { openNeeds } from '../screens/role-needs.js';

// All the places of one role in one service, e.g. Usher 1 to Usher 3
function placesOf(slotKey) {
  var info = parseSlotKey(slotKey);
  var svc = getServicesForDate(info.date).find(function (x) { return x.sid === info.serviceIndex; });
  var rc = svc && svc.roles.find(function (r) { return r.role && r.role.id === info.roleId; });
  var keys = [];
  for (var i = 0; i < (rc ? rc.count : 1); i++) keys.push(makeSlotKey(info.date, info.serviceIndex, info.roleId, i));
  return keys;
}

function peopleIn(keys) {
  return keys.map(function (k) { return state.roster.cells[k]; }).filter(function (id) { return id && getMemberById(id); });
}

// "Need more people?" opens the People needed box. Added services and events have their own numbers.
function moreLinkHtml(info) {
  if (typeof info.serviceIndex !== 'number') return '';
  return '<p class="more-line"><span>Need more roles or people?</span> <button type="button" class="link-btn" data-open-needs>Change for all Sundays</button></p>';
}

// Slot Editor Modal
export function openSlotModal(slotKey, triggerEl) {
  ui.editingSlotKey = slotKey;
  var places = placesOf(slotKey);
  // More than one place: tick several people at once
  ui.slotPick = places.length > 1 && state.roster ? { chosen: peopleIn(places), full: false } : null;
  ui.lastFocusedElement = triggerEl || document.activeElement;
  var modal = document.getElementById('slot-modal');
  modal.classList.remove('hidden');
  renderSlotModal();
  var closeBtn = document.getElementById('modal-close-btn');
  if (closeBtn) closeBtn.focus();
}

export function closeSlotModal() {
  ui.editingSlotKey = null;
  ui.slotPick = null;
  var modal = document.getElementById('slot-modal');
  modal.classList.add('hidden');
  if (ui.lastFocusedElement && typeof ui.lastFocusedElement.focus === 'function') {
    ui.lastFocusedElement.focus();
  }
  ui.lastFocusedElement = null;
}

// Who can serve here, best match first. `here` = people already in these places.
function candidatesFor(info, members, dutyCounts, sundayCounts, here) {
  var candidates = members.map(function (m) {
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
    if (count >= state.cap && here.indexOf(m.id) === -1) {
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
  return candidates;
}

function candidateHtml(c, isBest, attrs) {
  var hasIssues = c.issues.length > 0;
  var issueTags = (isBest ? '<span class="best-tag">Best choice</span>' : '') +
    c.soft.map(function (tag) {
      return '<span class="soft-tag">' + escapeHtml(tag) + '</span>';
    }).join('') +
    c.issues.map(function (tag) {
      return '<span class="issue-tag">' + escapeHtml(tag) + '</span>';
    }).join('');
  return (
    '<button type="button" class="swap-btn' + (hasIssues ? ' swap-btn--has-issues' : '') + (isBest ? ' swap-btn--best' : '') + '" ' + attrs + '>' +
      '<div style="min-width:0;">' +
        '<div style="font-weight:700;font-size:1rem;">' + escapeHtml(c.member.name) + '</div>' +
        (isBest || hasIssues || c.soft.length || c.withPartner.length ? '<div class="swap-issues">' +
          (c.withPartner.length ? '<span class="good-tag">Serves with ' + escapeHtml(c.withPartner.join(', ')) + '</span>' : '') +
          issueTags + '</div>' : '') +
      '</div>' +
      '<span class="swap-count">' + c.count + ' ' + (c.count === 1 ? 'duty' : 'duties') + '</span>' +
    '</button>'
  );
}

// A role with more than one place: tick everyone, then Save once
function renderPickSeveral(slotKey, info, role) {
  var places = placesOf(slotKey);
  var max = places.length;
  var pick = ui.slotPick;
  document.getElementById('modal-title').textContent = role.name;
  document.getElementById('modal-sub').textContent = formatShortSun(info.date) + ' · ' + serviceLabelFor(info.date, info.serviceIndex);

  var saved = peopleIn(places);
  var sundayCounts = computeSundayCounts(state.roster, info.date);
  saved.forEach(function (id) { sundayCounts[id] -= 1; }); // being in this role already is not a clash
  var canServe = state.members.filter(function (m) { return m.roles.indexOf(info.roleId) !== -1 || saved.indexOf(m.id) !== -1; });
  pick.chosen = pick.chosen.filter(function (id) { return canServe.some(function (m) { return m.id === id; }); });
  var list = candidatesFor(info, canServe, computeDutyCounts(state.roster), sundayCounts, saved);
  // People already in these places stay on top, so nothing moves while ticking
  list = list.filter(function (c) { return saved.indexOf(c.member.id) !== -1; })
    .concat(list.filter(function (c) { return saved.indexOf(c.member.id) === -1; }));
  var best = list.find(function (c) { return saved.indexOf(c.member.id) === -1; });
  var n = pick.chosen.length;

  document.getElementById('modal-body').innerHTML =
    '<div><h3 class="pick-title">Choose up to ' + max + ' people</h3>' +
      '<p class="panel-sub" style="margin:0;">Best matches are at the top. Amber names are absent, paused or already serving this Sunday.</p>' +
      moreLinkHtml(info) + '</div>' +
    (list.length ? '<div class="swap-list">' + list.map(function (c) {
      var id = c.member.id;
      return '<div class="pick-row">' +
        candidateHtml(c, c === best && !c.issues.length, 'data-tick-member="' + escapeHtml(id) + '" aria-pressed="' + (pick.chosen.indexOf(id) !== -1) + '"') +
        (saved.indexOf(id) !== -1 ? '<button type="button" class="link-btn" data-absent-member="' + escapeHtml(id) + '" aria-label="Mark ' + escapeHtml(c.member.name) + ' absent this Sunday">Mark absent this Sunday</button>' : '') +
      '</div>';
    }).join('') + '</div>' : '<p style="color:var(--text-muted);">No volunteers have ' + escapeHtml(role.name) + ' ticked yet.</p>') +
    '<div class="pick-foot">' +
      '<p role="status"' + (pick.full ? ' class="pick-full"' : '') + '>' + (pick.full ? 'All ' + max + ' places are taken. Tap a ticked name to remove it first.' : n + ' of ' + max + ' chosen') + '</p>' +
      '<div class="coord-actions"><button type="button" class="btn btn-primary" id="save-pick-btn">Save</button>' +
      '<button type="button" class="btn btn-secondary" id="cancel-pick-btn">Cancel</button></div>' +
    '</div>';
}

// People who stay keep their own place; new people fill the empty ones
function savePick() {
  if (!ui.slotPick || !state.roster) return;
  var places = placesOf(ui.editingSlotKey);
  var left = ui.slotPick.chosen.slice(0, places.length);
  var before = places.map(function (k) { return state.roster.cells[k] || null; });
  places.forEach(function (k) {
    var at = left.indexOf(state.roster.cells[k]);
    if (at === -1) state.roster.cells[k] = null; else left.splice(at, 1);
  });
  places.forEach(function (k) { if (!state.roster.cells[k] && left.length) state.roster.cells[k] = left.shift(); });
  clearSlotReplies(places.filter(function (k, i) { return (state.roster.cells[k] || null) !== before[i]; }));
  ui.copyStatus = '';
  ui.copyFallbackText = '';
  saveState();
  closeSlotModal();
  render();
}

function markAbsent(personId, date) {
  if (!isMemberAwayOnDate(personId, date)) {
    state.away.push({
      id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6),
      memberId: personId,
      from: date,
      to: date,
      note: 'Marked absent on roster'
    });
  }
  // Clear all of that person's slots on that Sunday
  Object.keys(state.roster.cells).forEach(function (k) {
    if (k.indexOf(date + '|') === 0 && state.roster.cells[k] === personId) state.roster.cells[k] = null;
  });
  ui.copyStatus = '';
  ui.copyFallbackText = '';
  saveState();
  render();
}

export function renderSlotModal() {
  var slotKey = ui.editingSlotKey;
  if (!slotKey || !state.roster) return;

  var info = parseSlotKey(slotKey);
  var role = getRoleById(info.roleId);
  if (ui.slotPick) { renderPickSeveral(slotKey, info, role); return; }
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
  var candidates = candidatesFor(info, state.members.filter(function (m) {
    return m.roles.indexOf(info.roleId) !== -1 && m.id !== currentMemberId;
  }), dutyCounts, sundayCounts, []);

  var allClash = candidates.length > 0 && candidates.every(function (c) { return c.issues.length > 0; });
  var swapHtml = candidates.length === 0
    ? '<p style="color:var(--text-muted);">No other volunteers have ' + escapeHtml(role.name) + ' ticked yet.</p>'
    : candidates.map(function (c, idx) {
        return candidateHtml(c, idx === 0 && !c.issues.length, 'data-pick-member="' + escapeHtml(c.member.id) + '"');
      }).join('');

  document.getElementById('modal-body').innerHTML =
    currentHtml + moreLinkHtml(info) +
    '<div>' +
      '<h3 style="font-size:1.02rem;margin-bottom:4px;">' + (currentMemberId ? 'Swap with' : 'Choose person') + '</h3>' +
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

    markAbsent(personId, info.date);
  });
  // Modal: tick several people for one role
  onClick('[data-tick-member]', function (btn) {
    var pick = ui.slotPick;
    if (!pick || !state.roster) return;
    var id = btn.getAttribute('data-tick-member');
    var at = pick.chosen.indexOf(id);
    pick.full = at === -1 && pick.chosen.length >= placesOf(ui.editingSlotKey).length;
    if (at !== -1) pick.chosen.splice(at, 1); else if (!pick.full) pick.chosen.push(id);
    renderSlotModal();
    var again = document.querySelector('[data-tick-member="' + CSS.escape(id) + '"]');
    if (again) again.focus({ preventScroll: true });
  });
  onClick('[data-absent-member]', function (btn) {
    if (!ui.slotPick || !state.roster) return;
    var id = btn.getAttribute('data-absent-member');
    ui.slotPick.chosen = ui.slotPick.chosen.filter(function (x) { return x !== id; });
    ui.slotPick.full = false;
    var date = parseSlotKey(ui.editingSlotKey).date;
    clearSlotReplies(Object.keys(state.roster.cells).filter(function (k) { return k.indexOf(date + '|') === 0 && state.roster.cells[k] === id; }));
    markAbsent(id, date);
  });
  onClick('#save-pick-btn', savePick);
  onClick('#cancel-pick-btn', closeSlotModal);
  // Popup and Sunday card: go to the People needed box
  onClick('[data-open-needs]', function () {
    if (ui.editingSlotKey) closeSlotModal();
    openNeeds(true);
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
