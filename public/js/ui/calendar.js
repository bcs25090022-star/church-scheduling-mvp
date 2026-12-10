import { escapeHtml, formatLongDay, formatMonthTitle, parseIso, toIsoDate } from '../core/format.js';
import { ui } from '../core/state.js';
import { ZH_WD, zhDates } from '../i18n/zh.js';

// =====================================================================
// Sprint 2: calendar view, special events on any day, public calendar
// =====================================================================
var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// A month grid. dayInfo(iso) -> { cls, pill, sub } or null; empty days are clickable only when allowEmpty
export function calendarGridHtml(monthStr, dayInfo, selected, allowEmpty, attr) {
  attr = attr || 'data-cal-date';
  var todayIso = toIsoDate(new Date());
  var first = parseIso(monthStr + '-01');
  var startDow = first.getDay();
  var daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  var html = (zhDates() ? ZH_WD : WEEKDAYS).map(function (d) { return '<div class="cal-h" aria-hidden="true">' + d + '</div>'; }).join('');
  for (var b = 0; b < startDow; b++) html += '<div class="cal-blank" aria-hidden="true"></div>';
  for (var d = 1; d <= daysIn; d++) {
    var iso = monthStr + '-' + String(d).padStart(2, '0');
    var info = dayInfo(iso);
    var can = (!!info || allowEmpty) && !(info && info.disabled);
    html += '<button type="button" class="cal-day' + (info && info.cls ? ' cal-day--' + info.cls : '') + (iso === selected ? ' is-selected' : '') + (iso === todayIso ? ' is-today' : '') + (info && info.disabled ? ' is-past' : '') + '"' +
      ' ' + attr + '="' + iso + '"' + (can ? '' : ' disabled') + ' aria-pressed="' + (iso === selected) + '"' +
      ' aria-label="' + escapeHtml(formatLongDay(iso) + (info && info.aria ? ', ' + info.aria : '')) + '">' +
      '<span class="cal-num">' + d + (iso === todayIso ? ' <span class="cal-today">Today</span>' : '') + '</span>' +
      (info && info.sub ? '<span class="cal-sub">' + escapeHtml(info.sub) + '</span>' : '') +
      (info && info.pill ? '<span class="cal-pill">' + escapeHtml(info.pill) + '</span>' : '') +
      '</button>';
  }
  return '<div class="cal-grid" role="group" aria-label="' + escapeHtml(formatMonthTitle(monthStr)) + '">' + html + '</div>';
}

export function pickCalDate(monthStr, dates) {
  if (ui.calDate && ui.calDate.slice(0, 7) === monthStr) return ui.calDate;
  var today = toIsoDate(new Date());
  var next = dates.find(function (d) { return d >= today; });
  ui.calDate = next || dates[0] || (monthStr + '-01');
  return ui.calDate;
}

export function moveMonth(monthStr, step) {
  var p = monthStr.split('-').map(Number);
  var dt = new Date(p[0], p[1] - 1 + step, 1);
  return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
}
