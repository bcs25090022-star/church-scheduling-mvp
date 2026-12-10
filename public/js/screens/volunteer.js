import { render } from '../app/render.js';
import { auth, showAuth } from '../auth/session.js';
import { api } from '../core/api.js';
import { clockTime, escapeHtml, formatLongDay, formatMonthTitle, formatShortSun, timeAgo, toIsoDate } from '../core/format.js';
import { syncNavTabs, ui } from '../core/state.js';
import { slotWords, vol } from '../core/volunteer-data.js';
import { calendarGridHtml } from '../ui/calendar.js';
import { updateMenu } from '../ui/menu.js';

// ---------- volunteer mode ----------
export function enterVolunteer(me) {
  vol.active = true;
  vol.me = me;
  auth.user = null;
  document.body.classList.remove('auth-mode');
  document.body.classList.add('vol-mode');
  var authBox = document.getElementById('auth-view');
  if (authBox) authBox.innerHTML = '';
  if (!/^#(me|my-dates|open|team-roster)$/.test(window.location.hash)) {
    history.replaceState(null, '', window.location.pathname + '#me');
  }
  render();
}

export function loadMe() {
  vol.loading = true;
  return api('GET', '/api/v/me').then(function (r) {
    vol.loading = false;
    if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
    if (!r.ok) { vol.err = (r.body && r.body.message) || 'Could not load your roster. Try again.'; render(); return; }
    vol.me = r.body;
    render();
  }).catch(function () { vol.loading = false; vol.err = 'Could not reach the app. Check your internet connection.'; render(); });
}

export function leaveVolunteer(message) {
  vol.active = false;
  vol.me = null;
  vol.draft = null;
  vol.awayMonth = null;
  vol.savedAt = null;
  vol.range = null;
  document.body.classList.remove('vol-mode');
  document.body.classList.remove('vol-limited');
  history.replaceState(null, '', window.location.pathname);
  showAuth('welcome', message || '', !message);
}

export function volAction(path, body, okMsg, after) {
  if (vol.busy) return;
  vol.busy = true;
  vol.err = '';
  render();
  api('POST', path, body).then(function (r) {
    vol.busy = false;
    if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
    if (!r.ok) { vol.err = (r.body && r.body.message) || 'That did not work. Please try again.'; vol.msg = ''; return loadMe(); }
    vol.msg = okMsg;
    if (after) after();
    return loadMe();
  }).catch(function () { vol.busy = false; vol.err = 'Could not reach the app. Check your internet connection.'; render(); });
}

function volRoute() {
  if (vol.me && vol.me.limited) return 'my-dates';
  var h = window.location.hash.replace('#', '');
  return ['me', 'my-dates', 'open', 'team-roster'].indexOf(h) !== -1 ? h : 'me';
}

function volNotice() {
  return (vol.msg ? '<p class="v-done" role="status">' + escapeHtml(vol.msg) + '</p>' : '') +
    (vol.err ? '<div class="form-msg" role="alert">' + escapeHtml(vol.err) + '</div>' : '');
}

