import { render } from '../app/render.js';
import { auth, authLost, msgHtml, readServices, serviceChecks } from '../auth/session.js';
import { api } from '../core/api.js';
import { SERVICES } from '../core/config.js';
import { escapeHtml, fmtDay, fmtWhen } from '../core/format.js';
import { ui } from '../core/state.js';
import { forgetCheckedPassword, setCurrentNote } from '../ui/password-boxes.js';

// --- My profile ---
export function renderProfileScreen() {
  var u = auth.user;
  if (!u) return '';
  var editing = !!ui.profileEdit;
  var ro = editing ? '' : ' readonly';
  var checks = serviceChecks('pf', u.services);
  if (!editing) checks = checks.replace(/<input /g, '<input disabled ');
  if (!editing) {
    var svcNames = (u.services && u.services.length ? u.services : [0, 1]).map(function (i) { return SERVICES[i] + ' service'; }).join(', ');
    var fact = function (label, val) { return '<div class="field"><span class="pf-label">' + label + '</span><span class="pf-value">' + escapeHtml(val || '–') + '</span></div>'; };
    var viewHtml =
      '<a href="#roster" class="back-link">&lsaquo; Back to roster</a>' +
      '<section class="panel" aria-labelledby="profile-heading">' +
        '<h2 id="profile-heading" class="panel-title">My profile</h2>' +
        '<div class="profile-facts">' +
          '<span>Account: <strong>Coordinator</strong></span>' +
          '<span>Joined ' + escapeHtml(fmtDay(u.createdAt)) + '</span>' +
          (u.lastLoginAt ? '<span>Last login ' + escapeHtml(fmtWhen(u.lastLoginAt)) + '</span>' : '') +
        '</div>' +
        msgHtml(auth.profileMsg && auth.profileMsg.text, auth.profileMsg && auth.profileMsg.ok) +
        '<div class="form-row pf-view">' + fact('Full name', u.fullName) + fact('Email (used to log in)', u.email) + fact('Phone (WhatsApp)', u.phone) + fact('Your role in church', u.churchRole) + '</div>' +
        '<div class="pf-view">' + fact('Services you usually help plan', svcNames) + '</div>' +
        '<div><button type="button" class="btn btn-primary" id="profile-edit-btn">Edit profile</button></div>' +
      '</section>';
    return viewHtml + passwordPanelHtml();
  }
  return '' +
    '<a href="#roster" class="back-link">&lsaquo; Back to roster</a>' +
    '<section class="panel" aria-labelledby="profile-heading">' +
      '<h2 id="profile-heading" class="panel-title">My profile</h2>' +
      '<div class="profile-facts">' +
        '<span>Account: <strong>Coordinator</strong></span>' +
        '<span>Joined ' + escapeHtml(fmtDay(u.createdAt)) + '</span>' +
        (u.lastLoginAt ? '<span>Last login ' + escapeHtml(fmtWhen(u.lastLoginAt)) + '</span>' : '') +
      '</div>' +
      '<form id="profile-form" class="auth-form profile-form" novalidate>' +
        msgHtml(auth.profileMsg && auth.profileMsg.text, auth.profileMsg && auth.profileMsg.ok) +
        '<div class="form-row">' +
          '<div class="field"><label for="pf-name">Full name</label><input id="pf-name" name="fullName" class="input" maxlength="80" value="' + escapeHtml(u.fullName) + '" required' + ro + '></div>' +
          '<div class="field"><label for="pf-email">Email (used to log in)</label><input id="pf-email" class="input" value="' + escapeHtml(u.email) + '" readonly></div>' +
          '<div class="field"><label for="pf-phone">Phone (WhatsApp)</label><input id="pf-phone" name="phone" type="tel" class="input" maxlength="20" value="' + escapeHtml(u.phone) + '" required' + ro + '></div>' +
          '<div class="field"><label for="pf-role">Your role in church</label><input id="pf-role" name="churchRole" class="input" maxlength="40" value="' + escapeHtml(u.churchRole) + '" placeholder="e.g. Church helper"' + ro + '></div>' +
        '</div>' +
        '<div class="field"><span style="font-weight:700;">Services you usually help plan</span>' + checks + '</div>' +
        (editing
          ? '<div class="coord-actions"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn btn-secondary" id="profile-cancel-btn">Cancel</button></div>'
          : '<div><button type="button" class="btn btn-primary" id="profile-edit-btn">Edit profile</button></div>') +
      '</form>' +
    '</section>' +
    passwordPanelHtml();
}

