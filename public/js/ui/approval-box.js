import { auth } from '../auth/session.js';
import { api } from '../core/api.js';
import { escapeHtml } from '../core/format.js';
import { vol } from '../core/volunteer-data.js';

// ---------- "… is waiting for approval" box at the top of the coordinator pages ----------
var CHECK_MS = 60000;
var waiting = [];
var checkedAt = 0;

function isCoordinator() {
  return !!(auth.user && auth.user.isAdmin) && !vol.active && !document.body.classList.contains('auth-mode');
}

// Called with every fresh coordinator list
export function setWaiting(list) {
  checkedAt = Date.now();
  waiting = (list || []).filter(function (c) { return c.status === 'pending'; });
  draw();
}

function draw() {
  var box = document.getElementById('approval-box');
  if (!box) return;
  // The Coordinators page already lists them, with the Approve buttons
  var show = isCoordinator() && waiting.length > 0 && window.location.hash !== '#coordinators';
  box.hidden = !show;
  var html = !show ? '' :
    '<p>' + (waiting.length === 1
      ? '<strong>' + escapeHtml(waiting[0].fullName) + '</strong> <span>is waiting for approval.</span>'
      : '<strong>' + waiting.length + ' people are waiting for approval.</strong>') + '</p>' +
    '<a href="#coordinators" class="btn btn-primary btn-sm">Review</a>';
  if (box.getAttribute('data-shown') === html) return; // unchanged: screen readers are not told again
  box.setAttribute('data-shown', html);
  box.innerHTML = html;
}

// After logging in or out: forget the old list and check again
export function resetApprovalBox() {
  waiting = [];
  checkedAt = 0;
}

export function updateApprovalBox() {
  var id = auth.user ? auth.user.id : null;
  draw();
  if (!isCoordinator() || Date.now() - checkedAt < CHECK_MS) return;
  checkedAt = Date.now();
  api('GET', '/api/coordinators').then(function (r) {
    if (r.ok && auth.user && auth.user.id === id) setWaiting(r.body.coordinators);
  }).catch(function () { /* try again at the next check */ });
}

export function init14() {
  setInterval(function () { if (!document.hidden) updateApprovalBox(); }, CHECK_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) updateApprovalBox(); });
}