function renderVolHome() {
  var me = vol.me;
  var month = formatMonthTitle(me.month);
  var html = '<section class="panel"><h2 class="v-hello">Hi ' + escapeHtml(me.member.name.split(' ')[0]) + '</h2>' +
    '<p class="panel-sub" style="margin:0;">Your serving for ' + escapeHtml(month) + '.</p>' + volNotice() + '</section>';
  if (!me.published) {
    return html + '<section class="panel"><h3 class="panel-title">The ' + escapeHtml(month) + ' roster is not out yet</h3>' +
      (me.reply
        ? '<p class="v-done">You told us your away dates (' + escapeHtml(timeAgo(me.reply.repliedAt)) + '). Thank you!</p><p class="panel-sub">You can still change them until the roster is out.</p><a class="btn btn-secondary" href="#my-dates">Change my away dates</a>'
        : '<p>The coordinator is planning it now. Which days are you away? It takes 10 seconds.</p><a class="btn btn-primary" href="#my-dates">Tell us your away dates</a>') +
      '</section>';
  }
  var dis = vol.busy ? ' disabled' : '';
  var toConfirm = me.mine.filter(function (d) { return !d.confirmed; }).length;
  html += '<section class="panel"><h3 class="panel-title">My serving dates</h3>' +
    (me.mine.length
      ? '<p class="panel-sub" style="margin:0;">' + (toConfirm ? toConfirm + ' to confirm. Tap "I\'ll be there" so the coordinator knows.' : 'All confirmed. Thank you for serving!') + '</p>' +
        '<ul class="v-list">' + me.mine.map(function (d) {
          var t = slotWords(d.slotKey);
          return '<li class="v-duty' + (d.confirmed ? ' v-duty--ok' : '') + '">' +
            '<div class="v-duty-main"><div class="v-duty-date">' + escapeHtml(t.date) + ' · ' + escapeHtml(t.svc) + '</div>' +
            '<div class="v-duty-role">' + escapeHtml(t.role) + ' ' + (d.confirmed ? '<span class="v-pill v-pill--ok">Confirmed</span>' : '<span class="v-pill v-pill--wait">Please confirm</span>') + '</div></div>' +
            '<div class="v-duty-actions">' +
              (d.confirmed ? '' : '<button type="button" class="btn btn-primary btn-sm" data-v-ok="' + escapeHtml(d.slotKey) + '"' + dis + '>I\'ll be there</button>') +
              '<button type="button" class="btn btn-secondary btn-sm" data-v-cant="' + escapeHtml(d.slotKey) + '"' + dis + '>I can\'t make it</button>' +
            '</div></li>';
        }).join('') + '</ul>'
      : '<p class="empty-note">You are not on the roster this month. Want to help? See the open slots.</p>') +
    '</section>';
  html += '<section class="panel"><h3 class="panel-title">Open slots</h3>' +
    (me.open.length
      ? '<p>' + me.open.length + (me.open.length === 1 ? ' slot needs someone, and you can do it.' : ' slots need someone, and you can do them.') + '</p><a class="btn btn-secondary" href="#open">See open slots</a>'
      : '<p class="empty-note" style="margin:0;">No open slots that fit you right now.</p>') + '</section>';
  return html;
}

export function awayMonthNow() {
  var ms = vol.me.awayMonths || [];
  var cur = ms.find(function (m) { return m.month === vol.awayMonth; }) || ms[0];
  vol.awayMonth = cur ? cur.month : null;
  return cur;
}

var REASONS = ['Outstation', 'Work', 'Family', 'Not well'];

function reasonChips(attr, date, current) {
  return '<div class="reason-chips" role="group" aria-label="Quick reason">' + REASONS.map(function (r) {
    return '<button type="button" class="reason-chip" ' + attr + '="' + escapeHtml(r) + '"' + (date ? ' data-date="' + date + '"' : '') + ' aria-pressed="' + (current === r) + '">' + escapeHtml(r) + '</button>';
  }).join('') + '</div>';
}