function passwordPanelHtml() {
  return '<section class="panel" aria-labelledby="password-heading">' +
      '<h2 id="password-heading" class="panel-title">Change password</h2>' +
      '<form id="password-form" class="auth-form" novalidate>' +
        msgHtml(auth.passwordMsg && auth.passwordMsg.text, auth.passwordMsg && auth.passwordMsg.ok) +
        '<div class="pw-col">' +
          '<div class="field"><label for="pw-current">Current password</label><input id="pw-current" name="currentPassword" type="password" class="input" autocomplete="current-password"><span class="pw-match" id="pw-current-note" aria-live="polite"></span><span class="form-note" id="pw-current-hint">Type your current password first. Then you can choose a new one.</span></div>' +
          '<div class="field"><label for="pw-new">New password</label><input id="pw-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" disabled><span class="form-note">At least 8 characters, different from your current one.</span></div>' +
          '<div class="field"><label for="pw-new2">Confirm new password</label><input id="pw-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" disabled></div>' +
          '<div><button type="submit" class="btn btn-secondary" disabled>Change password</button></div>' +
        '</div>' +
      '</form>' +
    '</section>' + (auth.emailReset ? '' : recoveryPanelHtml()); // codes are only for servers that cannot send email
}

function recoveryPanelHtml() {
  var code = ui.profileCode;
  var msg = auth.codeMsg;
  return '<section class="panel" aria-labelledby="code-heading">' +
      '<h2 id="code-heading" class="panel-title">Recovery code</h2>' +
      '<p class="panel-sub">If you forget your password, you can choose a new one with your recovery code. Making a new code stops the old one from working.</p>' +
      (code
        ? '<p style="margin:8px 0 4px;font-weight:700;">Your new recovery code. Save it now, for example take a screenshot. It is shown only once.</p>' +
          '<div class="temp-pw recovery-code" id="profile-recovery-code">' + escapeHtml(code) + '</div>' +
          '<div style="margin-top:10px;"><button type="button" class="btn btn-secondary btn-sm" id="profile-code-done">I have saved it</button></div>'
        : '<form id="code-form" class="auth-form" novalidate>' +
            msgHtml(msg && msg.text, msg && msg.ok) +
            '<div class="pw-col">' +
              '<div class="field"><label for="code-current">Current password</label><input id="code-current" name="currentPassword" type="password" class="input" autocomplete="current-password"></div>' +
              '<div><button type="submit" class="btn btn-secondary">Make a new recovery code</button></div>' +
            '</div>' +
          '</form>') +
    '</section>';
}

export function submitNewCode(form) {
  var cur = form.currentPassword.value;
  if (!cur) { auth.codeMsg = { text: 'Please type your current password.', ok: false }; render(); return; }
  api('POST', '/api/profile/recovery-code', { currentPassword: cur }).then(function (r) {
    if (r.status === 401) { authLost(); return; }
    if (r.ok) { ui.profileCode = r.body.recoveryCode; auth.codeMsg = null; if (auth.user) auth.user.hasRecoveryCode = true; }
    else auth.codeMsg = { text: (r.body && r.body.message) || 'Could not make a new code.', ok: false };
    render();
  }).catch(function () {
    auth.codeMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
    render();
  });
}

export function submitProfile(form) {
  var data = {
    fullName: form.fullName.value.trim(),
    phone: form.phone.value.trim(),
    churchRole: form.churchRole.value.trim(),
    services: readServices(form, 'pf')
  };
  if (!data.fullName || !data.phone || !data.churchRole) {
    auth.profileMsg = { text: 'Name, phone and church role are needed.', ok: false };
    render();
    return;
  }
  api('PUT', '/api/profile', data).then(function (r) {
    if (r.status === 401) { authLost(); return; }
    if (r.ok) {
      auth.user = r.body.user;
      ui.profileEdit = false;
      auth.profileMsg = { text: 'Profile saved.', ok: true };
    } else {
      auth.profileMsg = { text: r.body.message || 'Could not save your profile.', ok: false };
    }
    render();
  }).catch(function () {
    auth.profileMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
    render();
  });
}

export function submitPassword(form) {
  var cur = form.currentPassword.value;
  var next = form.newPassword.value;
  var problem = '';
  if (!cur) problem = 'Please type your current password.';
  else if (next.length < 8) problem = 'New password must be at least 8 characters.';
  else if (next !== form.newPassword2.value) problem = 'The two new passwords are different.';
  if (problem) { auth.passwordMsg = { text: problem, ok: false }; render(); return; }
  api('PUT', '/api/profile/password', { currentPassword: cur, newPassword: next }).then(function (r) {
    if (r.status === 401) { authLost(); return; }
    if (!r.ok && r.body && (r.body.error === 'wrong' || r.body.error === 'locked')) {
      // Show it under the Current password box, and keep what they typed
      setCurrentNote(r.body.message, false);
      var cbox = document.getElementById('pw-current');
      if (cbox) { cbox.focus(); cbox.select(); }
      return;
    }
    auth.passwordMsg = r.ok
      ? (forgetCheckedPassword(), { text: 'Password changed. Other devices were signed out.', ok: true })
      : { text: r.body.message || 'Could not change your password.', ok: false };
    render();
  }).catch(function () {
    auth.passwordMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
    render();
  });
}

export function init4() {
  document.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('#profile-code-done'))) return;
    ui.profileCode = null;
    render();
  });
}
