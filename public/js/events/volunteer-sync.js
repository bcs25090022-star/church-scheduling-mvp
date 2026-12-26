import { render } from '../app/render.js';
import { startApp } from '../app/start.js';
import { logOut } from '../auth/forms.js';
import { auth } from '../auth/session.js';
import { api } from '../core/api.js';
import { formatMonthTitle, nowIso } from '../core/format.js';
import { getRosterSlotKeys, getMemberById, parseSlotKey } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState, sync } from '../core/sync.js';
import { refreshVolData, slotWords, vol, volData } from '../core/volunteer-data.js';
import { dayCountsIn } from '../shared/roster-rules.js';
import { awayMonthNow, leaveVolunteer, loadMe, volAction, volSaveDay } from '../screens/volunteer.js';
import { closeMenu } from '../ui/menu.js';

export function init8() {
  // ---------- clicks ----------
  // Runs before the main handler: keep volunteer data in step with coordinator edits.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (vol.active || !auth.user) return;
    if (t.closest('#generate-btn') || t.closest('#empty-generate-btn')) {
      // A new roster: old confirmations no longer apply, and it must be published again
      volData.slots = volData.slots.filter(function (s) { return s.slotKey.indexOf(state.month) !== 0; });
      if (state.published && state.published[state.month]) delete state.published[state.month];
      if (state.publishedCells) delete state.publishedCells[state.month];
      if (state.publishedDayCounts) delete state.publishedDayCounts[state.month];
      api('POST', '/api/vol/reset', { month: state.month }).then(function () { refreshVolData(); });
      return;
    }
    if (ui.editingSlotKey && (t.closest('#modal-clear-slot-btn') || t.closest('[data-pick-member]'))) {
      var key = ui.editingSlotKey;
      volData.slots = volData.slots.filter(function (s) { return s.slotKey !== key; });
      api('POST', '/api/vol/clear', { slotKey: key });
      return;
    }
    if (ui.editingSlotKey && t.closest('#modal-mark-away-btn') && state.roster) {
      var info = parseSlotKey(ui.editingSlotKey);
      var pid = state.roster.cells[ui.editingSlotKey];
      Object.keys(state.roster.cells).forEach(function (k) {
        if (k.indexOf(info.date + '|') === 0 && state.roster.cells[k] === pid) {
          volData.slots = volData.slots.filter(function (s) { return s.slotKey !== k; });
          api('POST', '/api/vol/clear', { slotKey: k });
        }
      });
    }
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;

    // top-right menu
    if (t.closest('#menu-btn')) {
      var panel = document.getElementById('menu-panel');
      panel.hidden = !panel.hidden;
      document.getElementById('menu-btn').setAttribute('aria-expanded', String(!panel.hidden));
      return;
    }
    if (!t.closest('#menu-panel')) closeMenu();
    else if (t.closest('a') || t.closest('#menu-logout')) closeMenu();
    if (t.closest('#menu-logout')) {
      if (vol.active) {
        api('POST', '/api/v/logout').catch(function () {}).then(function () { leaveVolunteer('You are logged out.'); });
      } else {
        logOut();
      }
      return;
    }

    if (vol.active) {
      if ((el = t.closest('[data-v-cal]'))) {
        var vd = el.getAttribute('data-v-cal');
        var vam = awayMonthNow();
        if (vam.coordAway.indexOf(vd) !== -1 && vam.away.indexOf(vd) === -1) {
          vol.msg = ''; vol.err = 'Your coordinator recorded this date. Ask them if it needs to change.'; render(); return;
        }
        var isAway = vam.away.indexOf(vd) !== -1;
        vol.editReason = isAway ? null : vd;
        volSaveDay(vd, !isAway, isAway ? '' : '');
        return;
      }
      if ((el = t.closest('[data-v-edit-reason]'))) { vol.editReason = el.getAttribute('data-v-edit-reason'); render(); var ri = document.querySelector('[data-v-reason="' + vol.editReason + '"]'); if (ri) ri.focus(); return; }
      if ((el = t.closest('[data-v-undo]'))) { if (vol.editReason === el.getAttribute('data-v-undo')) vol.editReason = null; volSaveDay(el.getAttribute('data-v-undo'), false, ''); return; }
      if ((el = t.closest('[data-v-reason-pick]'))) {
        var pd = el.getAttribute('data-date');
        var pr = el.getAttribute('data-v-reason-pick');
        var cur0 = ((awayMonthNow().reasons || {})[pd]) || '';
        vol.editReason = null;
        volSaveDay(pd, true, cur0 === pr ? '' : pr);
        return;
      }
      if ((el = t.closest('[data-v-range-reason]'))) {
        vol.range = vol.range || {};
        vol.range.from = (document.getElementById('v-from') || {}).value || vol.range.from;
        vol.range.to = (document.getElementById('v-to') || {}).value || vol.range.to;
        var rr = el.getAttribute('data-v-range-reason');
        vol.range.reason = vol.range.reason === rr ? '' : rr;
        render();
        return;
      }
      if (t.closest('#v-logout')) {
        api('POST', '/api/v/logout').catch(function () {}).then(function () { leaveVolunteer('You are logged out.'); });
        return;
      }
      if ((el = t.closest('[data-v-reason-save]'))) {
        var rd = el.getAttribute('data-v-reason-save');
        var inp = document.querySelector('[data-v-reason="' + rd + '"]');
        vol.editReason = null;
        volSaveDay(rd, true, inp ? inp.value : '');
        return;
      }
      if (t.closest('#v-all-free')) {
        var fam = awayMonthNow();
        volAction('/api/v/away', { month: fam.month, dates: [] }, 'Saved: available every day in ' + formatMonthTitle(fam.month) + '.', function () { vol.savedAt = new Date().toISOString(); });
        return;
      }
      if ((el = t.closest('[data-v-month]'))) {
        vol.awayMonth = el.getAttribute('data-v-month');
        vol.msg = ''; vol.err = ''; vol.savedAt = null;
        render();
        return;
      }
      if ((el = t.closest('[data-v-ok]'))) {
        var k1 = el.getAttribute('data-v-ok');
        volAction('/api/v/confirm', { slotKey: k1 }, 'Confirmed. See you on ' + slotWords(k1).date + '!');
        return;
      }
      if ((el = t.closest('[data-v-cant]'))) {
        volAction('/api/v/cant', { slotKey: el.getAttribute('data-v-cant') }, 'Okay, we told the coordinator. The slot is open for others to take.');
        return;
      }
      if ((el = t.closest('[data-v-take]'))) {
        var k3 = el.getAttribute('data-v-take');
        var w = slotWords(k3);
        volAction('/api/v/take', { slotKey: k3 }, 'Thank you! You are now ' + w.role + ' on ' + w.date + '.');
        return;
      }
      return;
    }

    if (!auth.user) return;
    if (t.closest('#publish-btn')) {
      // The box is always there, so someone can tap it before the roster has any names
      var hasNames = state.roster && Object.keys(state.roster.cells).some(function (k) { return state.roster.cells[k]; });
      ui.publishEmpty = !hasNames && !(state.published && state.published[state.month]);
      if (ui.publishEmpty) { render(); return; }
      state.published = state.published || {};
      state.published[state.month] = nowIso();
      // Volunteers see this copy. Later edits stay a draft until Publish changes.
      state.publishedCells = state.publishedCells || {};
      if (state.roster && state.roster.month === state.month) {
        // Empty places too, so the published copy knows how many people each service needs
        getRosterSlotKeys(state.month).forEach(function (k) { if (!(k in state.roster.cells)) state.roster.cells[k] = null; });
      }
      if (state.roster && state.roster.month === state.month) state.publishedCells[state.month] = JSON.parse(JSON.stringify(state.roster.cells));
      state.publishedDayCounts = state.publishedDayCounts || {};
      state.publishedDayCounts[state.month] = JSON.parse(JSON.stringify(dayCountsIn(state, state.month)));
      saveState();
      render();
      return;
    }
    if (t.closest('#unpublish-btn')) {
      if (state.published) delete state.published[state.month];
      if (state.publishedCells) delete state.publishedCells[state.month];
      if (state.publishedDayCounts) delete state.publishedDayCounts[state.month];
      saveState();
      render();
      return;
    }
    if (t.closest('#copy-reminder-btn') || t.closest('#copy-link-btn')) {
      var area = document.getElementById(t.closest('#copy-link-btn') ? 'link-text' : 'reminder-text');
      var isLink = !!t.closest('#copy-link-btn');
      var finish = function (good) {
        var text = good ? 'Copied. Paste it in WhatsApp.' : 'Select the text above and copy it.';
        if (isLink) ui.linkMsg = text; else ui.v2CopyMsg = text;
        render();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(area.value).then(function () { finish(true); }, function () { finish(false); });
      else finish(false);
      return;
    }
    if ((el = t.closest('[data-vol-link]'))) {
      var id = el.getAttribute('data-vol-link');
      var member = getMemberById(id);
      ui.linkWasResend = volData.links.some(function (l) { return l.memberId === id; });
      el.disabled = true;
      // the member must be saved on the server before it can have a link
      var go = function () {
        api('POST', '/api/vol/links', { memberId: id }).then(function (r) {
          if (!r.ok) { ui.linkFor = id; ui.linkText = ''; ui.linkErr = (r.body && r.body.message) || 'Could not make the link. Try again.'; render(); return; }
          ui.linkErr = '';
          ui.linkFor = id;
          ui.linkMsg = '';
          ui.linkText = 'Hi ' + member.name.split(' ')[0] + '! This is your sign-in link for the church roster. Tap it to see when you serve and to mark the days you are not available. ' +
            'No password needed. Please keep it to yourself.\n\n' + window.location.origin + '/#v=' + r.body.token;
          refreshVolData();
        });
      };
      if (sync.inFlight || sync.status === 'saving') setTimeout(go, 1500); else go();
      return;
    }
    if (t.closest('#close-link-btn')) { ui.linkFor = null; ui.linkText = ''; render(); return; }
  });
  window.addEventListener('hashchange', function () {
    if (/^#(v|reset)=[0-9a-f]{64}$/.test(window.location.hash)) { startApp(); return; }
    if (vol.active) { vol.msg = ''; vol.err = ''; if (window.location.hash !== '#my-dates') vol.draft = null; render(); }
    ui.v2CopyMsg = '';
  });
  window.addEventListener('focus', function () {
    if (vol.active) loadMe(); else if (auth.user && sync.loaded) refreshVolData();
  });
}
