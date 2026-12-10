import { auth } from '../auth/session.js';
import { vol } from '../core/volunteer-data.js';

// ---------- top-right menu ----------
export function updateMenu() {
  var resetBtn = document.getElementById('reset-sample-btn');
  if (resetBtn) resetBtn.hidden = !(auth.user && auth.user.isAdmin && !vol.active);
  var who = document.getElementById('menu-name');
  var isCoord = !!auth.user && !vol.active && !document.body.classList.contains('auth-mode');
  var isVol = vol.active;
  var whoName = isCoord ? auth.user.fullName : (isVol && vol.me ? vol.me.member.name : '');
  if (who) who.textContent = 'Menu';
  var whoLine = document.getElementById('menu-who');
  if (whoLine) { whoLine.hidden = !whoName; whoLine.textContent = whoName ? 'Signed in as ' + whoName : ''; }
  document.querySelectorAll('.menu-coord').forEach(function (el) { el.hidden = !isCoord; });
  var admin = document.getElementById('menu-coordinators');
  if (admin) admin.hidden = !(isCoord && auth.user.isAdmin);
  var out = document.getElementById('menu-logout');
  if (out) out.hidden = !(isCoord || isVol);
  var signedOut = !auth.user && !vol.active;
  var sb = document.getElementById('signin-btn');
  var mb = document.getElementById('menu-btn');
  if (sb) sb.hidden = !signedOut;
  if (mb) mb.hidden = signedOut;
  if (signedOut) closeMenu();
  document.body.classList.toggle('vol-limited', !!(vol.active && vol.me && vol.me.limited));
}

export function closeMenu() {
  var panel = document.getElementById('menu-panel');
  var btn = document.getElementById('menu-btn');
  if (panel) panel.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}
