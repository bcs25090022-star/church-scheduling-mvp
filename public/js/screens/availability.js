import { clockTime, escapeHtml, formatLongDay, formatMonthTitle, formatShortSun, parseIso, timeAgo, toIsoDate } from '../core/format.js';
import { getMemberById, getRosterDates, getRosterSlotKeys, isMemberAwayOnDate, parseSlotKey } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { firstNameOf, rosterDraftChanged, slotStatus, slotWords, volData } from '../core/volunteer-data.js';
import { curLang, zhReminderText } from '../i18n/zh.js';
import { renderAvailabilityScreen } from './absences.js';
import { calendarGridHtml, moveMonth } from '../ui/calendar.js';

// ---------- coordinator: replies tab (F8) ----------
function reminderText(missing) {
  if (curLang === 'zh') return zhReminderText(missing);
  var link = window.location.origin + '/';
  return 'Hi! A reminder from the English congregation roster team. We are planning the ' + formatMonthTitle(state.month) + ' roster. ' +
    'Please open the church roster website, tap "Sign in", choose "Volunteer" and type your name. Then tap the days you are not available. It takes 30 seconds. ' +
    '\n\nThank you for serving!' +
    (missing.length ? '\n\n(Not replied yet: ' + missing.map(function (m) { return m.name; }).join(', ') + ')' : '') +
    '\n\n' + link;
}

