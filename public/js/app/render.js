import { getRouteFromHash, state, syncNavTabs, ui } from '../core/state.js';
import { renderSyncBar, sync } from '../core/sync.js';
import { vol, volData } from '../core/volunteer-data.js';
import { decorateMembers, decorateRoster, renderAvailabilityPage } from '../screens/availability.js';
import { renderVolunteer } from '../screens/volunteer.js';
import { updateApprovalBox } from '../ui/approval-box.js';
import { updateMenu } from '../ui/menu.js';
import { renderSlotModal } from '../ui/slot-editor.js';
import { screenFor } from './router.js';

// Draws the coordinator screen for the current route (renderSignedIn and render wrap it)
function renderScreens() {
  ui.route = getRouteFromHash();
  syncNavTabs();

  var container = document.getElementById('app-view');
  if (!container) return;

  container.innerHTML = screenFor(ui.route)();

  if (ui.editingSlotKey) {
    renderSlotModal();
  }
}

function renderSignedIn() {
  if (!sync.loaded) return;
  if (document.body.classList.contains('auth-mode')) return;
  renderScreens();
  renderSyncBar();
}

// ---------- render wrapper ----------
// Draws whatever is showing: the volunteer view, the availability page or the coordinator screens
export function render() {
  document.body.classList.toggle('page-profile', !vol.active && window.location.hash === '#profile');
  if (vol.active) { renderVolunteer(); return; }
  updateMenu();
  updateApprovalBox();
  if (window.location.hash === '#replies' || window.location.hash === '#availability') {
    ui.route = 'availability';
    syncNavTabs();
    document.getElementById('app-view').innerHTML = renderAvailabilityPage();
    if (ui.editingSlotKey) renderSlotModal();
  } else {
    renderSignedIn();
    if (ui.route === 'roster') decorateRoster();
    if (ui.route === 'members') decorateMembers();
  }
  var count = document.getElementById('reply-count');
  if (count) {
    var n = volData.away.filter(function (a) { return a.month === state.month; }).length;
    count.textContent = n ? String(n) : '';
    count.hidden = !n;
  }
}
