import { auth } from '../auth/session.js';
import { loadState } from './sync.js';

export var state;

export function setState(s) { state = s; }

export var ui;

export function getRouteFromHash() {
  var hash = window.location.hash.replace('#', '');
  if (hash === 'members' || hash === 'availability' || hash === 'roster' || hash === 'profile') {
    return hash;
  }
  if (hash === 'coordinators' && auth.user && auth.user.isAdmin) {
    return hash;
  }
  return 'roster';
}

export function syncNavTabs() {
  var tabs = document.querySelectorAll('.nav-tab');
  tabs.forEach(function (tab) {
    if (tab.getAttribute('data-route') === ui.route) {
      tab.setAttribute('aria-current', 'page');
    } else {
      tab.removeAttribute('aria-current');
    }
  });
}

export function init2() {
  // Application State
  state = loadState();
  ui = {
    route: 'roster',
    justGenerated: false,
    editingSlotKey: null,
    publishEmpty: false,
    slotPick: null, // { chosen, full } while several people are being ticked for one role
    lastFocusedElement: null,
    confirmDeleteMemberId: null,
    editRolesMemberId: null,
    memberSearch: '',
    teamBox: null,
    teamConfirm: null,
    copyStatus: '',
    copyFallbackText: '',
    pdfStatus: '',
    memberFormName: '',
    memberFormRoles: [],
    memberFormServices: [],
    memberFormStage: '',
    memberFormGifts: '',
    memberFormInterests: '',
    memberFormError: '',
    awayFormMemberId: '',
    awayFormFrom: state.month + '-01',
    awayFormTo: state.month + '-01',
    awayFormNote: '',
    awayFormError: ''
  };
}
