import { auth, authLost, msgHtml, readServices, resetAppData, routeForUser, serviceChecks, showAuth } from './session.js';
import { api } from '../core/api.js';
import { escapeHtml } from '../core/format.js';
import { volData } from '../core/volunteer-data.js';
import { renderAuth } from '../screens/start.js';

// The log in, sign up, forgot password ... pages (renderAuth wraps it)
export function renderAuthForms() {
  var box = document.getElementById('auth-view');
  if (!box) return;
  var m = auth.mode;
  var html = '';
  var busy = auth.busy ? ' disabled' : '';

  if (m === 'login') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Log in</h2>' +
        '<p class="panel-sub">For church coordinators who plan the roster.</p>' +
        '<form id="login-form" class="auth-form" novalidate>' +
          msgHtml(auth.message, auth.messageOk) +
          (auth.signupHint ? '<p class="form-note signup-hint" style="margin:-4px 0 4px;">New here? <button type="button" class="link-btn" data-auth-mode="signup">Sign up first</button></p>' : '') +
          '<div class="field"><label for="login-email">Email</label><input id="login-email" name="email" type="email" class="input" autocomplete="email" required></div>' +
          '<div class="field"><label for="login-password">Password</label><input id="login-password" name="password" type="password" class="input" autocomplete="current-password" required></div>' +
          '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Logging in…' : 'Log in') + '</button>' +
          '<p class="form-note"><button type="button" class="link-btn" data-auth-mode="forgot">Forgot password?</button></p>' +
        '</form>' +
      '</section>' +
      '<p class="auth-switch">New coordinator?<button type="button" class="link-btn" data-auth-mode="signup">Create an account</button></p>';
  } else if (m === 'signup') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Create a coordinator account</h2>' +
        '<p class="panel-sub">For church coordinators who plan the roster.</p>' +
        '<form id="signup-form" class="auth-form" novalidate>' +
          '<div class="field"><label for="su-name">Full name</label><input id="su-name" name="fullName" class="input" autocomplete="name" maxlength="80" required></div>' +
          '<div class="field"><label for="su-email">Email</label><input id="su-email" name="email" type="email" class="input" autocomplete="email" maxlength="120" value="' + escapeHtml(auth.noAccount ? auth.forgotEmail : '') + '" required></div>' +
          '<div class="field"><label for="su-phone">Phone (WhatsApp)</label><input id="su-phone" name="phone" type="tel" class="input" autocomplete="tel" maxlength="20" placeholder="e.g. 012-345 6789" required></div>' +
          '<div class="field"><label for="su-role">Your role in church</label><input id="su-role" name="churchRole" class="input" maxlength="40" placeholder="e.g. Church helper, Worship coordinator" required></div>' +
          '<div class="field"><span style="font-weight:700;">Services you usually help plan</span>' + serviceChecks('su', [0, 1]) + '</div>' +
          '<div class="field"><label for="su-password">Password</label><input id="su-password" name="password" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
          '<div class="field"><label for="su-password2">Confirm password</label><input id="su-password2" name="password2" type="password" class="input" autocomplete="new-password" required></div>' +
          msgHtml(auth.message, auth.messageOk) +
          (/already exists/.test(auth.message || '') ? '<p class="form-note" style="margin:0;"><button type="button" class="link-btn" data-auth-mode="login">Log in with this email</button></p>' : '') +
          '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Creating account…' : 'Create account') + '</button>' +
          '<p class="form-note">We keep your name, email and phone only to run the church roster.</p>' +
        '</form>' +
      '</section>' +
      '<p class="auth-switch">Already have an account?<button type="button" class="link-btn" data-auth-mode="login">Log in</button></p>';
  } else if (m === 'waiting') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Waiting for approval</h2>' +
        msgHtml(auth.message, auth.messageOk) +
        '<p>Thanks, <strong>' + escapeHtml(auth.user ? auth.user.fullName : '') + '</strong>. Your account is made.</p>' +
        '<p>Before you can see the roster, another coordinator needs to approve you. Ask them to open <strong>Coordinators</strong> and tap <strong>Approve</strong>.</p>' +
        '<div class="coord-actions" style="margin-top:14px;">' +
          '<button type="button" class="btn btn-primary" id="auth-recheck-btn"' + busy + '>I have been approved</button>' +
          '<button type="button" class="btn btn-secondary" id="logout-btn">Log out</button>' +
        '</div>' +
      '</section>';
  } else if (m === 'forgot' && auth.emailReset) {
    // Keep the email already typed on the log in page
    var typed = document.getElementById('login-email');
    if (typed && typed.value) auth.forgotEmail = typed.value.trim();
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Forgot password</h2>' +
        '<p class="panel-sub">Type the email you log in with. We will send you a link to choose a new password.</p>' +
        '<form id="forgot-mail-form" class="auth-form" novalidate>' +
          msgHtml(auth.message, auth.messageOk) +
          (auth.noAccount ? '<button type="button" class="btn btn-primary" data-auth-mode="signup">Create an account</button>' : '') +
          '<div class="field"><label for="fm-email">Email</label><input id="fm-email" name="email" type="email" class="input" autocomplete="email" maxlength="120" value="' + escapeHtml(auth.forgotEmail) + '" required></div>' +
          '<button type="submit" class="btn ' + (auth.noAccount ? 'btn-secondary' : 'btn-primary') + '"' + busy + '>' + (auth.busy ? 'Sending…' : 'Email me a reset link') + '</button>' +
        '</form>' +
      '</section>' +
      '<button type="button" class="btn btn-secondary back-box" data-auth-mode="login">Back</button>';
  } else if (m === 'forgot-sent') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Check your email</h2>' +
        '<p><strong>' + escapeHtml(auth.forgotEmail) + '</strong></p>' +
        '<p>We have sent you a link. Open the email and tap the link to choose a new password.</p>' +
        '<p class="panel-sub">Nothing there? Look in Spam, and check that the email above is spelled correctly. The link works once, for 30 minutes.</p>' +
        '<button type="button" class="btn btn-secondary" data-auth-mode="forgot" style="margin-top:10px;">Send it again</button>' +
      '</section>' +
      '<button type="button" class="btn btn-secondary back-box" data-auth-mode="login">Back to log in</button>';
  } else if (m === 'reset') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Choose a new password</h2>' +
        '<form id="reset-form" class="auth-form" novalidate>' +
          msgHtml(auth.message, auth.messageOk) +
          '<div class="field"><label for="rs-new">New password</label><input id="rs-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
          '<div class="field"><label for="rs-new2">Confirm new password</label><input id="rs-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" required></div>' +
          '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Saving…' : 'Save new password') + '</button>' +
        '</form>' +
      '</section>' +
      '<button type="button" class="btn btn-secondary back-box" data-auth-mode="login">Back to log in</button>';
  } else if (m === 'forgot') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Forgot password</h2>' +
        '<p class="panel-sub">Type your email, the recovery code you saved when you made your account, and a new password.</p>' +
        '<form id="forgot-form" class="auth-form" novalidate>' +
          msgHtml(auth.message, auth.messageOk) +
          '<div class="field"><label for="fg-email">Email</label><input id="fg-email" name="email" type="email" class="input" autocomplete="email" required></div>' +
          '<div class="field"><label for="fg-code">Recovery code</label><input id="fg-code" name="code" class="input" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="e.g. K7QM-2XPA" required></div>' +
          '<div class="field"><label for="fg-new">New password</label><input id="fg-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
          '<div class="field"><label for="fg-new2">Confirm new password</label><input id="fg-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" required></div>' +
          '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Saving…' : 'Save new password') + '</button>' +
        '</form>' +
      '</section>' +
      '<button type="button" class="btn btn-secondary back-box" data-auth-mode="login">Back</button>';
  } else if (m === 'recovery-code') {
    // Shown once: after making an account, after a reset, or the first log in without a code
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Save your recovery code</h2>' +
        msgHtml(auth.message, auth.messageOk) +
        '<p>If you forget your password, you can choose a new one with this code. Save it now, for example take a screenshot. It is shown only once.</p>' +
        '<div class="temp-pw recovery-code" id="recovery-code">' + escapeHtml(auth.newCode || '') + '</div>' +
        '<p class="panel-sub">Keep it private. You can make a new code any time in My profile.</p>' +
        '<button type="button" class="btn btn-primary" id="code-saved-btn" style="margin-top:10px;">I have saved it</button>' +
      '</section>';
  } else if (m === 'change') {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Choose a new password</h2>' +
        '<p class="panel-sub">An admin reset your password. Type the temporary password they sent you, then choose your own.</p>' +
        '<form id="change-form" class="auth-form" novalidate>' +
          msgHtml(auth.message, auth.messageOk) +
          '<div class="field"><label for="ch-current">Temporary password</label><input id="ch-current" name="currentPassword" type="password" class="input" autocomplete="current-password" required></div>' +
          '<div class="field"><label for="ch-new">New password</label><input id="ch-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
          '<div class="field"><label for="ch-new2">Confirm new password</label><input id="ch-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" required></div>' +
          '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Saving…' : 'Save new password') + '</button>' +
        '</form>' +
      '</section>' +
      '<p class="auth-switch"><button type="button" class="link-btn" id="logout-btn">Log out</button></p>';
  } else {
    html =
      '<section class="panel" aria-labelledby="auth-title">' +
        '<h2 id="auth-title" class="panel-title">Cannot reach the app</h2>' +
        '<p>Check your internet connection, then try again.</p>' +
        '<div class="coord-actions" style="margin-top:14px;"><button type="button" class="btn btn-primary" id="auth-recheck-btn">Try again</button></div>' +
      '</section>';
  }
  box.innerHTML = '<div class="auth-wrap">' + html + '</div>';
}

