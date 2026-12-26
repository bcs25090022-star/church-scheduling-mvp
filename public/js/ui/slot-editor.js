import { onClick, onClickWhen } from '../app/clicks.js';
import { render } from '../app/render.js';
import { escapeHtml, formatShortSun } from '../core/format.js';
import { computeDutyCounts, computeSundayCounts, getMemberById, getPartners, getRoleById, getServicesForDate, getSlotWarnings, isMemberAwayOnDate, makeSlotKey, parseSlotKey, servesAt, serviceLabelFor } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { clearSlotReplies } from '../core/volunteer-data.js';
import { MAX_ROLE_SLOTS, SERVICES } from '../shared/roster-rules.js';
import { openNeeds } from '../screens/role-needs.js';

// All the places of one role in one service, e.g. Usher 1 to Usher 3
function placesOf(slotKey) {
  var info = parseSlotKey(slotKey);
  var svc = getServicesForDate(info.date).find(function (x) { return x.sid === info.serviceIndex; });
  var rc = svc && svc.roles.find(function (r) { return r.role && r.role.id === info.roleId; });
  var keys = [];
  for (var i = 0; i < (rc ? rc.count : 0); i++) keys.push(makeSlotKey(info.date, info.serviceIndex, info.roleId, i));
  return keys;
}

function peopleIn(keys) {
  return keys.map(function (k) { return state.roster.cells[k]; }).filter(function (id) { return id && getMemberById(id); });
}

// How many people this role needs in this service, on this day only
function needHtml(info, role, need) {
  var regular = typeof info.serviceIndex === 'number';
  return '<div class="need-box"><div><strong id="need-label">People needed</strong>' +
      '<p class="panel-sub">' + (regular ? 'For both services on this day.' : 'Only for this event.') + '</p>' +
      (regular && need !== role.slotsPerService ? '<p class="panel-sub">Usual number: ' + role.slotsPerService + '</p>' : '') + '</div>' +
    '<div class="stepper" role="group" aria-labelledby="need-label">' +
      '<button type="button" class="btn btn-secondary" id="need-less-btn" aria-label="One less person"' + (need <= (regular ? 0 : 1) ? ' disabled' : '') + '>−</button>' +
      '<output id="need-now" class="need-now">' + need + '</output>' +
      '<button type="button" class="btn btn-secondary" id="need-more-btn" aria-label="One more person"' + (need >= MAX_ROLE_SLOTS ? ' disabled' : '') + '>+</button>' +
    '</div></div>';
}

// Slot Editor Modal
export function openSlotModal(slotKey, triggerEl) {
  ui.editingSlotKey = slotKey;
  var places = placesOf(slotKey);
  // One place: one tap picks the person. Any other number: tick people, then Save.
  ui.slotPick = places.length !== 1 && state.roster ? { chosen: peopleIn(places), need: places.length, full: false } : null;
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
  var pick = ui.slotPick;
  var max = pick.need;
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
    needHtml(info, role, max) +
    (max || n ? '<div><h3 class="pick-title">' + (max === 1 ? 'Choose 1 person' : 'Choose up to ' + max + ' people') + '</h3>' +
      '<p class="panel-sub" style="margin:0;">Best matches are at the top. Amber names are absent, paused or already serving this Sunday.</p></div>' : '') +
    (!max && !n ? '' : list.length ? '<div class="swap-list">' + list.map(function (c) {
      var id = c.member.id;
      return '<div class="pick-row">' +
        candidateHtml(c, c === best && !c.issues.length, 'data-tick-member="' + escapeHtml(id) + '" aria-pressed="' + (pick.chosen.indexOf(id) !== -1) + '"') +
        (saved.indexOf(id) !== -1 ? '<button type="button" class="link-btn" data-absent-member="' + escapeHtml(id) + '" aria-label="Mark ' + escapeHtml(c.member.name) + ' absent this Sunday">Mark absent this Sunday</button>' : '') +
      '</div>';
    }).join('') + '</div>' : '<p style="color:var(--text-muted);">No volunteers have ' + escapeHtml(role.name) + ' ticked yet.</p>') +
    '<div class="pick-foot">' +
      '<p role="status"' + (pick.full || pick.sure || n > max ? ' class="pick-full"' : '') + '>' +
        (n > max ? 'Too many people ticked. Untick ' + (n - max) + '.'
          : pick.sure ? escapeHtml(pick.sure) + ' Tap Save anyway to confirm.'
          : !max ? 'Not needed on this day'
          : pick.full ? 'All places are taken. Tap + to add a place, or untick someone.'
          : n + ' of ' + max + ' chosen') + '</p>' +
      '<div class="coord-actions"><button type="button" class="btn btn-primary" id="save-pick-btn">' + (pick.sure && n <= max ? 'Save anyway' : 'Save') + '</button>' +
      '<button type="button" class="btn btn-secondary" id="cancel-pick-btn">Cancel</button></div>' +
    '</div>';
}

