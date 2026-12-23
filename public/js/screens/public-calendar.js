import { render } from '../app/render.js';
import { auth } from '../auth/session.js';
import { api } from '../core/api.js';
import { getRoles } from '../core/rules.js';
import { escapeHtml, formatLongDay, formatMonthTitle, toIsoDate } from '../core/format.js';
import { state, ui } from '../core/state.js';
import { vol } from '../core/volunteer-data.js';
import { addEventFromForm, closeEventForm, removeEvent } from './events.js';
import { renderAuth, serviceStatus, worshipName } from './start.js';
import { calendarGridHtml, moveMonth } from '../ui/calendar.js';

// ---------- public calendar (not signed in): dates and counts, never names ----------
export var pub = { data: null, month: null, loading: false, sel: null };

export function loadPublic(month) {
  pub.loading = true;
  return api('GET', '/api/public/calendar' + (month ? '?month=' + month : '')).then(function (r) {
    pub.loading = false;
    if (r.ok) { pub.data = r.body; pub.month = r.body.month; }
    if (auth.mode === 'roster') renderAuth();
  }).catch(function () { pub.loading = false; if (auth.mode === 'roster') renderAuth(); });
}

export function publicCalendarHtml() {
  var d = pub.data;
  if (!d) return '<section class="panel"><p class="empty-note">' + (pub.loading ? 'Loading the calendar…' : 'The calendar is not set up yet.') + '</p></section>';
  if (!d.month) return '<section class="panel"><p class="empty-note">The church has not set up a roster yet.</p></section>';
  var byDate = {};
  d.days.forEach(function (x) { byDate[x.date] = x; });
  var dates = d.days.map(function (x) { return x.date; });
  if (!pub.sel || pub.sel.slice(0, 7) !== d.month) {
    var today = toIsoDate(new Date());
    pub.sel = dates.find(function (x) { return x >= today; }) || dates[0] || null;
  }
  var grid = calendarGridHtml(d.month, function (iso) {
    var day = byDate[iso];
    if (!day) return null;
    var total = 0, filled = 0;
    day.services.forEach(function (s) { total += s.total; filled += s.filled || 0; });
    var ev = day.services.filter(function (s) { return !/service$/.test(s.label); });
    var sub = ev.length ? ev[0].label.replace(/ \(.*\)$/, '') : '';
    if (!d.published) return { cls: '', sub: sub, aria: sub || 'Services' };
    return { cls: filled ? 'count' : '', pill: filled ? filled + '/' + total : '', sub: sub, aria: filled + ' of ' + total + ' roles filled' };
  }, pub.sel, true);
  var day = pub.sel && byDate[pub.sel];
  var detail = !day && pub.sel
    ? '<div class="day-panel"><h3 class="day-title">' + escapeHtml(formatLongDay(pub.sel)) + '</h3>' +
        '<p class="empty-note" style="margin:0;">No service or event on this day.</p></div>'
    : day
    ? '<div class="day-panel"><h3 class="day-title">' + escapeHtml(formatLongDay(day.date)) + '</h3><ul class="reply-list">' +
        '</ul>' + day.services.map(function (s) {
          return '<div class="pub-svc"><span class="pub-name">' + escapeHtml(worshipName(s.label)) + '</span>' + serviceStatus(s, d.published) + '</div>';
        }).join('') +
        '<p class="panel-sub" style="margin:8px 0 0;">Names are shown only to people who sign in.</p></div>'
    : '';
  return '<section class="panel cal-panel" aria-label="Church calendar">' +
      '<div class="cal-top">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-pub-month="' + moveMonth(d.month, -1) + '" aria-label="Previous month">&lsaquo;</button>' +
        '<h2 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(d.month)) + '</h2>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-pub-month="' + moveMonth(d.month, 1) + '" aria-label="Next month">&rsaquo;</button>' +
      '</div>' +
      (d.published ? '' : '<p class="panel-sub" style="margin:0 0 8px;">The roster for this month is not out yet. Once it is published, you will see which duties are filled here.</p>') +
      grid + detail +
    '</section>';
}

export function init10() {
  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;
    if ((el = t.closest('[data-pub-month]'))) { pub.sel = null; loadPublic(el.getAttribute('data-pub-month')); return; }
    if (vol.active) return;
    if ((el = t.closest('[data-av-cal]'))) { ui.avDate = el.getAttribute('data-av-cal'); render(); return; }
    if ((el = t.closest('[data-av-month]'))) { ui.avMonth = el.getAttribute('data-av-month'); ui.avDate = null; render(); return; }
    if ((el = t.closest('[data-cal-date]'))) {
      if (document.body.classList.contains('auth-mode')) { pub.sel = el.getAttribute('data-cal-date'); renderAuth(); return; }
      ui.calDate = el.getAttribute('data-cal-date');
      ui.eventFormOpen = false; ui.eventError = ''; ui.confirmEvent = null;
      render();
      var panel = document.querySelector('.day-panel');
      if (panel && window.innerWidth < 720) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if ((el = t.closest('[data-quick-service]'))) {
      var qd = el.getAttribute('data-quick-service');
      var n0 = (state.events || []).filter(function (e) { return e.date === qd; }).length;
      closeEventForm();
      ui.calDate = qd; ui.eventFormOpen = true; ui.eventKind = 'service';
      ui.eventDraft = { name: n0 ? 'Service ' + (n0 + 1) : 'Service', time: '',
        counts: getRoles().reduce(function (o, r) { o[r.id] = r.slotsPerService; return o; }, {}) };
      render();
      var qt = document.getElementById('ev-time'); if (qt) qt.focus();
      return;
    }
    if (t.closest('#open-event-btn')) { closeEventForm(); ui.eventFormOpen = true; render(); var n = document.getElementById('ev-name'); if (n) n.focus(); return; }
    if (t.closest('#cancel-event-btn')) { closeEventForm(); render(); return; }
    if ((el = t.closest('[data-edit-event]'))) {
      closeEventForm();
      ui.editEventId = el.getAttribute('data-edit-event');
      ui.eventFormOpen = true; ui.confirmEvent = null;
      render();
      var en = document.getElementById('ev-name'); if (en) en.focus();
      return;
    }
    if ((el = t.closest('[data-remove-event]'))) {
      var id = el.getAttribute('data-remove-event');
      if (ui.confirmEvent === id) removeEvent(id); else { ui.confirmEvent = id; render(); }
      return;
    }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'add-event-form') return;
    e.preventDefault();
    addEventFromForm(e.target);
  });
}