// Forgot password by email: ask for the link
export function submitForgotMail(form) {
  auth.forgotEmail = form.email.value.trim();
  auth.noAccount = false;
  if (auth.forgotEmail.indexOf('@') < 1) { showAuth('forgot', 'Please type your email.'); return; }
  auth.busy = true; renderAuth();
  api('POST', '/api/auth/forgot', { email: auth.forgotEmail }).then(function (r) {
    auth.noAccount = r.body.error === 'no_account';
    if (r.ok) showAuth('forgot-sent');
    else showAuth('forgot', r.body.message || 'Could not send. Please try again.');
  }).catch(function () { showAuth('forgot', 'Could not reach the app. Check your internet connection.'); });
}

// The page opened by the link in the email
export function submitReset(form) {
  var pw = form.newPassword.value;
  if (pw.length < 8) { showAuth('reset', 'Password must be at least 8 characters.'); return; }
  if (pw !== form.newPassword2.value) { showAuth('reset', 'The two passwords do not match.'); return; }
  auth.busy = true; renderAuth();
  api('POST', '/api/auth/reset', { token: auth.resetToken, password: pw }).then(function (r) {
    if (r.ok) {
      auth.resetToken = '';
      auth.user = null;
      resetAppData();
      showAuth('login', 'Your new password is saved. Please log in with it.', true);
      var email = document.getElementById('login-email');
      if (email) email.value = r.body.email || '';
    } else if (r.body.error === 'bad_link') {
      showAuth('forgot', r.body.message);
    } else {
      showAuth('reset', r.body.message || 'Could not save. Please try again.');
    }
  }).catch(function () { showAuth('reset', 'Could not reach the app. Check your internet connection.'); });
}

