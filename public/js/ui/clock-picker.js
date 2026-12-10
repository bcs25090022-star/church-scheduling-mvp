import { pad2 } from '../core/format.js';
import { ui } from '../core/state.js';

// Times: the form uses a time picker ("19:30"); events store and show "7:30 pm".
export function fromTimeInput(v) {
  var m = /^(\d{1,2}):(\d{2})/.exec(v || '');
  if (!m) return '';
  var h = parseInt(m[1], 10);
  return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'am' : 'pm');
}

// Reads a saved time back into the picker. Returns '' when it is unclear (e.g. "7:30" without am or pm).
export function toTimeInput(t) {
  var m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i.exec(t || '');
  if (!m) return '';
  var h = parseInt(m[1], 10), min = m[2] || '00', ap = m[3] ? m[3].charAt(0).toLowerCase() : '';
  if (h > 23 || parseInt(min, 10) > 59) return '';
  if (ap) { if (h < 1 || h > 12) return ''; h = (h % 12) + (ap === 'p' ? 12 : 0); }
  else if (h < 13) return '';
  return String(h).padStart(2, '0') + ':' + min;
}

// Clock-face time picker for the event form: tap the hour, then the minutes, then AM or PM.
var clock = { el: null, input: null, step: 'hour', h: 0, m: 0, ap: '', minPicked: false };

function openClock(input) {
  closeClock();
  var mm = /^(\d{2}):(\d{2})$/.exec(input.getAttribute('data-value') || '');
  clock.input = input; clock.step = 'hour';
  if (mm) { var H = parseInt(mm[1], 10); clock.h = (H % 12) || 12; clock.m = parseInt(mm[2], 10); clock.ap = H < 12 ? 'am' : 'pm'; clock.minPicked = true; }
  else { clock.h = 0; clock.m = 0; clock.ap = ''; clock.minPicked = false; }
  var pop = document.createElement('div');
  pop.className = 'clock-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Choose a time');
  // Keep focus in the time box while tapping the clock.
  pop.addEventListener('mousedown', function (e) { e.preventDefault(); });
  pop.addEventListener('click', clockClick);
  input.parentNode.appendChild(pop);
  clock.el = pop;
  input.setAttribute('aria-expanded', 'true');
  drawClock();
  if (pop.scrollIntoView) pop.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function closeClock() {
  if (clock.el && clock.el.parentNode) clock.el.parentNode.removeChild(clock.el);
  if (clock.input) clock.input.setAttribute('aria-expanded', 'false');
  clock.el = null; clock.input = null;
}

function drawClock() {
  var c = clock, isHour = c.step === 'hour';
  var nums = isHour ? [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
  var sel = isHour ? c.h : (c.minPicked ? c.m : -1);
  var dial = nums.map(function (n, i) {
    var a = i * Math.PI / 6, x = 50 + 39 * Math.sin(a), y = 50 - 39 * Math.cos(a);
    var label = isHour ? String(n) : pad2(n);
    return '<button type="button" class="clock-num' + (n === sel ? ' on' : '') + '" style="left:' + x.toFixed(2) + '%;top:' + y.toFixed(2) + '%" data-clock-pick="' + n + '" aria-label="' + (isHour ? label + ' o\'clock' : label + ' minutes') + '">' + label + '</button>';
  }).join('');
  var deg = isHour ? (c.h ? (c.h % 12) * 30 : -1) : (c.minPicked ? c.m * 6 : -1);
  var hint = isHour ? 'Tap the hour' : (!c.minPicked ? 'Tap the minutes' : (!c.ap ? 'Tap AM or PM' : 'Tap Done'));
  c.el.innerHTML =
    '<div class="clock-head">' +
      '<button type="button" class="clock-part' + (isHour ? ' on' : '') + '" data-clock-step="hour">' + (c.h || '--') + '</button>:' +
      '<button type="button" class="clock-part' + (!isHour ? ' on' : '') + '" data-clock-step="min">' + (c.minPicked ? pad2(c.m) : '--') + '</button>' +
      '<span class="clock-ap"><button type="button" class="' + (c.ap === 'am' ? 'on' : '') + '" data-clock-ap="am">AM</button><button type="button" class="' + (c.ap === 'pm' ? 'on' : '') + '" data-clock-ap="pm">PM</button></span>' +
    '</div>' +
    '<p class="clock-hint">' + hint + '</p>' +
    '<div class="clock-dial">' + (deg >= 0 ? '<span class="clock-hand" style="transform:rotate(' + deg + 'deg)"></span>' : '') + dial + '</div>' +
    '<div class="clock-foot"><button type="button" class="btn btn-secondary btn-sm" data-clock-cancel>Cancel</button>' +
    '<button type="button" class="btn btn-primary btn-sm" data-clock-done' + (c.h && c.ap ? '' : ' disabled') + '>Done</button></div>';
}

function commitClock() {
  var c = clock, input = c.input;
  if (!input || !c.h || !c.ap) return;
  var v = pad2((c.h % 12) + (c.ap === 'pm' ? 12 : 0)) + ':' + pad2(c.m);
  input.setAttribute('data-value', v);
  input.value = fromTimeInput(v);
  var field = input.parentNode;
  field.querySelectorAll('.field-msg, .form-note').forEach(function (n) { n.parentNode.removeChild(n); });
  if (ui.eventErrorField === 'time') { ui.eventError = ''; ui.eventErrorField = ''; }
  closeClock();
  // Move on to the next box, like Enter does.
  var boxes = Array.prototype.slice.call(input.form.querySelectorAll('input:not([type=hidden]):not([disabled]), select'));
  var next = boxes[boxes.indexOf(input) + 1];
  if (next) next.focus();
}

function clockClick(e) {
  var c = clock, b = e.target.closest('button');
  if (!b || !c.el) return;
  if (b.hasAttribute('data-clock-cancel')) { closeClock(); return; }
  if (b.hasAttribute('data-clock-done')) { commitClock(); return; }
  if (b.hasAttribute('data-clock-step')) { c.step = b.getAttribute('data-clock-step'); drawClock(); return; }
  if (b.hasAttribute('data-clock-ap')) {
    c.ap = b.getAttribute('data-clock-ap');
    if (c.h && c.minPicked) { commitClock(); return; }
    drawClock(); return;
  }
  if (b.hasAttribute('data-clock-pick')) {
    var n = parseInt(b.getAttribute('data-clock-pick'), 10);
    if (c.step === 'hour') { c.h = n; c.step = 'min'; drawClock(); return; }
    c.m = n; c.minPicked = true;
    if (c.h && c.ap) { commitClock(); return; }
    drawClock();
  }
}

export function init9() {
  document.addEventListener('focusin', function (e) {
    if (e.target && e.target.id === 'ev-time' && clock.input !== e.target) openClock(e.target);
  });
  document.addEventListener('focusout', function (e) {
    if (e.target && e.target.id === 'ev-time' && clock.input === e.target) closeClock();
  });
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'ev-time' && !clock.el) openClock(e.target);
  });
  document.addEventListener('keydown', function (e) {
    if (!e.target || e.target.id !== 'ev-time') return;
    if (e.key === 'Escape' && clock.el) { e.preventDefault(); closeClock(); }
    else if ((e.key === ' ' || e.key === 'ArrowDown') && !clock.el) { e.preventDefault(); openClock(e.target); }
  });
}
