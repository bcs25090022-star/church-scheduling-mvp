import { render } from '../app/render.js';
import { getMemberById, getRoleById, getRosterSlotKeys } from '../core/rules.js';
import { state, ui } from '../core/state.js';
import { saveState } from '../core/sync.js';
import { MAX_ROLE_SLOTS } from '../shared/roster-rules.js';
import { closeClock, fromTimeInput } from '../ui/clock-picker.js';

export function closeEventForm() {
  ui.eventFormOpen = false; ui.eventError = ''; ui.eventErrorField = ''; ui.editEventId = null; ui.eventDraft = null; ui.confirmTrim = false;
  closeClock();
}

export function addEventFromForm(form) {
  var name = form.querySelector('#ev-name').value.trim().slice(0, 50);
  var time = fromTimeInput(form.querySelector('#ev-time').getAttribute('data-value'));
  var roles = [];
  var counts = {};
  form.querySelectorAll('[data-ev-role]').forEach(function (inp) {
    var n = Math.max(0, Math.min(MAX_ROLE_SLOTS, parseInt(inp.value, 10) || 0));
    counts[inp.getAttribute('data-ev-role')] = n;
    if (n > 0) roles.push({ roleId: inp.getAttribute('data-ev-role'), count: n });
  });
  ui.eventDraft = { name: name, time: time, counts: counts };
  ui.eventErrorField = '';
  var fail = function (field, msg) {
    ui.eventError = msg; ui.eventErrorField = field; ui.confirmTrim = false; render();
    var f = field && document.getElementById(field === 'name' ? 'ev-name' : 'ev-time'); if (f) f.focus();
  };
  if (!name) { fail('name', 'Enter a name for this service or event.'); return; }
  if (!time) { fail('time', 'Choose a time.'); return; }
  if (!roles.length) { fail('', 'Choose at least one duty (for example 1 usher).'); return; }
  if (ui.editEventId) { saveEditedEvent(name, time, roles, counts); return; }
  state.events = state.events || [];
  state.events.push({ id: 'ev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: ui.calDate, name: name, time: time, roles: roles });
  if (state.roster && state.roster.month === ui.calDate.slice(0, 7)) {
    getRosterSlotKeys(state.month).forEach(function (k) { if (!(k in state.roster.cells)) state.roster.cells[k] = null; });
  }
  closeEventForm();
  saveState();
  render();
}

// Edit an added service or event: name, time and duty counts. People already assigned stay.
function saveEditedEvent(name, time, roles, counts) {
  var ev = (state.events || []).find(function (e) { return e.id === ui.editEventId; });
  if (!ev) { closeEventForm(); render(); return; }
  var cells = state.roster && state.roster.cells ? state.roster.cells : null;
  var prefix = ev.date + '|e:' + ev.id + '|';
  var dropped = [];
  if (cells) {
    Object.keys(cells).forEach(function (k) {
      if (k.indexOf(prefix) !== 0) return;
      var parts = k.slice(prefix.length).split('|');
      if (parseInt(parts[1], 10) >= (counts[parts[0]] || 0) && cells[k]) {
        var m = getMemberById(cells[k]);
        var r = getRoleById(parts[0]);
        dropped.push((m ? m.name : 'Someone') + ' from ' + (r ? r.name : parts[0]));
      }
    });
  }
  if (dropped.length && !ui.confirmTrim) {
    ui.confirmTrim = true;
    ui.eventError = 'This removes ' + dropped.join(', ') + '. Tap Save anyway to confirm.';
    render();
    return;
  }
  ev.name = name;
  ev.time = time;
  ev.roles = roles;
  if (cells) {
    Object.keys(cells).forEach(function (k) {
      if (k.indexOf(prefix) !== 0) return;
      var parts = k.slice(prefix.length).split('|');
      if (parseInt(parts[1], 10) >= (counts[parts[0]] || 0)) delete cells[k];
    });
    if (state.roster.month === ev.date.slice(0, 7)) {
      getRosterSlotKeys(state.month).forEach(function (k) { if (!(k in cells)) cells[k] = null; });
    }
  }
  closeEventForm();
  saveState();
  render();
}

export function removeEvent(id) {
  state.events = (state.events || []).filter(function (e) { return e.id !== id; });
  if (state.roster && state.roster.cells) {
    Object.keys(state.roster.cells).forEach(function (k) {
      if (k.indexOf('|e:' + id + '|') !== -1) delete state.roster.cells[k];
    });
  }
  ui.confirmEvent = null;
  saveState();
  render();
}
