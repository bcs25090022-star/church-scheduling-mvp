import { renderAuthForms } from '../auth/forms.js';
import { auth, msgHtml, showAuth } from '../auth/session.js';
import { api } from '../core/api.js';
import { escapeHtml, formatLongDay, toIsoDate } from '../core/format.js';
import { loadPublic, pub, publicCalendarHtml } from './public-calendar.js';
import { enterVolunteer } from './volunteer.js';
import { moveMonth } from '../ui/calendar.js';
import { updateMenu } from '../ui/menu.js';
import { openSignin, renderSignin, signin } from '../ui/signin-popup.js';

// ---------- welcome page (not signed in) ----------
// The sign-in area: the welcome page with its role choice, or one of the forms
export function renderAuth() {
  updateMenu();
  if (auth.mode !== 'welcome' && auth.mode !== 'roster') {
    renderAuthForms();
    var box0 = document.getElementById('auth-view');
    var sw = box0 && box0.querySelector('.auth-switch');
    if (sw && (auth.mode === 'login' || auth.mode === 'signup')) {
      sw.insertAdjacentHTML('afterend', '<button type="button" class="btn btn-secondary back-box" data-auth-mode="welcome">Back</button>');
    }
    return;
  }
  var box = document.getElementById('auth-view');
  if (auth.mode === 'roster') {
    if (!pub.data && !pub.loading) loadPublic();
    box.innerHTML =
      '<div class="notice-banner" role="note"><b>Notice</b>Public view. Anyone can see this page. Names are shown only to people who sign in.</div>' +
      publicCalendarHtml() +
      '<button type="button" class="btn btn-secondary back-box" data-auth-mode="welcome">Back</button>';
    return;
  }
  if (!startPrev.data && !startPrev.loading) loadStartPreview();
  box.innerHTML =
    (auth.message ? '<div class="welcome-msg">' + msgHtml(auth.message, auth.messageOk) + '</div>' : '') +
    '<section class="panel" aria-labelledby="start-title">' +
      '<h2 id="start-title" class="panel-title start-title">Choose your role</h2>' +
      '<div class="role-choices">' +
        '<button type="button" class="signin-choice role-choice" data-start-role="admin"><b>Admin</b><span>Log in to plan the roster</span></button>' +
        '<button type="button" class="signin-choice role-choice" data-start-role="volunteer"><b>Volunteer</b><span>Serving opportunities and availability</span></button>' +
        '<button type="button" class="signin-choice role-choice" data-start-role="roster"><b>Worship Roster</b><span>See upcoming worship schedules</span></button>' +
      '</div>' +
      '<p class="panel-sub start-note">Only Admin needs to log in. Volunteer and Worship Roster do not.</p>' +
    '</section>' +
    startPreviewHtml();
}

// Start page: a short preview of the next day with services (public data, no names)
var startPrev = { data: null, loading: false };

function loadStartPreview() {
  var thisMonth = toIsoDate(new Date()).slice(0, 7);
  startPrev.loading = true;
  function get(month) {
    return api('GET', '/api/public/calendar?month=' + month).then(function (r) { return r.ok ? r.body : null; });
  }
  return get(thisMonth).then(function (d) {
    if (d && nextServiceDay(d)) return d;
    return get(moveMonth(thisMonth, 1)).then(function (d2) { return d2 || d; });
  }).then(function (d) {
    startPrev.loading = false;
    startPrev.data = d || { days: [] };
    if (auth.mode === 'welcome' && document.body.classList.contains('auth-mode')) renderAuth();
  }).catch(function () { startPrev.loading = false; startPrev.data = { days: [] }; });
}

function nextServiceDay(d) {
  var today = toIsoDate(new Date());
  return (d.days || []).find(function (x) { return x.date >= today && x.services && x.services.length; }) || null;
}

export function worshipName(label) {
  if (label === '7:30 am service') return '7:30 am · Morning worship';
  if (label === '5:00 pm service') return '5:00 pm · Evening worship';
  return label.replace(/ service$/, '');
}

export function serviceStatus(s, published) {
  var roles = s.roles || [];
  if (!published) return '<span class="pub-st">Being planned · ' + roles.length + (roles.length === 1 ? ' duty' : ' duties') + '</span>';
  var left = roles.filter(function (r) { return (r.filled || 0) < r.total; }).map(function (r) { return escapeHtml(r.name); });
  return left.length ? '<span class="pub-st need">Still needed: ' + left.join(', ') + '</span>' : '<span class="pub-st ok">✓ All duties filled</span>';
}

function startPreviewHtml() {
  var d = startPrev.data;
  var day = d && nextServiceDay(d);
  var body = !d
    ? '<p class="empty-note" style="margin:0;">Loading upcoming services…</p>'
    : !day
    ? '<p class="empty-note" style="margin:0;">No upcoming services yet.</p>'
    : '<p class="start-day">' + escapeHtml(formatLongDay(day.date)) + '</p>' +
      day.services.map(function (s) {
        return '<div class="pub-svc"><span class="pub-name">' + escapeHtml(worshipName(s.label)) + '</span>' + serviceStatus(s, d.published) + '</div>';
      }).join('');
  return '<section class="panel start-upcoming" aria-labelledby="upcoming-title">' +
    '<h2 id="upcoming-title" class="panel-title">Upcoming services</h2>' + body + '</section>';
}

export function volOrWelcome() {
  return api('GET', '/api/v/me').then(function (r) {
    if (r.ok) { enterVolunteer(r.body); return; }
    showAuth(auth.mode === 'signup' || auth.mode === 'login' ? auth.mode : 'welcome', auth.mode === 'welcome' ? auth.message : '');
  }).catch(function () { showAuth('offline'); });
}

export function init7() {
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-start-role]');
    if (!el) return;
    var role = el.getAttribute('data-start-role');
    if (role === 'admin') {
      showAuth('login');
      var first = document.querySelector('#auth-view input');
      if (first) first.focus();
    } else if (role === 'volunteer') {
      openSignin(); signin.step = 'vol'; renderSignin();
      var vf = document.querySelector('#signin-body input'); if (vf) vf.focus();
    } else if (role === 'roster') {
      showAuth('roster');
      window.scrollTo(0, 0);
    }
  });
}
