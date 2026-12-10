import { ROLES } from '../core/config.js';
import { escapeHtml, formatLongDay, formatMonthTitle, formatShortSun } from '../core/format.js';
import { getRoleById, getRosterDates, getRosterSlotKeys, getServicesForDate } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { calendarGridHtml, pickCalDate } from '../ui/calendar.js';
import { fromTimeInput, toTimeInput } from '../ui/clock-picker.js';

// ---------- coordinator calendar ----------
export function coordCalendarHtml(roster) {
  var month = state.month;
  var dates = getRosterDates(month);
  var sel = pickCalDate(month, dates);
  var keys = roster ? getRosterSlotKeys(month) : [];
  var grid = calendarGridHtml(month, function (iso) {
    if (dates.indexOf(iso) === -1) return null;
    var evs = (state.events || []).filter(function (e) { return e.date === iso; });
    var sub = evs.length ? evs[0].name + (evs.length > 1 ? ' +' + (evs.length - 1) : '') : '';
    if (!roster) return { cls: '', sub: sub, aria: sub || 'Services' };
    var dayKeys = keys.filter(function (k) { return k.indexOf(iso + '|') === 0; });
    var filled = dayKeys.filter(function (k) { return roster.cells[k]; }).length;
    // No colours: a day only stands out when it is tapped. A small count shows once someone is on it.
    return { cls: filled ? 'count' : '', pill: filled ? filled + '/' + dayKeys.length : '', sub: sub, aria: filled + ' of ' + dayKeys.length + ' roles filled' + (sub ? ', ' + sub : '') };
  }, sel, true);
  return '<section class="panel cal-panel" aria-label="Roster calendar">' +
      '<div class="cal-top">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-month-step="-1" aria-label="Previous month">&lsaquo;</button>' +
        '<h2 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(month)) + '</h2>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-month-step="1" aria-label="Next month">&rsaquo;</button>' +
      '</div>' +
      grid +
      '<p class="panel-sub" style="margin:10px 0 0;">Tap a day to see its duties. Tap any other day to add a service or a special event.</p>' +
    '</section>';
}

function eventManagerHtml(date) {
  var evs = (state.events || []).filter(function (e) { return e.date === date; });
  var list = evs.map(function (e) {
    var roles = (e.roles || []).map(function (x) { var r = getRoleById(x.roleId); return r ? x.count + ' ' + r.name.toLowerCase() : ''; }).filter(Boolean).join(', ');
    var confirming = ui.confirmEvent === e.id;
    return '<li class="event-row"><div><strong>' + escapeHtml(e.name) + '</strong>' + (e.time ? ' · ' + escapeHtml(e.time) : '') +
      '<br><small>' + escapeHtml(roles || 'No roles') + '</small></div>' +
      '<span class="event-actions"><button type="button" class="btn btn-sm btn-quiet" data-edit-event="' + escapeHtml(e.id) + '">Edit</button>' +
      '<button type="button" class="btn btn-sm ' + (confirming ? 'btn-warn-solid' : 'btn-quiet') + '" data-remove-event="' + escapeHtml(e.id) + '">' + (confirming ? 'Tap again to remove' : 'Remove') + '</button></span></li>';
  }).join('');
  var editing = ui.editEventId ? evs.find(function (e) { return e.id === ui.editEventId; }) : null;
  var draft = ui.eventDraft || (editing ? { name: editing.name, time: editing.time || '', counts: (editing.roles || []).reduce(function (o, x) { o[x.roleId] = x.count; return o; }, {}) } : null);
  var roleVal = function (id) { return draft ? (draft.counts[id] || 0) : 1; };
  var draftTime = draft ? toTimeInput(draft.time) : '';
  var fieldMsg = function (f) { return ui.eventError && ui.eventErrorField === f ? '<span class="field-msg" role="alert">' + escapeHtml(ui.eventError) + '</span>' : ''; };
  var form = ui.eventFormOpen
    ? '<form id="add-event-form" class="event-form" novalidate>' +
        (editing ? '<h3 class="feed-title">Edit ' + escapeHtml(editing.name) + '</h3>' : '') +
        (!editing && ui.eventKind === 'service' ? '<h3 class="feed-title">Add a service</h3>' : '') +
        (ui.eventError && !ui.eventErrorField ? '<div class="form-msg" role="alert">' + escapeHtml(ui.eventError) + '</div>' : '') +
        '<div class="form-row">' +
          '<div class="field"><label for="ev-name">Event name</label><input id="ev-name" class="input" maxlength="50" placeholder="Christmas carol night" required value="' + escapeHtml(draft ? draft.name : '') + '">' + fieldMsg('name') + '</div>' +
          '<div class="field time-field"><label for="ev-time">Time</label><input id="ev-time" class="input time-input" readonly inputmode="none" autocomplete="off" aria-haspopup="dialog" aria-expanded="false" placeholder="Tap to choose" data-value="' + escapeHtml(draftTime) + '" value="' + escapeHtml(draftTime ? fromTimeInput(draftTime) : '') + '">' + fieldMsg('time') +
            (draft && draft.time && !toTimeInput(draft.time) ? '<span class="form-note">Saved as "' + escapeHtml(draft.time) + '". Choose the time again, with am or pm.</span>' : '') + '</div>' +
        '</div>' +
        '<fieldset class="ev-roles"><legend>How many people for each role?</legend>' +
          ROLES.map(function (r) {
            return '<label class="ev-role"><span>' + escapeHtml(r.name) + '</span><input type="number" class="input" min="0" max="10" value="' + roleVal(r.id) + '" data-ev-role="' + r.id + '"></label>';
          }).join('') +
        '</fieldset>' +
        '<div class="coord-actions"><button type="submit" class="btn btn-primary">' + (editing ? (ui.confirmTrim ? 'Save anyway' : 'Save') : (ui.eventKind === 'service' ? 'Add service' : 'Add event')) + '</button>' +
        '<button type="button" class="btn btn-secondary" id="cancel-event-btn">Cancel</button></div>' +
      '</form>'
    : '<div class="coord-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-quick-service="' + date + '">Add a service on ' + escapeHtml(formatShortSun(date)) + '</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="open-event-btn">Add a special event</button></div>' +
      '<p class="panel-sub" style="margin:6px 0 0;">A service has the same 5 duties as Sunday: Liturgist, Praise team, Scripture reader, Usher and AV booth.</p>';
  return '<div class="event-manager">' + (list ? '<h3 class="feed-title">Added on this day</h3><ul class="event-list">' + list + '</ul>' : '') + form + '</div>';
}

export function dayPanelHtml(date, cardHtml, hasRoster) {
  var services = getServicesForDate(date);
  var body;
  if (!services.length) body = '<p class="empty-note">No services on this day.</p>';
  else if (!hasRoster) body = '<p class="empty-note">Generate the roster to fill this day.</p>';
  else body = cardHtml;
  return '<section class="day-panel" aria-label="' + escapeHtml(formatLongDay(date)) + '">' +
    '<h2 class="day-title">' + escapeHtml(formatLongDay(date)) + '</h2>' + body + eventManagerHtml(date) + '</section>';
}