export function submitForgot(form) {
  var data = { email: form.email.value.trim(), code: form.code.value.trim(), password: form.newPassword.value };
  var p2 = form.newPassword2.value;
  // Keep what was typed (except the passwords when they were the problem)
  var keep = function (msg, keepPw) {
    showAuth('forgot', msg);
    var f = document.getElementById('forgot-form');
    if (!f) return;
    f.email.value = data.email; f.code.value = data.code;
    if (keepPw) { f.newPassword.value = data.password; f.newPassword2.value = p2; }
  };
  if (!data.email || data.email.indexOf('@') < 1) { keep('Please type your email.', true); return; }
  if (!data.code) { keep('Please type your recovery code.', true); return; }
  if (data.password.length < 8) { keep('Password must be at least 8 characters.', false); return; }
  if (data.password !== p2) { keep('The two passwords do not match.', false); return; }
  auth.busy = true; renderAuth();
  api('POST', '/api/auth/recover', data).then(function (r) {
    if (!r.ok) { keep((r.body && r.body.message) || 'Could not save. Please try again.', true); return; }
    auth.user = r.body.user;
    resetAppData();
    showCode(r.body.recoveryCode, 'Your new password is saved and you are logged in. Your old recovery code no longer works, so save this new one.');
  }).catch(function () { keep('Could not reach the app. Check your internet connection.', true); });
}

// Show a recovery code once; "I have saved it" goes on into the app
function showCode(code, message) {
  auth.newCode = code;
  showAuth('recovery-code', message || '', true);
}

function setAuthBusy(on) {
  auth.busy = on;
  var form = document.querySelector('#auth-view form');
  var btn = form ? form.querySelector('button[type="submit"]') : null;
  if (btn) btn.disabled = on;
}

