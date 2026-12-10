import { render } from '../app/render.js';
import { auth } from '../auth/session.js';
import { api } from '../core/api.js';
import { ui } from '../core/state.js';

// ---------- password boxes: show / hide, and live "passwords match" ----------
var CONFIRM_OF = { password2: 'password', newPassword2: 'newPassword' };

function enhancePasswords(root) {
  (root || document).querySelectorAll('input[type="password"]:not([data-pw-ready])').forEach(function (inp) {
    inp.setAttribute('data-pw-ready', '1');
    var wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    var eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'pw-eye';
    eye.textContent = 'Show';
    eye.setAttribute('aria-label', 'Show password');
    wrap.appendChild(eye);
    if (CONFIRM_OF[inp.name]) {
      var note = document.createElement('span');
      note.className = 'pw-match';
      note.setAttribute('aria-live', 'polite');
      wrap.parentNode.insertBefore(note, wrap.nextSibling);
    }
  });
}

function checkMatch(form) {
  Object.keys(CONFIRM_OF).forEach(function (n) {
    var c = form.querySelector('input[name="' + n + '"]');
    var p = form.querySelector('input[name="' + CONFIRM_OF[n] + '"]');
    if (!c || !p) return;
    var note = c.closest('.pw-wrap').nextSibling;
    if (!note || !note.classList || !note.classList.contains('pw-match')) return;
    if (!c.value) { note.textContent = ''; note.className = 'pw-match'; return; }
    var same = c.value === p.value;
    note.textContent = same ? '✓ Passwords match' : 'Passwords don\'t match yet';
    note.className = 'pw-match ' + (same ? 'ok' : 'bad');
  });
}

// ---------- Change password: check the current password as soon as it is typed ----------
export function setCurrentNote(text, ok) {
  var n = document.getElementById('pw-current-note');
  if (!n) return;
  n.textContent = text ? (ok === true ? '✓ ' + text : text) : '';
  n.className = 'pw-match' + (text && ok !== null ? (ok ? ' ok' : ' bad') : '');
  var box = document.getElementById('pw-current');
  if (box) box.setAttribute('aria-invalid', text && !ok ? 'true' : 'false');
}

var lastChecked = null;

export function forgetCheckedPassword() { lastChecked = null; }

// New password boxes stay locked until the current password is checked and correct
function setNewPwLocked(locked) {
  ['pw-new', 'pw-new2'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.disabled = locked;
    if (locked) el.value = '';
    var wrap = el.closest('.pw-wrap');
    if (wrap) wrap.classList.toggle('is-locked', locked);
  });
  var btn = document.querySelector('#password-form button[type="submit"]');
  if (btn) btn.disabled = locked;
  var hint = document.getElementById('pw-current-hint');
  if (hint) hint.hidden = !locked || !!(document.getElementById('pw-current-note') || {}).textContent;
}

function checkCurrent(goNext) {
  var box = document.getElementById('pw-current');
  if (!box) return;
  var v = box.value;
  if (!v) { setCurrentNote('Type your current password.', false); setNewPwLocked(true); return; }
  if (v === lastChecked) { if (goNext && !document.getElementById('pw-new').disabled) document.getElementById('pw-new').focus(); return; }
  lastChecked = v;
  setCurrentNote('Checking…', null);
  api('POST', '/api/profile/check-password', { currentPassword: v }).then(function (r) {
    var b2 = document.getElementById('pw-current');
    if (!b2 || b2.value !== v) return; // changed since
    if (r.ok && r.body.ok) {
      setCurrentNote('Correct', true);
      setNewPwLocked(false);
      if (goNext) document.getElementById('pw-new').focus();
    } else {
      setCurrentNote((r.body && r.body.message) || 'Could not check right now.', false);
      setNewPwLocked(true);
      lastChecked = null;
      b2.focus(); b2.select();
    }
  }).catch(function () { lastChecked = null; setCurrentNote('Could not check right now. Check your internet connection.', false); setNewPwLocked(true); });
}

export function init12() {
  document.addEventListener('click', function (e) {
    var eye = e.target.closest && e.target.closest('.pw-eye');
    if (!eye) return;
    var inp = eye.parentNode.querySelector('input');
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    eye.textContent = show ? 'Hide' : 'Show';
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    inp.focus();
  });
  document.addEventListener('input', function (e) {
    if (e.target.form && e.target.closest('.pw-wrap')) checkMatch(e.target.form);
  });
  new MutationObserver(function () { enhancePasswords(); }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('focusout', function (e) {
    if (e.target && e.target.id === 'pw-current' && e.target.value && e.target.value !== lastChecked) checkCurrent(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'pw-current') { e.preventDefault(); checkCurrent(true); }
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'pw-current') { lastChecked = null; setCurrentNote('', true); setNewPwLocked(true); }
  });
  // ---------- My profile: edit mode ----------
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#profile-edit-btn')) { ui.profileEdit = true; auth.profileMsg = null; render(); var n = document.getElementById('pf-name'); if (n) n.focus(); return; }
    if (e.target.closest && e.target.closest('#profile-cancel-btn')) { ui.profileEdit = false; auth.profileMsg = null; render(); return; }
  });
  window.addEventListener('hashchange', function () { if (window.location.hash !== '#profile') { ui.profileEdit = false; ui.profileCode = null; auth.codeMsg = null; } });
}
