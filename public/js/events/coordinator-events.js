import { handleClick, onClick, onClickWhen } from '../app/clicks.js';
import { render } from '../app/render.js';
import { submitForcedChange, submitForgot, submitLogin, submitSignup } from '../auth/forms.js';
import { auth } from '../auth/session.js';
import { linkRosters } from '../core/config.js';
import { clampCap } from '../core/format.js';
import { getMemberById } from '../core/rules.js';
import { getRouteFromHash, state, ui } from '../core/state.js';
import { pushToServer, saveState } from '../core/sync.js';
import { vol } from '../core/volunteer-data.js';
import { absencesClicks } from '../screens/absences.js';
import { handleAuthClick } from '../screens/coordinators.js';
import { membersClicks } from '../screens/members.js';
import { submitNewCode, submitPassword, submitProfile } from '../screens/profile.js';
import { rosterClicks } from '../screens/roster.js';
import { isSaving, startSaving } from '../ui/feedback.js';
import { closeSlotModal, slotEditorClicks } from '../ui/slot-editor.js';
import { toggleTheme } from '../ui/theme.js';

function setPlanMonth(value) {
  state.month = value;
  linkRosters(state);
  ui.awayFormFrom = state.month + '-01';
  ui.awayFormTo = state.month + '-01';
  ui.copyStatus = '';
  ui.copyFallbackText = '';
  saveState();
  render();
}

