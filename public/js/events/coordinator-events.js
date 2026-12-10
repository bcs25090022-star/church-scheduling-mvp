import { render } from '../app/render.js';
import { submitForcedChange, submitForgot, submitLogin, submitSignup } from '../auth/forms.js';
import { auth } from '../auth/session.js';
import { createEmptyState, linkRosters } from '../core/config.js';
import { buildRosterPdf, buildWhatsAppText, getDownloads } from '../core/export.js';
import { clampCap } from '../core/format.js';
import { generateRosterForMonth } from '../core/generate.js';
import { getMemberById, isMemberAwayOnDate, parseSlotKey } from '../core/rules.js';
import { getRouteFromHash, setState, state, ui } from '../core/state.js';
import { pushToServer, saveState } from '../core/sync.js';
import { vol } from '../core/volunteer-data.js';
import { handleAuthClick } from '../screens/coordinators.js';
import { submitNewCode, submitPassword, submitProfile } from '../screens/profile.js';
import { closeSlotModal, openSlotModal } from '../ui/slot-editor.js';
import { toggleTheme } from '../ui/theme.js';

var resetTimer = null;

var deleteTimer = null;

function showCopyFallback(text) {
  ui.copyStatus = 'Press Ctrl+C or long-press to copy';
  ui.copyFallbackText = text;
  render();
  var ta = document.getElementById('wa-fallback-textarea');
  if (ta) {
    ta.focus();
    ta.select();
  }
}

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
  // Event Delegation
  document.addEventListener('click', function (e) {
    var target = e.target;

    // Theme toggle
    if (target.closest('#theme-toggle')) {
      toggleTheme();
      return;
    }

    // Save again after a failed save
    if (target.closest('#sync-retry-btn')) {
      pushToServer();
      return;
    }

    if (handleAuthClick(target)) {
      return;
    }

    // Clear all data (two-tap confirm)
    if (target.closest('#reset-sample-btn')) {
      var btn = document.getElementById('reset-sample-btn');
      if (!ui.confirmReset) {
        ui.confirmReset = true;
        btn.textContent = 'Tap again: this deletes it for everyone';
        btn.className = 'btn btn-warn-solid btn-sm';
        clearTimeout(resetTimer);
        resetTimer = setTimeout(function () {
          ui.confirmReset = false;
          btn.textContent = 'Delete all church data';
          btn.className = 'btn btn-secondary btn-sm';
        }, 4000);
      } else {
        clearTimeout(resetTimer);
        ui.confirmReset = false;
        btn.textContent = 'Delete all church data';
        btn.className = 'btn btn-secondary btn-sm';
        setState(createEmptyState());
        ui.justGenerated = false;
        ui.copyStatus = '';
        ui.copyFallbackText = '';
        ui.awayFormFrom = state.month + '-01';
        ui.awayFormTo = state.month + '-01';
        saveState();
        if (ui.editingSlotKey) closeSlotModal();
        render();
      }
      return;
    }

    // Generate roster
    if (target.closest('#generate-btn') || target.closest('#empty-generate-btn')) {
      state.roster = generateRosterForMonth(state.month);
      state.rosters[state.month] = state.roster;
      ui.justGenerated = true;
      ui.copyStatus = '';
      ui.copyFallbackText = '';
      saveState();
      render();
      ui.justGenerated = false;
      return;
    }

    // Download PDF
    if (target.closest('#download-pdf-btn')) {
      if (!state.roster) return;
      ui.copyStatus = '';
      var doc = buildRosterPdf(state.roster);
      if (!doc) {
        ui.pdfStatus = 'The PDF maker is still loading. Check your internet connection and try again.';
        render();
        return;
      }
      var fname = 'Church-Roster-' + state.roster.month + '.pdf';
      getDownloads().then(function (dl) {
        if (dl) {
          return dl.save({ filename: fname, data: doc.output('blob') }).then(function () {
            ui.pdfStatus = 'Downloaded ' + fname + '.';
          }, function (err) {
            ui.pdfStatus = err && err.code === 'declined'
              ? 'Download cancelled.'
              : 'This view cannot save files. Open the page in a web browser to download the PDF.';
          });
        }
        doc.save(fname);
        ui.pdfStatus = 'Downloaded ' + fname + '.';
      }).then(render);
      return;
    }

    // Copy WhatsApp text
    if (target.closest('#copy-wa-btn')) {
      if (!state.roster) return;
      var text = buildWhatsAppText(state.roster);
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          ui.pdfStatus = '';
          ui.copyStatus = 'Copied as text. Paste it into WhatsApp.';
          ui.copyFallbackText = '';
          render();
        }).catch(function () {
          showCopyFallback(text);
        });
      } else {
        showCopyFallback(text);
      }
      return;
    }

    // Open slot editor
    var slotBtn = target.closest('[data-slot-key]');
    if (slotBtn) {
      openSlotModal(slotBtn.getAttribute('data-slot-key'), slotBtn);
      return;
    }

    // Modal close
    if (target.closest('#modal-close-btn') || target.id === 'slot-modal') {
      closeSlotModal();
      return;
    }

    // Modal: Mark away this Sunday (keeps editor open)
    if (target.closest('#modal-mark-away-btn')) {
      if (!ui.editingSlotKey || !state.roster) return;
      var info = parseSlotKey(ui.editingSlotKey);
      var personId = state.roster.cells[ui.editingSlotKey];
      if (!personId) return;

      if (!isMemberAwayOnDate(personId, info.date)) {
        state.away.push({
          id: 'a' + Date.now() + Math.random().toString(36).slice(2, 6),
          memberId: personId,
          from: info.date,
          to: info.date,
          note: 'Marked absent on roster'
        });
      }

      // Clear all of that person's slots on that Sunday
      Object.keys(state.roster.cells).forEach(function (k) {
        if (k.indexOf(info.date + '|') === 0 && state.roster.cells[k] === personId) {
          state.roster.cells[k] = null;
        }
      });

      ui.copyStatus = '';
      ui.copyFallbackText = '';
      saveState();
      render();
      return;
    }

    // Modal: Clear this slot
    if (target.closest('#modal-clear-slot-btn')) {
      if (!ui.editingSlotKey || !state.roster) return;
      state.roster.cells[ui.editingSlotKey] = null;
      ui.copyStatus = '';
      ui.copyFallbackText = '';
      saveState();
      closeSlotModal();
      render();
      return;
    }

    // Modal: Pick replacement
    var pickBtn = target.closest('[data-pick-member]');
    if (pickBtn) {
      if (!ui.editingSlotKey || !state.roster) return;
      state.roster.cells[ui.editingSlotKey] = pickBtn.getAttribute('data-pick-member');
      ui.copyStatus = '';
      ui.copyFallbackText = '';
      saveState();
      closeSlotModal();
      render();
      return;
    }

    // Members: Add form role chip toggle
    var addRoleBtn = target.closest('[data-add-role]');
    if (addRoleBtn) {
      var rId = addRoleBtn.getAttribute('data-add-role');
      var idx = ui.memberFormRoles.indexOf(rId);
      if (idx === -1) ui.memberFormRoles.push(rId);
      else ui.memberFormRoles.splice(idx, 1);
      if (ui.memberFormErrors && ui.memberFormRoles.length) delete ui.memberFormErrors.roles;
      render();
      return;
    }

    // Members: Add form service availability chips
    var addSvcBtn = target.closest('[data-add-service]');
    if (addSvcBtn) {
      var sv = Number(addSvcBtn.getAttribute('data-add-service'));
      var list = ui.memberFormServices.slice();
      var at = list.indexOf(sv);
      if (at === -1) list.push(sv);
      else list.splice(at, 1);
      ui.memberFormServices = list.sort();
      if (ui.memberFormErrors && list.length) delete ui.memberFormErrors.services;
      render();
      return;
    }

    // Members: Existing member service availability chips
    var editSvcBtn = target.closest('[data-toggle-service]');
    if (editSvcBtn) {
      var em = getMemberById(editSvcBtn.getAttribute('data-member-id'));
      if (em) {
        var sv2 = Number(editSvcBtn.getAttribute('data-toggle-service'));
        var cur = (em.services || []).slice();
        var at2 = cur.indexOf(sv2);
        ui.memberEditError = null;
        if (at2 !== -1 && cur.length === 1) {
          ui.memberEditError = { id: em.id, field: 'services', msg: 'Keep at least one service. Choose the other one first.' };
          render();
          return;
        }
        if (at2 === -1) cur.push(sv2);
        else cur.splice(at2, 1);
        em.services = cur.sort();
        saveState();
        render();
      }
      return;
    }

    // Members: Existing member role chip toggle
    var memberRoleBtn = target.closest('[data-toggle-role]');
    if (memberRoleBtn) {
      var mId = memberRoleBtn.getAttribute('data-member-id');
      var roleId = memberRoleBtn.getAttribute('data-toggle-role');
      var member = getMemberById(mId);
      if (member) {
        var pos = member.roles.indexOf(roleId);
        ui.memberEditError = null;
        if (pos !== -1 && member.roles.length === 1) {
          ui.memberEditError = { id: member.id, field: 'roles', msg: 'Keep at least one serving role. Choose another role first.' };
          render();
          return;
        }
        if (pos === -1) member.roles.push(roleId);
        else member.roles.splice(pos, 1);
        saveState();
        render();
      }
      return;
    }

    // Members: Pause serving on / off (US9)
    var breakBtn = target.closest('[data-toggle-break]');
    if (breakBtn) {
      var bm = getMemberById(breakBtn.getAttribute('data-toggle-break'));
      if (bm) {
        bm.onBreak = breakBtn.getAttribute('data-set') === 'paused';
        saveState();
        render();
        var bAgain = document.querySelector('[data-toggle-break="' + bm.id + '"][data-set="' + breakBtn.getAttribute('data-set') + '"]');
        if (bAgain) bAgain.focus();
      }
      return;
    }

    // Members: Remove a special arrangement (US8)
    var rmPair = target.closest('[data-remove-pair]');
    if (rmPair) {
      var pid = rmPair.getAttribute('data-remove-pair');
      state.pairs = (state.pairs || []).filter(function (p) { return p.id !== pid; });
      saveState();
      render();
      return;
    }

    // Members: Expand / collapse role editing
    var editRolesBtn = target.closest('[data-edit-roles]');
    if (editRolesBtn) {
      var erId = editRolesBtn.getAttribute('data-edit-roles');
      ui.memberEditError = null;
      if (ui.editRolesMemberId === erId) {
        // Done: every section must be filled (older members may have gaps)
        var dm = getMemberById(erId);
        var nameBox = document.getElementById('edit-name-' + erId);
        var miss = !dm ? null
          : (nameBox && !nameBox.value.trim()) ? ['name', 'Enter a name.']
          : !dm.stage ? ['stage', 'Choose a church group.']
          : !(dm.roles || []).length ? ['roles', 'Choose at least one serving role.']
          : !(dm.services || []).length ? ['services', 'Choose at least one service.'] : null;
        if (miss) { ui.memberEditError = { id: erId, field: miss[0], msg: miss[1] }; render(); return; }
      }
      ui.editRolesMemberId = ui.editRolesMemberId === erId ? null : erId;
      render();
      var again = document.querySelector('[data-edit-roles="' + erId + '"]');
      if (again) again.focus();
      return;
    }

    // Members: Delete member (two-tap confirm)
    var delBtn = target.closest('[data-delete-member]');
    if (delBtn) {
      var delId = delBtn.getAttribute('data-delete-member');
      if (ui.confirmDeleteMemberId !== delId) {
        ui.confirmDeleteMemberId = delId;
        clearTimeout(deleteTimer);
        deleteTimer = setTimeout(function () {
          ui.confirmDeleteMemberId = null;
          render();
        }, 4000);
        render();
      } else {
        clearTimeout(deleteTimer);
        ui.confirmDeleteMemberId = null;
        state.members = state.members.filter(function (m) { return m.id !== delId; });
        state.away = state.away.filter(function (a) { return a.memberId !== delId; });
        state.pairs = (state.pairs || []).filter(function (p) { return p.a !== delId && p.b !== delId; });
        Object.keys(state.rosters || {}).forEach(function (rm) {
          var rr = state.rosters[rm];
          if (rr && rr.cells) Object.keys(rr.cells).forEach(function (k) { if (rr.cells[k] === delId) rr.cells[k] = null; });
        });
        if (state.roster && state.roster.cells) {
          Object.keys(state.roster.cells).forEach(function (k) {
            if (state.roster.cells[k] === delId) {
              state.roster.cells[k] = null;
            }
          });
        }
        if (ui.awayFormMemberId === delId) ui.awayFormMemberId = '';
        saveState();
        render();
      }
      return;
    }

    // Away: Remove entry
    var removeAwayBtn = target.closest('[data-remove-away]');
    if (removeAwayBtn) {
      var awayId = removeAwayBtn.getAttribute('data-remove-away');
      state.away = state.away.filter(function (a) { return a.id !== awayId; });
      saveState();
      render();
      return;
    }
  });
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
