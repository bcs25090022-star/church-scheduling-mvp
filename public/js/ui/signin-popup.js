import { render } from '../app/render.js';
import { showAuth } from '../auth/session.js';
import { api } from '../core/api.js';
import { escapeHtml } from '../core/format.js';
import { vol } from '../core/volunteer-data.js';
import { enterVolunteer, leaveVolunteer, loadMe, volSaveDay } from '../screens/volunteer.js';
import { closeMenu } from './menu.js';

// =====================================================================
// Sprint 3: Sign in / Sign up pop-up (top right)
// =====================================================================
export var signin = { step: 'choose', busy: false, err: '' };

export function openSignin() {
  signin.step = 'choose'; signin.err = ''; signin.busy = false;
  closeMenu();
  document.getElementById('signin-modal').classList.remove('hidden');
  renderSignin();
  var first = document.querySelector('#signin-body button, #signin-body input');
  if (first) first.focus();
}

function closeSignin() {
  document.getElementById('signin-modal').classList.add('hidden');
  var b = document.getElementById('signin-btn');
  if (b && !b.hidden) b.focus();
}

export function renderSignin() {
  var title = document.getElementById('signin-title');
  var sub = document.getElementById('signin-sub');
  var body = document.getElementById('signin-body');
  var back = '<button type="button" class="link-btn signin-back" data-signin-step="choose">&lsaquo; Back</button>';
  if (signin.step === 'coord') {
    title.textContent = 'Coordinator';
    sub.textContent = 'Plan the roster, members and absence dates.';
    body.innerHTML = '<div class="signin-actions">' +
      '<button type="button" class="btn btn-primary" data-signin-auth="login">Log in</button>' +
      '<button type="button" class="btn btn-secondary" data-signin-auth="signup">New coordinator? Create an account</button>' +
      back + '</div>';
  } else if (signin.step === 'vol') {
    title.textContent = 'Volunteer';
    sub.textContent = 'Tell us the days you are away. No password needed.';
    body.innerHTML = '<form id="vol-name-form" class="auth-form" novalidate>' +
      (signin.err ? '<div class="form-msg" role="alert">' + escapeHtml(signin.err) + '</div>' : '') +
      '<div class="field"><label for="vol-name">Your name</label>' +
      '<input id="vol-name" name="name" class="input" autocomplete="name" maxlength="80" placeholder="e.g. Mary Tan" required></div>' +
      '<p class="form-note">Type it the way your coordinator saved it.</p>' +
      '<button type="submit" class="btn btn-primary"' + (signin.busy ? ' disabled' : '') + '>' + (signin.busy ? 'Checking…' : 'Continue') + '</button>' +
      back + '</form>';
  } else {
    title.textContent = 'Sign in';
    sub.textContent = 'Who are you?';
    body.innerHTML = '<div class="signin-choices">' +
      '<button type="button" class="signin-choice" data-signin-step="coord"><b>Coordinator</b><span>Log in or create an account to plan the roster.</span></button>' +
      '<button type="button" class="signin-choice" data-signin-step="vol"><b>Volunteer</b><span>Enter the days you are not available.</span></button>' +
      '</div>';
  }
}

export function init11() {
  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;
    if (t.closest('#signin-btn')) { openSignin(); return; }
    if (t.closest('#vol-signin-link')) {
      openSignin(); signin.step = 'vol'; renderSignin();
      var vf = document.querySelector('#signin-body input'); if (vf) vf.focus();
      return;
    }
    if (t.closest('#signin-close') || t.id === 'signin-modal') { closeSignin(); return; }
    if ((el = t.closest('[data-signin-step]'))) {
      signin.step = el.getAttribute('data-signin-step'); signin.err = '';
      renderSignin();
      var f = document.querySelector('#signin-body input, #signin-body button');
      if (f) f.focus();
      return;
    }
    if ((el = t.closest('[data-signin-auth]'))) {
      closeSignin();
      showAuth(el.getAttribute('data-signin-auth'));
      return;
    }
  });
  document.addEventListener('keydown', function (e) {
    // In sign-up and password forms, Enter moves to the next box. Only the last box sends the form.
    if (e.key === 'Enter' && e.target.matches && e.target.matches('#signup-form input, #change-form input, #password-form input:not(#pw-current), #profile-form input, #login-form input, #reset-form input, #add-event-form input, #add-member-form input, #add-away-form input')) {
      var boxes = Array.prototype.slice.call(e.target.form.querySelectorAll('input:not([type=hidden]):not([disabled]), select'));
      var i = boxes.indexOf(e.target);
      if (i !== -1 && i < boxes.length - 1) {
        e.preventDefault();
        boxes[i + 1].focus();
        return;
      }
    }
    if (e.key === 'Escape' && !document.getElementById('signin-modal').classList.contains('hidden')) closeSignin();
    if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-v-reason]')) {
      e.preventDefault(); vol.editReason = null;
      volSaveDay(e.target.getAttribute('data-v-reason'), true, e.target.value);
    }
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'v-from' || e.target.id === 'v-to') {
      vol.range = vol.range || {};
      vol.range[e.target.id === 'v-from' ? 'from' : 'to'] = e.target.value;
    }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'v-range-form') return;
    e.preventDefault();
    if (vol.busy) return;
    var from = document.getElementById('v-from').value;
    var to = document.getElementById('v-to').value || from;
    vol.range = vol.range || {};
    vol.range.from = from; vol.range.to = to;
    if (!from) { vol.msg = ''; vol.err = 'Choose the first day you are away.'; render(); return; }
    vol.busy = true; vol.err = ''; vol.msg = '';
    render();
    api('POST', '/api/v/range', { from: from, to: to, reason: vol.range.reason || '' }).then(function (r) {
      vol.busy = false;
      if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
      if (!r.ok) { vol.err = (r.body && r.body.message) || 'Not saved. Please try again.'; render(); return; }
      vol.savedAt = r.body.savedAt;
      vol.msg = 'Saved: ' + r.body.days + (r.body.days === 1 ? ' day' : ' days') + ' not available.' + (r.body.rostered ? ' You were on the roster in that time, so the coordinator will be told.' : '');
      vol.awayMonth = from.slice(0, 7);
      vol.range = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return loadMe();
    }).catch(function () { vol.busy = false; vol.err = 'Not saved. Check your internet connection and try again.'; render(); });
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'vol-name-form') return;
    e.preventDefault();
    if (signin.busy) return;
    var name = e.target.name.value.trim();
    if (!name) { signin.err = 'Please type your name.'; renderSignin(); return; }
    signin.busy = true; signin.err = '';
    renderSignin();
    api('POST', '/api/v/signin-name', { name: name }).then(function (r) {
      if (!r.ok) {
        signin.busy = false;
        signin.err = (r.body && r.body.message) || 'That did not work. Please try again.';
        renderSignin();
        var i = document.getElementById('vol-name'); if (i) { i.value = name; i.focus(); }
        return;
      }
      return api('GET', '/api/v/me').then(function (me) {
        signin.busy = false;
        if (!me.ok) { signin.err = (me.body && me.body.message) || 'Could not open your page.'; renderSignin(); return; }
        closeSignin();
        history.replaceState(null, '', window.location.pathname + '#my-dates');
        enterVolunteer(me.body);
      });
    }).catch(function () { signin.busy = false; signin.err = 'Could not reach the app. Check your internet connection.'; renderSignin(); });
  });
}
