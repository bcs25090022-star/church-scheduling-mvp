import { render } from '../app/render.js';
import { logOut } from '../auth/forms.js';
import { auth, authLost, checkAuth, msgHtml, servicesText, showAuth } from '../auth/session.js';
import { api } from '../core/api.js';
import { escapeHtml, fmtDay, fmtWhen } from '../core/format.js';
import { ui } from '../core/state.js';
import { setWaiting } from '../ui/approval-box.js';
import { renderAuth } from './start.js';

// --- Coordinators (admins only) ---
export var ACTION_WORDS = {
  signup: 'created an account',
  login: 'logged in',
  roster_save: 'changed the roster',
  approve: 'approved',
  disable: 'turned off',
  enable: 'turned on',
  make_admin: 'made admin:',
  remove_admin: 'removed admin from',
  reset_pw: 'reset the password of',
  password_change: 'changed their password',
  profile_edit: 'updated their profile',
  clear_data: 'deleted all church data'
};

function loadAdminData() {
  if (auth.loadingAdmin) return;
  auth.loadingAdmin = true;
  Promise.all([api('GET', '/api/coordinators'), api('GET', '/api/activity')]).then(function (rs) {
    auth.loadingAdmin = false;
    if (rs[0].status === 401) { authLost(); return; }
    if (!rs[0].ok) { auth.adminMsg = { text: 'Only admins can see this page.', ok: false }; auth.coordinators = []; auth.activity = []; render(); return; }
    auth.coordinators = rs[0].body.coordinators || [];
    setWaiting(auth.coordinators);
    auth.activity = rs[1].ok ? (rs[1].body.activity || []) : [];
    if (ui.route === 'coordinators') render();
  }).catch(function () {
    auth.loadingAdmin = false;
    auth.adminMsg = { text: 'Could not load the coordinator list. Check your internet connection.', ok: false };
    auth.coordinators = [];
    auth.activity = [];
    render();
  });
}

function coordCard(c) {
  var me = auth.user && c.id === auth.user.id;
  var tags = '<span class="status-tag status-' + c.status + '">' +
    (c.status === 'pending' ? 'Waiting for approval' : c.status === 'active' ? 'Active' : 'Turned off') + '</span>' +
    '';
  var buttons = '';
  var key = function (a) { return c.id + ':' + a; };
  var confirmLabel = function (a, normal, sure) { return auth.confirmKey === key(a) ? sure : normal; };
  if (!me) {
    if (c.status === 'pending') {
      buttons += '<button type="button" class="btn btn-primary btn-sm" data-coord-action="approve" data-coord-id="' + c.id + '">Approve</button>';
      buttons += '<button type="button" class="btn btn-secondary btn-sm" data-coord-action="disable" data-coord-id="' + c.id + '">' + confirmLabel('disable', 'Reject', 'Tap again to reject') + '</button>';
    } else if (c.status === 'active') {
      buttons += '<button type="button" class="btn btn-warn btn-sm" data-coord-action="disable" data-coord-id="' + c.id + '">' + confirmLabel('disable', 'Turn off account', 'Tap again to turn off') + '</button>';
    } else {
      buttons += '<button type="button" class="btn btn-secondary btn-sm" data-coord-action="enable" data-coord-id="' + c.id + '">Turn on account</button>';
    }
  }
  return '<div class="coord-card">' +
    '<div class="coord-head"><span class="coord-name">' + escapeHtml(c.fullName) + (me ? ' (you)' : '') + '</span>' + tags + '</div>' +
    '<div class="coord-meta">' + escapeHtml(c.churchRole) + ' · ' + escapeHtml(servicesText(c.services)) + '</div>' +
    '<div class="coord-meta">' + escapeHtml(c.email) + ' · ' + escapeHtml(c.phone) + '</div>' +
    '<div class="coord-meta">' + (c.lastLoginAt ? 'Last login ' + escapeHtml(fmtWhen(c.lastLoginAt)) : 'Joined ' + escapeHtml(fmtDay(c.createdAt))) + '</div>' +
    (buttons ? '<div class="coord-actions">' + buttons + '</div>' : '') +
  '</div>';
}

