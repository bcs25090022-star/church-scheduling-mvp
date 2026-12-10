import { initTheme } from '../ui/theme.js';

var bootView;

var bootAuth;

export function init6() {
  if (!window.location.hash) {
    window.location.hash = '#roster';
  }
  initTheme();
  bootView = document.getElementById('app-view');
  if (bootView) bootView.innerHTML = '<div class="empty-note">Loading church data…</div>';
  document.body.classList.add('auth-mode');
  bootAuth = document.getElementById('auth-view');
  if (bootAuth) bootAuth.innerHTML = '<div class="auth-wrap"><div class="empty-note">Checking your account…</div></div>';
}
