import { auth, checkAuth, checkEmailReset, showAuth } from '../auth/session.js';
import { api } from '../core/api.js';
import { enterVolunteer } from '../screens/volunteer.js';

// ---------- start ----------
// The link in the reset email: /#reset=<token>
function openResetLink() {
  var m = window.location.hash.match(/^#reset=([0-9a-f]{64})$/);
  if (!m) return false;
  history.replaceState(null, '', window.location.pathname);
  auth.resetToken = m[1];
  checkEmailReset();
  showAuth('reset');
  return true;
}

export function startApp() {
  window.addEventListener('hashchange', openResetLink);
  if (openResetLink()) return;
  var m = window.location.hash.match(/^#v=([0-9a-f]{64})$/);
  if (m) {
    checkEmailReset();
    history.replaceState(null, '', window.location.pathname);
    api('POST', '/api/v/session', { token: m[1] }).then(function (r) {
      if (!r.ok) { showAuth('welcome', (r.body && r.body.message) || 'This link does not work.'); return; }
      return api('GET', '/api/v/me').then(function (me) {
        if (me.ok) enterVolunteer(me.body); else showAuth('welcome', (me.body && me.body.message) || 'Could not open your roster.');
      });
    }).catch(function () { showAuth('offline'); });
    return;
  }
  checkAuth();
}