function renderRepliesScreen(monthArg) {
  var month = monthArg || state.month;
  var replied = {};
  volData.away.forEach(function (a) { if (a.month === month) replied[a.memberId] = a; });
  var members = state.members.filter(function (m) { return !m.onBreak; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  var done = members.filter(function (m) { return replied[m.id]; });
  var missing = members.filter(function (m) { return !replied[m.id]; });
  var hasLink = {};
  volData.links.forEach(function (l) { hasLink[l.memberId] = l; });
  var pct = members.length ? Math.round(done.length / members.length * 100) : 0;
  if (!members.length) {
    return '<section class="panel"><h2 class="panel-title">Volunteer replies</h2><p class="empty-note">No members yet. Add members on the <a href="#members">Members</a> page, then send each one their link.</p></section>';
  }
  return '<section class="summary-strip summary-simple" aria-label="Replies">' +
      '<div class="sum-head"><span class="sum-big">' + done.length + ' of ' + members.length + '</span> volunteers updated their availability for ' + escapeHtml(formatMonthTitle(month)) + '</div>' +
      '<div class="sum-bar" role="progressbar" aria-label="Replies" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' +
      '<ul class="sum-todo"><li>Dates people are not available count straight away, so the <a href="#roster">Roster</a> never puts them on those days.</li></ul>' +
    '</section>' +
    '<div class="reply-cols">' +
      '<section class="panel"><h2 class="panel-title">Not replied yet (' + missing.length + ')</h2>' +
        (missing.length
          ? '<ul class="reply-list">' + missing.map(function (m) {
              return '<li><span>' + escapeHtml(m.name) + '</span></li>';
            }).join('') + '</ul>' +
            '<p class="panel-sub" style="margin-top:12px;">Send one reminder in the WhatsApp group instead of messaging each person.</p>' +
            '<button type="button" class="btn btn-primary" id="copy-reminder-btn">Copy reminder message</button>' +
            (ui.v2CopyMsg ? ' <span class="pdf-status" role="status">' + escapeHtml(ui.v2CopyMsg) + '</span>' : '') +
            '<textarea class="reminder-box" id="reminder-text" readonly aria-label="Reminder message">' + escapeHtml(reminderText(missing)) + '</textarea>'
          : '<p class="v-done">Everyone has replied.</p>') +
      '</section>' +
      '<section class="panel"><h2 class="panel-title">Replied (' + done.length + ')</h2>' +
        (done.length
          ? '<ul class="reply-list">' + done.map(function (m) {
              var d = replied[m.id].dates;
              return '<li><span>' + escapeHtml(m.name) + '<br><small>' + (d.length ? 'not available ' + d.map(formatShortSun).join(', ') : 'available every day') + '</small></span><small>' + escapeHtml(timeAgo(replied[m.id].repliedAt)) + '</small></li>';
            }).join('') + '</ul>'
          : '<p class="empty-note">No replies yet.</p>') +
      '</section>' +
    '</div>';
}

// ---------- coordinator: publish, slot status, feed (F9, F10) ----------
export function decorateRoster() {
  var r = state.roster && state.roster.month === state.month ? state.roster : null;
  if (!r || !Object.keys(r.cells).some(function (k) { return r.cells[k]; })) return;
  var keys = getRosterSlotKeys(state.month);
  var filled = keys.filter(function (k) { return r.cells[k]; });
  var ok = filled.filter(function (k) { var s = slotStatus(k); return s && s.kind === 'ok'; }).length;
  var cant = keys.filter(function (k) { var s = slotStatus(k); return s && s.kind === 'cant'; }).length;
  var pub = state.published && state.published[state.month];
  var draft = pub && rosterDraftChanged();
  // Roster page: only problems that are on the roster right now. The full feed is on Availability.
  var clashes = keys.filter(function (k) { return r.cells[k] && isMemberAwayOnDate(r.cells[k], parseSlotKey(k).date); });
  var feed = clashes.length
    ? '<h3 class="feed-title">Needs your attention (' + clashes.length + ')</h3><ul class="v-log">' + clashes.map(function (k) {
        var w = slotWords(k);
        var m = getMemberById(r.cells[k]);
        return '<li class="warn">' + escapeHtml((m ? m.name : 'Someone') + ' is not available on ' + w.date + ' (' + w.role + ', ' + w.svc + '). Tap that day and choose someone else.') + '</li>';
      }).join('') + '</ul><p class="panel-sub" style="margin:6px 0 0;">See all updates on <a href="#availability">Availability</a>.</p>'
    : '';
  var hideLink = '<button type="button" class="link-btn pub-hide" id="unpublish-btn">Hide from volunteers</button>';
  var panel = draft
    ? '<section class="panel pub-draft" aria-label="Changes not published"><div class="pub-bar"><div>' +
        '<h2 class="panel-title" style="margin:0;">Changes not published yet</h2>' +
        '<p class="panel-sub" style="margin:2px 0 0;">Volunteers still see the roster you published ' + escapeHtml(timeAgo(pub)) + '. Publish to share your changes.</p>' +
      '</div><button type="button" class="btn btn-primary" id="publish-btn">Publish changes</button></div>' + hideLink + feed + '</section>'
    : pub
    ? '<section class="panel" aria-label="Published"><div class="pub-bar"><div>' +
        '<h2 class="panel-title" style="margin:0;">Published</h2>' +
        '<p class="panel-sub" style="margin:2px 0 0;">Volunteers can see this roster.</p>' +
        '<div class="pub-stats"><span class="v-pill v-pill--ok">' + ok + ' confirmed</span>' +
        '<span class="v-pill v-pill--wait">' + (filled.length - ok) + ' not confirmed yet</span>' +
        (cant ? '<span class="v-pill v-pill--cant">' + cant + ' can\'t make it</span>' : '') + '</div>' +
      '</div></div>' + hideLink + feed + '</section>'
    : '<section class="panel" aria-label="Share with volunteers"><div class="pub-bar"><div>' +
        '<h2 class="panel-title" style="margin:0;">Ready? Share it with volunteers</h2>' +
        '<p class="panel-sub" style="margin:2px 0 0;">Serving days are shown once the roster is published.</p>' +
      '</div><button type="button" class="btn btn-primary" id="publish-btn">Publish roster</button></div>' + feed + '</section>';
  var summary = document.querySelector('#app-view .summary-anchor');
  if (summary) summary.insertAdjacentHTML('afterend', panel);
  document.querySelectorAll('#app-view .slot-btn[data-slot-key]').forEach(function (btn) {
    var key0 = btn.getAttribute('data-slot-key');
    var who = r.cells[key0];
    if (who && isMemberAwayOnDate(who, parseSlotKey(key0).date)) {
      btn.classList.add('slot-btn--away');
      var spot0 = btn.querySelector('.slot-person') || btn.querySelector('.slot-text') || btn;
      spot0.insertAdjacentHTML('afterend', '<span class="slot-v2 slot-v2--away">Not available. Find someone else</span>');
    }
    var st = slotStatus(key0);
    if (!st) return;
    var spot = btn.querySelector('.slot-person') || btn.querySelector('.slot-text') || btn;
    spot.insertAdjacentHTML('afterend', st.kind === 'ok'
      ? '<span class="slot-v2 slot-v2--ok">✓ Confirmed</span>'
      : '<span class="slot-v2 slot-v2--cant">' + escapeHtml(firstNameOf(st.by)) + ' can\'t make it</span>');
  });
}

// ---------- coordinator: personal links on the Members page (F4) ----------
export function decorateMembers() {
  var hasLink = {};
  volData.links.forEach(function (l) { hasLink[l.memberId] = l; });
  document.querySelectorAll('#app-view .member-card').forEach(function (card) {
    var del = card.querySelector('[data-edit-roles]');
    if (!del) return;
    var id = del.getAttribute('data-edit-roles');
    var l = hasLink[id];
    var actions = card.querySelector('.member-actions');
    actions.insertAdjacentHTML('afterbegin',
      '<button type="button" class="btn btn-sm btn-secondary" data-vol-link="' + escapeHtml(id) + '">' + (l ? 'Send link again' : 'Send sign-in link') + '</button>');
    if (l) {
      var badge = l.lastUsedAt ? '<span class="v-pill v-pill--ok">Link opened ✓</span>' : '<span class="v-pill v-pill--wait">Link sent, not opened yet</span>';
      card.querySelector('.member-top').insertAdjacentHTML('afterend', '<p class="link-info">' + badge + '</p>');
    }
    if (ui.linkFor === id && ui.linkErr) {
      card.insertAdjacentHTML('beforeend', '<div class="form-msg" role="alert">' + escapeHtml(ui.linkErr) + '</div>');
    }
    if (ui.linkFor === id && ui.linkText) {
      card.insertAdjacentHTML('beforeend',
        '<div class="link-box"><p><strong>Send ' + escapeHtml(getMemberById(id).name.split(' ')[0]) + ' their sign-in link</strong>. It lets them sign in without a password, so send it only to them.</p>' +
        '<div class="coord-actions"><a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(ui.linkText) + '">Send on WhatsApp</a>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="copy-link-btn">Copy message</button>' +
        '<button type="button" class="btn btn-quiet btn-sm" id="close-link-btn">Close</button>' +
        (ui.linkMsg ? '<span class="pdf-status" role="status">' + escapeHtml(ui.linkMsg) + '</span>' : '') + '</div>' +
        '<details class="link-more"><summary>Show message</summary><textarea class="reminder-box" readonly id="link-text" aria-label="Sign-in link message">' + escapeHtml(ui.linkText) + '</textarea></details>' +
        (ui.linkWasResend ? '<p class="panel-sub">The link sent earlier no longer works. Ask them to use this one.</p>' : '') + '</div>');
    }
  });
}

// ---------- coordinator: availability (Sprint 4) ----------
function feedHtml(n) {
  if (!volData.log.length) return '';
  return '<h3 class="feed-title">Latest updates</h3><ul class="v-log">' + volData.log.slice(0, n).map(function (l) {
    var warn = l.text.indexOf('⚠') === 0;
    return '<li' + (warn ? ' class="warn"' : '') + '><time>' + escapeHtml(timeAgo(l.at)) + '</time>' + escapeHtml(l.text.replace(/^⚠ /, '⚠ ')) + '</li>';
  }).join('') + '</ul>';
}

// Who is not available on each date of a month: from volunteers and from the coordinator
function unavailableByDate(month) {
  var out = {};
  var add = function (date, memberId, reason, by, at) {
    if (date.slice(0, 7) !== month) return;
    var m = getMemberById(memberId);
    if (!m) return;
    var list = out[date] = out[date] || [];
    var have = list.find(function (x) { return x.memberId === memberId; });
    if (have) { if (!have.reason && reason) have.reason = reason; return; }
    list.push({ memberId: memberId, name: m.name, reason: reason || '', by: by, at: at });
  };
  volData.away.forEach(function (a) {
    a.dates.forEach(function (d) { add(d, a.memberId, (a.reasons || {})[d], 'volunteer', a.repliedAt); });
  });
  (state.away || []).forEach(function (a) {
    var d = parseIso(a.from > month + '-01' ? a.from : month + '-01');
    var end = a.to;
    while (toIsoDate(d) <= end && toIsoDate(d).slice(0, 7) === month) {
      add(toIsoDate(d), a.memberId, a.note, 'coordinator', null);
      d.setDate(d.getDate() + 1);
    }
  });
  Object.keys(out).forEach(function (d) { out[d].sort(function (a, b) { return a.name.localeCompare(b.name); }); });
  return out;
}

function dutiesOn(memberId, date) {
  var r = state.roster;
  if (!r || !r.cells || r.month !== date.slice(0, 7)) return [];
  return Object.keys(r.cells).filter(function (k) { return k.indexOf(date + '|') === 0 && r.cells[k] === memberId; }).map(function (k) {
    var w = slotWords(k);
    return w.role + ', ' + w.svc;
  });
}

export function renderAvailabilityPage() {
  var month = ui.avMonth || state.month;
  ui.avMonth = month;
  var byDate = unavailableByDate(month);
  var dates = getRosterDates(month);
  if (!ui.avDate || ui.avDate.slice(0, 7) !== month) {
    var today = toIsoDate(new Date());
    ui.avDate = Object.keys(byDate).sort().find(function (d) { return d >= today; }) || dates.find(function (d) { return d >= today; }) || dates[0] || month + '-01';
  }
  var grid = calendarGridHtml(month, function (iso) {
    var list = byDate[iso] || [];
    var clash = list.some(function (x) { return dutiesOn(x.memberId, iso).length; });
    var svc = dates.indexOf(iso) !== -1;
    if (list.length) return { cls: clash ? 'away' : 'warn', pill: list.length + ' away', sub: clash ? 'Roster clash' : '', aria: list.length + ' not available' + (clash ? ', roster clash' : '') };
    if (svc) return { cls: 'plain', aria: 'Everyone available' };
    return null;
  }, ui.avDate, true, 'data-av-cal');
  var list = byDate[ui.avDate] || [];
  var detail = '<div class="day-panel"><h3 class="day-title">' + escapeHtml(formatLongDay(ui.avDate)) + '</h3>' +
    (list.length
      ? '<p class="panel-sub" style="margin:0;">' + list.length + (list.length === 1 ? ' person is' : ' people are') + ' not available.</p><ul class="av-list">' + list.map(function (x) {
          var duty = dutiesOn(x.memberId, ui.avDate);
          return '<li><div class="av-name">' + escapeHtml(x.name) + '</div>' +
            '<div class="av-meta">' + (x.reason ? escapeHtml(x.reason) + ' · ' : '') + (x.by === 'volunteer' ? 'Updated by them' + (x.at ? ' ' + escapeHtml(timeAgo(x.at)) : '') : 'Recorded by a coordinator') + '</div>' +
            (duty.length ? '<div class="av-duty">On the roster: ' + escapeHtml(duty.join('; ')) + '. <a href="#roster">Find someone else</a></div>' : '') +
            '</li>';
        }).join('') + '</ul>'
      : '<p class="empty-note" style="margin:0;">Everyone is available.</p>') +
    '</div>';
  var checked = volData.checkedAt ? clockTime(volData.checkedAt) : '';
  return '<section class="panel cal-panel" aria-label="Availability calendar">' +
      '<div class="cal-top">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-av-month="' + moveMonth(month, -1) + '" aria-label="Previous month">&lsaquo;</button>' +
        '<h2 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(month)) + '</h2>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-av-month="' + moveMonth(month, 1) + '" aria-label="Next month">&rsaquo;</button>' +
      '</div>' +
      '<p class="panel-sub" style="margin:0 0 8px;"><span class="live-dot" aria-hidden="true"></span>Updates by itself every 30 seconds' + (checked ? '. Last checked ' + escapeHtml(checked) : '') + '. Tap a date to see who and why.</p>' +
      grid +
      '<div class="cal-legend-row"><span class="lg-warn">Someone not available</span><span class="lg-away">Not available but on the roster</span><span class="lg-svc">Service day</span></div>' +
      detail +
    '</section>' +
    renderRepliesScreen(month) +
    renderAvailabilityScreen().replace('>Record absence dates<', '>Add for someone who told you directly<').replace('>Record absence dates<', '>Add for someone who told you directly<');
}