export function init5() {
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var handlers = {
      'login-form': submitLogin,
      'signup-form': submitSignup,
      'change-form': submitForcedChange,
      'forgot-form': submitForgot,
      'profile-form': submitProfile,
      'password-form': submitPassword,
      'code-form': submitNewCode
    };
    var fn = handlers[form.id];
    if (!fn) return;
    e.preventDefault();
    if (auth.busy && form.closest('#auth-view')) return;
    fn(form);
  });
  window.addEventListener('hashchange', function () {
    auth.profileMsg = null;
    auth.passwordMsg = null;
    if (getRouteFromHash() === 'coordinators') auth.coordinators = null;
  });
  // Clicks: each part of the app adds its own buttons (see app/clicks.js), in this order.
  // The first match handles the click.
  // Theme toggle
  onClick('#theme-toggle', function () {
    toggleTheme();
  });
  // Save again after a failed save
  onClick('#sync-retry-btn', function () {
    pushToServer();
  });
  onClickWhen(handleAuthClick);
  rosterClicks();
  slotEditorClicks();
  membersClicks();
  absencesClicks();
  document.addEventListener('click', handleClick);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-month-step]');
    if (!b || !auth.user || vol.active) return;
    var p = state.month.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1 + Number(b.getAttribute('data-month-step')), 1);
    setPlanMonth(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  });
  document.addEventListener('change', function (e) {
    var target = e.target;
    if (target.id === 'month-picker') {
      if (/^\d{4}-\d{2}$/.test(target.value)) {
        state.month = target.value;
        linkRosters(state);
        ui.awayFormFrom = state.month + '-01';
        ui.awayFormTo = state.month + '-01';
        ui.copyStatus = '';
        ui.copyFallbackText = '';
        saveState();
        render();
      }
    } else if (target.id === 'service-days') {
      state.serviceDays = target.value === 'sun' ? 'sun' : 'all';
      saveState();
      render();
    } else if (target.id === 'cap-input') {
      state.cap = clampCap(target.value);
      saveState();
      render();
    } else if (target.id === 'away-member-select') {
      ui.awayFormMemberId = target.value;
    } else if (target.id === 'away-from-input') {
      ui.awayFormFrom = target.value;
    } else if (target.id === 'away-to-input') {
      ui.awayFormTo = target.value;
    } else if (target.id === 'member-stage-input') {
      ui.memberFormStage = target.value;
      if (ui.memberFormErrors && target.value) { delete ui.memberFormErrors.stage; var se = target.parentNode.querySelector('.field-msg'); if (se) se.remove(); }
    } else if (target.getAttribute && target.getAttribute('data-edit-field') === 'stage') {
      var sm = getMemberById(target.getAttribute('data-member-id'));
      if (sm) {
        sm.stage = target.value;
        if (ui.memberEditError && ui.memberEditError.field === 'stage') { ui.memberEditError = null; var sme = target.parentNode.querySelector('.field-msg'); if (sme) sme.remove(); }
        saveState();
      }
    } else if (target.id === 'pair-a-select') {
      ui.pairA = target.value;
    } else if (target.id === 'pair-b-select') {
      ui.pairB = target.value;
    } else if (target.id === 'pair-type-select') {
      ui.pairType = target.value === 'apart' ? 'apart' : 'together';
    }
  });
  document.addEventListener('input', function (e) {
    var target = e.target;
    if (target.id === 'member-name-input') {
      ui.memberFormName = target.value;
      ui.memberFormError = '';
      if (ui.memberFormErrors && ui.memberFormErrors.name && target.value.trim()) { delete ui.memberFormErrors.name; var ne = target.parentNode.querySelector('.field-msg'); if (ne) ne.remove(); }
    } else if (target.id === 'member-gifts-input') {
      ui.memberFormGifts = target.value;
    } else if (target.id === 'member-interests-input') {
      ui.memberFormInterests = target.value;
    } else if (target.getAttribute && target.getAttribute('data-edit-field') && target.tagName === 'INPUT') {
      var im = getMemberById(target.getAttribute('data-member-id'));
      var field = target.getAttribute('data-edit-field');
      if (im) {
        if (field === 'name') {
          if (target.value.trim()) im.name = target.value.trim();
          var nmsg = target.parentNode.querySelector('.field-msg');
          if (!target.value.trim() && !nmsg) target.insertAdjacentHTML('afterend', '<span class="field-msg" role="alert">Enter a name.</span>');
          else if (target.value.trim() && nmsg) nmsg.remove();
        } else {
          im[field] = target.value;
        }
        saveState();
      }
    } else if (target.id === 'away-note-input') {
      ui.awayFormNote = target.value;
    } else if (target.id === 'member-search-input') {
      ui.memberSearch = target.value;
      var q = target.value.trim().toLowerCase();
      var shown = 0;
      document.querySelectorAll('.member-card[data-member-name]').forEach(function (card) {
        var match = !q || card.getAttribute('data-member-name').indexOf(q) !== -1;
        card.hidden = !match;
        if (match) shown += 1;
      });
      var none = document.getElementById('member-empty-search');
      if (none) none.hidden = shown > 0;
    }
  });
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.id === 'add-member-form') {
      e.preventDefault();
      var name = (ui.memberFormName || '').trim();
      if (!name && isSaving('member')) return; // a double tap: the first one is being saved
      // Every section except Serving interests must be filled before saving.
      var errs = {};
      if (!name) errs.name = 'Enter a name.';
      else if (state.members.some(function (m) { return m.name.toLowerCase() === name.toLowerCase(); })) errs.name = name + ' is already in the member list.';
      if (!ui.memberFormStage) errs.stage = 'Choose a church group.';
      if (!ui.memberFormRoles.length) errs.roles = 'Choose at least one serving role.';
      if (!ui.memberFormServices.length) errs.services = 'Choose at least one service.';
      ui.memberFormErrors = errs;
      ui.memberFormError = '';
      if (Object.keys(errs).length) {
        render();
        var firstBad = errs.name ? '#member-name-input' : errs.stage ? '#member-stage-input' : errs.roles ? '[data-add-role]' : '[data-add-service]';
        var fb = document.querySelector(firstBad); if (fb) fb.focus();
        return;
      }
      state.members.push({
        id: 'm' + Date.now() + Math.random().toString(36).slice(2, 6),
        name: name,
        roles: ui.memberFormRoles.slice(),
        services: ui.memberFormServices.slice(),
        stage: ui.memberFormStage,
        interests: (ui.memberFormInterests || '').trim()
      });
      ui.memberFormName = '';
      ui.memberFormRoles = [];
      ui.memberFormServices = [];
      ui.memberFormStage = '';
      ui.memberFormGifts = '';
      ui.memberFormInterests = '';
      ui.memberFormError = '';
      ui.memberFormErrors = {};
      saveState();
      startSaving('member');
      render();
    } else if (form.id === 'add-pair-form') {
      e.preventDefault();
      var pa = ui.pairA, pb = ui.pairB;
      if (!pa || !pb) {
        ui.pairError = 'Choose two members.';
      } else if (pa === pb) {
        ui.pairError = 'Choose two different members.';
      } else if ((state.pairs || []).some(function (p) { return (p.a === pa && p.b === pb) || (p.a === pb && p.b === pa); })) {
        ui.pairError = 'These two members already have an arrangement. Remove it first to change it.';
      } else {
        state.pairs = (state.pairs || []).concat([{ id: 'p' + Date.now(), a: pa, b: pb, type: ui.pairType }]);
        ui.pairA = '';
        ui.pairB = '';
        ui.pairError = '';
        saveState();
      }
      render();
    } else if (form.id === 'add-away-form') {
      e.preventDefault();
      var memberId = ui.awayFormMemberId || (state.members[0] && state.members[0].id);
      var from = ui.awayFormFrom;
      var to = ui.awayFormTo;
      if (!memberId || !from || !to) {
        ui.awayFormError = 'Please pick a member and both dates.';
        render();
        return;
      }
      // Swap dates if reversed
      if (from > to) {
        var tmp = from;
        from = to;
        to = tmp;
      }
      state.away.push({
        id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6),
        memberId: memberId,
        from: from,
        to: to,
        note: (ui.awayFormNote || '').trim()
      });
      ui.awayFormNote = '';
      ui.awayFormError = '';
      saveState();
      render();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && ui.editingSlotKey) {
      closeSlotModal();
    }
  });
  window.addEventListener('hashchange', function () {
    if (ui.editingSlotKey) closeSlotModal();
    render();
  });
}