// Remember the number for this day. The usual number is not saved twice.
function saveNeed(info, role, need) {
  if (typeof info.serviceIndex !== 'number') {
    (state.events || []).forEach(function (e) {
      if ('e:' + e.id !== info.serviceIndex) return;
      (e.roles || []).forEach(function (x) { if (x.roleId === role.id) x.count = need; });
    });
    return;
  }
  // The morning and evening services always need the same number (team check, 26 Dec 2026)
  state.dayCounts = state.dayCounts || {};
  SERVICES.forEach(function (_, sIdx) {
    var key = info.date + '|' + sIdx;
    var day = Object.assign({}, state.dayCounts[key]);
    if (need === role.slotsPerService) delete day[role.id]; else day[role.id] = need;
    if (Object.keys(day).length) state.dayCounts[key] = day; else delete state.dayCounts[key];
  });
}

// People who stay keep their own place; new people fill the empty ones
function savePick() {
  var pick = ui.slotPick;
  if (!pick || !state.roster || pick.chosen.length > pick.need) return;
  var info = parseSlotKey(ui.editingSlotKey);
  var cells = state.roster.cells;
  // The other service that day gets the same number. Ask first if that takes someone off it.
  var others = typeof info.serviceIndex !== 'number' ? [] : SERVICES.map(function (_, i) { return i; }).filter(function (i) { return i !== info.serviceIndex; }).map(function (i) {
    var k0 = makeSlotKey(info.date, i, info.roleId, 0);
    var people = peopleIn(placesOf(k0));
    return { key: k0, keep: people.slice(0, pick.need), off: people.slice(pick.need), label: serviceLabelFor(info.date, i) };
  });
  var losing = others.filter(function (o) { return o.off.length; });
  if (losing.length && !pick.sure) {
    pick.sure = losing.map(function (o) { return 'This also takes ' + o.off.map(function (id) { return getMemberById(id).name; }).join(', ') + ' off the ' + o.label + '.'; }).join(' ');
    renderSlotModal();
    var again = document.getElementById('save-pick-btn'); if (again) again.focus({ preventScroll: true });
    return;
  }
  var groups = [{ key: ui.editingSlotKey, people: pick.chosen }].concat(others.map(function (o) { return { key: o.key, people: o.keep }; }));
  groups.forEach(function (g) { g.old = placesOf(g.key); });
  saveNeed(info, getRoleById(info.roleId), pick.need);
  groups.forEach(function (g) { putPeople(cells, g.old, placesOf(g.key), g.people); });
  ui.copyStatus = '';
  ui.copyFallbackText = '';
  saveState();
  closeSlotModal();
  render();
}

// Put these people in a role's places after the number of places may have changed
function putPeople(cells, old, places, people) {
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
  var svcLabel = serviceLabelFor(info.date, info.serviceIndex);

  document.getElementById('modal-title').textContent = role.name;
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
    needHtml(info, role, 1) + currentHtml +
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
    pick.full = false;
    pick.sure = '';
    if (at !== -1) pick.chosen.splice(at, 1);
    else if (pick.chosen.length < pick.need) pick.chosen.push(id);
    else if (pick.need === 1) pick.chosen = [id];
    else pick.full = true;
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
  // How many people this role needs that day
  var step = function (by) {
    if (!state.roster) return;
    var info = parseSlotKey(ui.editingSlotKey);
    if (!ui.slotPick) ui.slotPick = { chosen: peopleIn(placesOf(ui.editingSlotKey)), need: 1, full: false };
    var least = typeof info.serviceIndex === 'number' ? 0 : 1;
    ui.slotPick.need = Math.max(least, Math.min(MAX_ROLE_SLOTS, ui.slotPick.need + by));
    ui.slotPick.full = false;
    ui.slotPick.sure = '';
    renderSlotModal();
    var b = document.getElementById(by > 0 ? 'need-more-btn' : 'need-less-btn');
    if (b && b.disabled) b = document.getElementById(by > 0 ? 'need-less-btn' : 'need-more-btn');
    if (b) b.focus({ preventScroll: true });
  };
  onClick('#need-less-btn', function () { step(-1); });
  onClick('#need-more-btn', function () { step(1); });
  // Sunday card: go to the People needed box and open "Add a role"
  onClick('[data-open-needs]', function () { openNeeds(true, true); });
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