export function renderCoordinatorsScreen() {
  if (!auth.coordinators) {
    loadAdminData();
    return '<div class="empty-note">Loading coordinators…</div>';
  }
  var pending = auth.coordinators.filter(function (c) { return c.status === 'pending'; });
  var others = auth.coordinators.filter(function (c) { return c.status !== 'pending'; });
  var html = '';
  if (auth.adminMsg) html += msgHtml(auth.adminMsg.text, auth.adminMsg.ok);
  // Shown only when someone is waiting, so the page stays short
  if (pending.length) html += '<section class="panel" aria-labelledby="pending-heading">' +
    '<h2 id="pending-heading" class="panel-title">Waiting for approval (' + pending.length + ')</h2>' +
    '<p class="panel-sub">Only approve people you know are helping plan the roster.</p><div class="coord-list">' + pending.map(coordCard).join('') + '</div>' +
  '</section>';
  html += '<section class="panel" aria-labelledby="coord-heading">' +
    '<h2 id="coord-heading" class="panel-title">Coordinators (' + others.length + ')</h2>' +
    '<p class="panel-sub">People who can log in and change the roster.</p>' +
    '<div class="coord-list">' + others.map(coordCard).join('') + '</div>' +
  '</section>';
  var acts = (auth.activity || []).slice(0, 20);
  html += '<section class="panel" aria-labelledby="activity-heading">' +
    '<h2 id="activity-heading" class="panel-title">Recent activity</h2>' +
    (acts.length
      ? '<ul class="activity-list">' + acts.map(function (a) {
          return '<li>' + escapeHtml(a.by || 'Someone') + ' ' + escapeHtml(ACTION_WORDS[a.action] || a.action) +
            (a.detail && ['approve', 'disable', 'enable', 'make_admin', 'remove_admin', 'reset_pw'].indexOf(a.action) > -1 ? ' ' + escapeHtml(a.detail) : '') +
            '<span class="activity-when">' + escapeHtml(fmtWhen(a.at)) + '</span></li>';
        }).join('') + '</ul>'
      : '<p class="panel-sub" style="margin:0;">Nothing yet.</p>') +
  '</section>';
  return html;
}

function runCoordAction(btn) {
  var id = btn.getAttribute('data-coord-id');
  var action = btn.getAttribute('data-coord-action');
  var key = id + ':' + action;
  if (action === 'disable' && auth.confirmKey !== key) {
    auth.confirmKey = key;
    render();
    return;
  }
  auth.confirmKey = null;
  var body = action === 'admin' ? { isAdmin: btn.getAttribute('data-make-admin') === '1' } : {};
  btn.disabled = true;
  api('POST', '/api/coordinators/' + id + '/' + action, body).then(function (r) {
    if (r.status === 401) { authLost(); return; }
    auth.adminMsg = r.ok ? null : { text: r.body.message || 'That did not work. Please try again.', ok: false };
    if (r.ok && action === 'admin' && auth.user && String(auth.user.id) === id) {
      auth.user.isAdmin = body.isAdmin;
    }
    auth.coordinators = null;
    render();
  }).catch(function () {
    auth.adminMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
    render();
  });
}

export function handleAuthClick(target) {
  var modeBtn = target.closest('[data-auth-mode]');
  if (modeBtn) {
    showAuth(modeBtn.getAttribute('data-auth-mode'));
    var first = document.querySelector('#auth-view input');
    if (first) first.focus();
    return true;
  }
  if (target.closest('#logout-btn')) { logOut(); return true; }
  if (target.closest('#auth-recheck-btn')) {
    auth.busy = true;
    renderAuth();
    checkAuth().then(function () {
      if (auth.mode === 'waiting') {
        auth.message = 'Not approved yet. Ask another coordinator to tap Approve for you.';
        auth.messageOk = false;
        renderAuth();
      }
    });
    return true;
  }
  var coordBtn = target.closest('[data-coord-action]');
  if (coordBtn) { runCoordAction(coordBtn); return true; }
  if (auth.confirmKey) { auth.confirmKey = null; if (ui.route === 'coordinators') render(); }
  return false;
}