export function submitLogin(form) {
  var email = form.email.value.trim();
  var password = form.password.value;
  if (!email || !password) { auth.message = 'Please type your email and password.'; auth.messageOk = false; renderAuth(); return; }
  setAuthBusy(true);
  api('POST', '/api/auth/login', { email: email, password: password }).then(function (r) {
    auth.busy = false;
    if (r.ok) {
      auth.user = r.body.user;
      resetAppData();
      if (!auth.emailReset && !auth.user.hasRecoveryCode && !auth.user.mustChangePassword && auth.user.status === 'active') {
        // Accounts made before recovery codes: make one now and ask them to save it
        api('POST', '/api/profile/recovery-code', { currentPassword: password }).then(function (c) {
          if (c.ok) showCode(c.body.recoveryCode, 'Your account has no recovery code yet, so we made one for you.');
          else routeForUser();
        }).catch(function () { routeForUser(); });
        return;
      }
      routeForUser();
      return;
    }
    auth.message = r.body.message || 'Could not log in. Please try again.';
    auth.messageOk = false;
    // Same hint whether or not the email has an account, so emails can't be guessed
    auth.signupHint = r.body.error === 'wrong';
    renderAuth();
    var el = document.getElementById('login-email');
    if (el) el.value = email;
  }).catch(function () {
    auth.busy = false;
    auth.message = 'Could not reach the app. Check your internet connection.';
    auth.messageOk = false;
    renderAuth();
  });
}

export function submitSignup(form) {
  var data = {
    fullName: form.fullName.value.trim(),
    email: form.email.value.trim(),
    phone: form.phone.value.trim(),
    churchRole: form.churchRole.value.trim(),
    services: readServices(form, 'su'),
    password: form.password.value
  };
  var problem = '';
  if (!data.fullName) problem = 'Please type your full name.';
  else if (data.email.indexOf('@') < 1) problem = 'Please type a valid email address.';
  else if (!data.phone) problem = 'Please type your phone number.';
  else if (!data.churchRole) problem = 'Please type your role in church.';
  else if (data.password.length < 8) problem = 'Password must be at least 8 characters.';
  else if (data.password !== form.password2.value) problem = 'The two passwords are different. Please type them again.';
  var keep = function () {
    var f = document.getElementById('signup-form');
    if (!f) return;
    f.fullName.value = data.fullName;
    f.email.value = data.email;
    f.phone.value = data.phone;
    f.churchRole.value = data.churchRole;
    f.querySelectorAll('input[name="su-svc"]').forEach(function (el) { el.checked = data.services.indexOf(parseInt(el.value, 10)) > -1; });
    // Keep the passwords unless they were the problem
    if (!/password/i.test(auth.message)) { f.password.value = data.password; f.password2.value = password2; }
    // Show the message where the person can see it
    var msg = f.querySelector('.form-msg');
    if (msg) msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  var password2 = form.password2.value;
  if (problem) { auth.message = problem; auth.messageOk = false; renderAuth(); keep(); return; }
  setAuthBusy(true);
  api('POST', '/api/auth/signup', data).then(function (r) {
    auth.busy = false;
    if (r.ok) {
      auth.user = r.body.user;
      resetAppData();
      if (r.body.recoveryCode) { showCode(r.body.recoveryCode, 'Your account is made.'); return; }
      routeForUser();
      return;
    }
    auth.message = r.body.message || 'Could not create the account. Please try again.';
    auth.messageOk = false;
    renderAuth();
    keep();
  }).catch(function () {
    auth.busy = false;
    auth.message = 'Could not reach the app. Check your internet connection.';
    auth.messageOk = false;
    renderAuth();
    keep();
  });
}

export function submitForcedChange(form) {
  var cur = form.currentPassword.value;
  var next = form.newPassword.value;
  var problem = '';
  if (!cur) problem = 'Please type the temporary password.';
  else if (next.length < 8) problem = 'New password must be at least 8 characters.';
  else if (next !== form.newPassword2.value) problem = 'The two new passwords are different.';
  if (problem) { auth.message = problem; auth.messageOk = false; renderAuth(); return; }
  setAuthBusy(true);
  api('PUT', '/api/profile/password', { currentPassword: cur, newPassword: next }).then(function (r) {
    auth.busy = false;
    if (r.ok) {
      auth.user.mustChangePassword = false;
      routeForUser();
      return;
    }
    if (r.status === 401) { authLost(); return; }
    auth.message = r.body.message || 'Could not save the new password.';
    auth.messageOk = false;
    renderAuth();
  }).catch(function () {
    auth.busy = false;
    auth.message = 'Could not reach the app. Check your internet connection.';
    renderAuth();
  });
}

export function logOut() {
  api('POST', '/api/auth/logout').catch(function () {}).then(function () {
    auth.user = null;
    resetAppData();
    clearInterval(volData.timer);
    showAuth('welcome', 'You are logged out.', true);
  });
}

export function init3() {
  document.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('#code-saved-btn'))) return;
    auth.newCode = null;
    if (auth.user) auth.user.hasRecoveryCode = true;
    routeForUser();
  });
}
