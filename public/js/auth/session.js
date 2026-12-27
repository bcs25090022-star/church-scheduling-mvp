import { render } from '../app/render.js';
import { api } from '../core/api.js';
import { SERVICES, createEmptyState } from '../core/config.js';
import { escapeHtml } from '../core/format.js';
import { setState, ui } from '../core/state.js';
import { loadFromServer, renderSyncBar, sync } from '../core/sync.js';
import { renderAuth, volOrWelcome } from '../screens/start.js';
import { resetApprovalBox } from '../ui/approval-box.js';
import { closeSlotModal } from '../ui/slot-editor.js';

// ---- Coordinator accounts: log in, sign up, profile, coordinators (admin) ----
export var auth = {
  user: null,
  mode: 'welcome',       // login | signup | waiting | change | offline
  message: '',
  messageOk: false,
  busy: false,
  profileMsg: null,     // { text, ok }
  passwordMsg: null,
  coordinators: null,
  activity: null,
  loadingAdmin: false,
  adminMsg: null,
  emailReset: false,    // the server can email reset links
  resetToken: '',       // from the link in the email
  forgotEmail: '',
  noAccount: false,     // the email typed in Forgot password has no account
  newCode: null,        // recovery code to show once, then forget
  confirmKey: null
};

export function servicesText(list) {
  if (!list || !list.length) return 'Not set';
  return list.map(function (i) { return SERVICES[i]; }).join(' and ');
}

export function serviceChecks(prefix, list) {
  list = list || [];
  return '<div class="check-row">' +
    '<label><input type="checkbox" name="' + prefix + '-svc" value="0"' + (list.indexOf(0) > -1 ? ' checked' : '') + '> 7:30 am service</label>' +
    '<label><input type="checkbox" name="' + prefix + '-svc" value="1"' + (list.indexOf(1) > -1 ? ' checked' : '') + '> 5:00 pm service</label>' +
    '</div>';
}

export function readServices(form, prefix) {
  var out = [];
  form.querySelectorAll('input[name="' + prefix + '-svc"]:checked').forEach(function (el) { out.push(parseInt(el.value, 10)); });
  return out;
}

export function msgHtml(text, ok) {
  if (!text) return '';
  return '<div class="form-msg' + (ok ? ' ok' : '') + '" role="' + (ok ? 'status' : 'alert') + '">' + escapeHtml(text) + '</div>';
}

// --- moving between the sign-in screens and the app ---
export function checkAuth() {
  return api('GET', '/api/auth/me').then(function (r) {
    auth.emailReset = !!r.body.emailReset;
    if (r.status === 401) {
      auth.user = null;
      return volOrWelcome();
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    auth.user = r.body.user;
    routeForUser();
  }).catch(function () {
    showAuth('offline');
  });
}

// Opened from a personal link: find out only whether reset emails are on
export function checkEmailReset() {
  api('GET', '/api/auth/me').then(function (r) { auth.emailReset = !!r.body.emailReset; }).catch(function () {});
}

export function routeForUser() {
  var u = auth.user;
  if (!u) { showAuth('login'); return; }
  if (u.status === 'pending') { showAuth('waiting'); return; }
  if (u.status === 'disabled') { auth.user = null; showAuth('login', 'Your account is turned off. Ask another coordinator to turn it back on.'); return; }
  if (u.mustChangePassword) { showAuth('change'); return; }
  enterApp();
}

export function authLost() {
  auth.user = null;
  resetAppData();
  showAuth('login', 'You have been logged out. Please log in again.');
}

export function resetAppData() {
  sync.loaded = false;
  sync.version = 0;
  sync.updatedBy = null;
  sync.updatedAt = null;
  sync.message = '';
  clearTimeout(sync.timer);
  setState(createEmptyState());
  auth.coordinators = null;
  resetApprovalBox();
  auth.activity = null;
  auth.newCode = null;
  auth.profileMsg = null;
  auth.passwordMsg = null;
  auth.adminMsg = null;
  var view = document.getElementById('app-view');
  if (view) view.innerHTML = '<div class="empty-note">Loading church data…</div>';
}

function updateNavForUser() {
  var isAdmin = !!(auth.user && auth.user.isAdmin);
  var navCoord = document.getElementById('nav-coordinators');
  if (navCoord) navCoord.hidden = !isAdmin;
}

function enterApp() {
  auth.busy = false;
  var authBox = document.getElementById('auth-view');
  if (authBox) authBox.innerHTML = '';
  document.body.classList.remove('auth-mode');
  updateNavForUser();
  if (!sync.loaded) {
    renderSyncBar();
    loadFromServer();
  } else {
    render();
  }
}

export function showAuth(mode, message, ok) {
  auth.mode = mode;
  auth.signupHint = false;
  auth.message = message || '';
  if (mode !== 'signup' && !message) auth.noAccount = false;
  auth.messageOk = !!ok;
  auth.busy = false;
  if (ui.editingSlotKey) closeSlotModal();
  document.body.classList.add('auth-mode');
  renderAuth();
}