function renderVolDates() {
  var me = vol.me;
  var am = awayMonthNow();
  if (!am) return '<section class="panel"><p class="empty-note">Nothing to show yet.</p></section>';
  var today = toIsoDate(new Date());
  var grid = calendarGridHtml(am.month, function (iso) {
    var away = am.away.indexOf(iso) !== -1 || am.coordAway.indexOf(iso) !== -1;
    var serving = am.serving[iso];
    var svc = am.services[iso];
    var past = iso < today;
    if (away) return { cls: 'away', pill: 'Away', sub: serving ? 'On roster' : (svc || ''), aria: 'Not available' + (serving ? ', you are on the roster' : ''), disabled: past };
    if (serving) return { cls: 'serve', pill: 'Serving', sub: svc || '', aria: 'You serve: ' + serving, disabled: past };
    if (svc) return { cls: 'plain', sub: svc, aria: svc, disabled: past };
    return past ? { cls: '', disabled: true } : null;
  }, null, true, 'data-v-cal');
  var ms = me.awayMonths || [];
  var mi = ms.findIndex(function (m) { return m.month === am.month; });
  var prevM = mi > 0 ? ms[mi - 1].month : '';
  var nextM = mi < ms.length - 1 ? ms[mi + 1].month : '';
  var switcher = '<div class="cal-top v-month-nav">' +
      '<button type="button" class="btn btn-secondary btn-sm"' + (prevM ? ' data-v-month="' + prevM + '"' : ' disabled') + ' aria-label="Previous month">&lsaquo;</button>' +
      '<h3 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(am.month)) + '</h3>' +
      '<button type="button" class="btn btn-secondary btn-sm"' + (nextM ? ' data-v-month="' + nextM + '"' : ' disabled') + ' aria-label="Next month">&rsaquo;</button>' +
    '</div>';
  var saved = vol.busy
    ? '<p class="saved-line busy" role="status">Saving…</p>'
    : (vol.savedAt ? '<p class="saved-line" role="status">✓ Saved at ' + escapeHtml(clockTime(vol.savedAt)) + '</p>'
      : (am.repliedAt ? '<p class="saved-line" role="status">Last updated ' + escapeHtml(timeAgo(am.repliedAt)) + '</p>' : '<p class="saved-line" role="status"></p>'));
  var dis = vol.busy ? ' disabled' : '';
  var rows = am.away.concat(am.coordAway.filter(function (d) { return am.away.indexOf(d) === -1; })).sort().map(function (d) {
    var byCoord = am.away.indexOf(d) === -1;
    var reason = (am.reasons || {})[d] || '';
    var past = d < today;
    // Saved days are plain rows; Edit opens the reason form. Red is only used on the calendar.
    var editing = !byCoord && !past && vol.editReason === d;
    return '<li><div class="ar-top"><span>' + escapeHtml(formatLongDay(d)) + (reason && !editing ? ' <span class="ar-why">· ' + escapeHtml(reason) + '</span>' : '') + '</span>' +
        (byCoord ? '<small>Recorded by the coordinator</small>' : (past ? '<small>Passed</small>' :
          '<span class="ar-btns">' + (editing ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-v-edit-reason="' + d + '"' + dis + '>Edit</button>') +
          '<button type="button" class="btn btn-secondary btn-sm" data-v-undo="' + d + '"' + dis + '>I can serve</button></span>')) + '</div>' +
      (am.serving[d] && !past ? '<div class="ar-note">You are on the roster: ' + escapeHtml(am.serving[d]) + '. The coordinator has been told.</div>' : '') +
      (!editing ? '' : reasonChips('data-v-reason-pick', d, reason) +
        '<div class="ar-reason"><input class="input" maxlength="60" data-v-reason="' + d + '" value="' + escapeHtml(reason) + '" placeholder="Or type a reason (optional)" aria-label="Reason for ' + escapeHtml(formatLongDay(d)) + '">' +
        '<button type="button" class="btn btn-primary btn-sm" data-v-reason-save="' + d + '"' + dis + '>Save</button></div>') +
      '</li>';
  }).join('');
  var months = me.awayMonths || [];
  var minD = today;
  var maxD = months.length ? (function (m) { var p = m.split('-').map(Number); return toIsoDate(new Date(p[0], p[1], 0)); })(months[months.length - 1].month) : today;
  var r = vol.range || {};
  var rangeForm = '<section class="panel"><h2 class="panel-title">Away for several days?</h2>' +
    '<p class="panel-sub" style="margin:0;">For example a holiday. Choose the first and last day.</p>' +
    '<form id="v-range-form" class="range-form" novalidate>' +
      '<div class="field"><label for="v-from">From</label><input id="v-from" type="date" class="input" min="' + minD + '" max="' + maxD + '" value="' + escapeHtml(r.from || '') + '" required></div>' +
      '<div class="field"><label for="v-to">To</label><input id="v-to" type="date" class="input" min="' + minD + '" max="' + maxD + '" value="' + escapeHtml(r.to || '') + '" required></div>' +
      '<div class="field full"><span style="font-weight:700;">Reason (optional)</span>' + reasonChips('data-v-range-reason', '', r.reason || '') + '</div>' +
      '<div class="full"><button type="submit" class="btn btn-primary"' + dis + '>Mark these days not available</button></div>' +
    '</form></section>';
  var top = '<section class="panel"><div class="v-topline"><h2 class="v-hello">Hi ' + escapeHtml(me.member.name.split(' ')[0]) + '</h2>' +
      (me.limited ? '<span>Not you? <button type="button" class="btn btn-secondary btn-sm" id="v-logout">Log out</button></span>' : '') + '</div></section>';
  var sv = am.servingList || [];
  var servingPanel = '<section class="panel"><h2 class="panel-title">My serving days</h2>' +
    '<p class="panel-sub" style="margin:0;">' + escapeHtml(formatMonthTitle(am.month)) + '</p>' +
    (sv.length
      ? '<ul class="my-serving">' + sv.map(function (x) {
          return '<li><span>' + escapeHtml(formatShortSun(x.date)) + '</span><span class="ms-sep"> · </span><span>' + escapeHtml(x.svc) + '</span><span class="ms-sep"> · </span><span>' + escapeHtml(x.role) + '</span></li>';
        }).join('') + '</ul>'
      : '<p class="empty-note">' + (am.published ? 'No duties this month yet.' : 'No duties this month yet. The roster is not out yet.') + '</p>') +
    '</section>';
  return (me.limited ? top : '') + servingPanel + '<section class="panel cal-panel"><h2 class="panel-title">My availability</h2>' + switcher +
      '<p class="panel-sub">Tap a date you are <strong>not available</strong>. Tap it again to undo. It saves straight away.</p>' +
      volNotice() + grid +
      '<div class="cal-legend-row"><span class="lg-away">Not available</span><span class="lg-serve">You serve</span><span class="lg-svc">Service or event</span></div>' +
      saved +
    '</section>' +
    '<section class="panel"><h2 class="panel-title">Not available in ' + escapeHtml(formatMonthTitle(am.month)) + ' (' + (am.away.length + am.coordAway.filter(function (d) { return am.away.indexOf(d) === -1; }).length) + ')</h2>' +
      (rows ? '<ul class="away-rows">' + rows + '</ul>'
        : '<p class="empty-note">None. You are available every day this month.</p>' +
          (am.repliedAt ? '' : '<button type="button" class="btn btn-primary" id="v-all-free" style="margin-top:10px;"' + dis + '>I\'m available every day this month</button>')) +
    '</section>' + rangeForm;
}

export function volSaveDay(date, away, reason) {
  if (vol.busy) return;
  var am = awayMonthNow();
  // show it straight away, then save
  if (away && am.away.indexOf(date) === -1) am.away.push(date);
  if (!away) am.away = am.away.filter(function (d) { return d !== date; });
  vol.busy = true; vol.err = ''; vol.msg = '';
  render();
  api('POST', '/api/v/day', { date: date, away: away, reason: reason || '' }).then(function (r) {
    vol.busy = false;
    if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
    if (!r.ok) { vol.err = (r.body && r.body.message) || 'Not saved. Please try again.'; return loadMe(); }
    vol.savedAt = r.body.savedAt;
    var day = formatLongDay(date);
    vol.msg = !away ? 'Saved: you can serve on ' + day + '.'
      : (r.body.rostered ? 'Saved. You are on the roster that day, so the coordinator will be told.' : 'Saved: not available on ' + day + '.');
    return loadMe();
  }).catch(function () { vol.busy = false; vol.err = 'Not saved. Check your internet connection and try again.'; loadMe(); });
}

function renderVolOpen() {
  var me = vol.me;
  if (!me.published) return '<section class="panel"><h2 class="panel-title">Open slots</h2><p class="empty-note">The roster is not out yet.</p></section>';
  var row = function (k, canTake) {
    var t = slotWords(k);
    return '<li class="v-duty' + (canTake ? '' : ' v-duty--cant') + '"><div class="v-duty-main"><div class="v-duty-date">' + escapeHtml(t.date) + ' · ' + escapeHtml(t.svc) + '</div>' +
      '<div class="v-duty-role">' + escapeHtml(t.role) + '</div></div>' +
      (canTake ? '<div class="v-duty-actions"><button type="button" class="btn btn-primary btn-sm" data-v-take="' + escapeHtml(k) + '"' + (vol.busy ? ' disabled' : '') + '>I\'ll take it</button></div>' : '') + '</li>';
  };
  return '<section class="panel"><h2 class="panel-title">Open slots you can take</h2>' +
    '<p class="panel-sub">Only roles you serve in, on Sundays you are free, and within the monthly limit of ' + me.cap + '.</p>' + volNotice() +
    (me.open.length ? '<ul class="v-list">' + me.open.map(function (k) { return row(k, true); }).join('') + '</ul>' : '<p class="empty-note">Nothing that fits you right now.</p>') +
    '</section>' +
    (me.otherOpen.length
      ? '<section class="panel"><h3 class="panel-title">Other open slots</h3><p class="panel-sub">These need someone with a different role. Know someone? Tell them.</p><ul class="v-list">' +
        me.otherOpen.map(function (k) { return row(k, false); }).join('') + '</ul></section>'
      : '');
}

function renderVolRoster() {
  var me = vol.me;
  if (!me.published) return '<section class="panel"><h2 class="panel-title">Roster</h2><p class="empty-note">The roster for ' + escapeHtml(formatMonthTitle(me.month)) + ' is not out yet.</p></section>';
  var groups = [];
  me.roster.forEach(function (r) {
    var info = me.info[r.slotKey] || {};
    var g = groups[groups.length - 1];
    if (!g || g.iso !== info.iso) { g = { iso: info.iso, date: info.date, svcs: [] }; groups.push(g); }
    var sv = g.svcs[g.svcs.length - 1];
    if (!sv || sv.sid !== info.sid) { sv = { sid: info.sid, label: info.svc, rows: [] }; g.svcs.push(sv); }
    sv.rows.push('<div class="v-roster-row' + (r.me ? ' me' : '') + '"><span>' + escapeHtml(info.role || '') + '</span>' +
      (r.name ? '<span>' + escapeHtml(r.name) + '</span>' : '<span class="tbc">Needs someone</span>') + '</div>');
  });
  var days = groups.map(function (g) {
    return '<div class="v-roster-day"><h3>' + escapeHtml(g.date) + '</h3>' + g.svcs.map(function (sv) {
      return '<div class="v-roster-svc"><h4>' + escapeHtml(sv.label) + '</h4>' + sv.rows.join('') + '</div>';
    }).join('') + '</div>';
  }).join('');
  return '<section class="panel"><h2 class="panel-title">Full roster · ' + escapeHtml(formatMonthTitle(me.month)) + '</h2>' +
    '<p class="panel-sub">Your name is highlighted. This page always shows the latest version.</p>' + days + '</section>';
}

export function renderVolunteer() {
  var route = volRoute();
  ui.route = route;
  syncNavTabs();
  updateMenu();
  var n = vol.me && vol.me.published ? vol.me.open.length : 0;
  var badge = document.getElementById('v-open-count');
  if (badge) { badge.textContent = n; badge.hidden = n === 0; }
  var c = document.getElementById('app-view');
  if (!vol.me) { c.innerHTML = '<div class="empty-note">Loading…</div>'; return; }
  if (route === 'my-dates') c.innerHTML = renderVolDates();
  else if (route === 'open') c.innerHTML = renderVolOpen();
  else if (route === 'team-roster') c.innerHTML = renderVolRoster();
  else c.innerHTML = renderVolHome();
}
