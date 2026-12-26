import { checkAuth, showAuth } from '../auth/session.js';
import { api } from '../core/api.js';
import { enterVolunteer } from '../screens/volunteer.js';

// ---------- start ----------
export function startApp() {
  var m = window.location.hash.match(/^#v=([0-9a-f]{64})$/);
  if (m) {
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
