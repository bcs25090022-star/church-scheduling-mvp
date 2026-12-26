import { escapeHtml } from '../core/format.js';
import { sync } from '../core/sync.js';

// Shows that a tap worked (Ms Tian's feedback, 23 Dec 2026):
//   1. every button springs back after a tap; a chip that turns on also pops its tick
//   2. buttons that save show a spinner, then "Added", once the server has the change
// The motion itself is in app.css and is switched off by the phone's "reduce motion" setting.

// The screen is drawn again after most taps, so find the same button in the new page
function sameButton(btn) {
  if (btn.isConnected) return btn;
  if (btn.id) return document.getElementById(btn.id);
  var data = Array.prototype.filter.call(btn.attributes, function (a) { return a.name.indexOf('data-') === 0; });
  if (!data.length) return null;
  return document.querySelector('button' + data.map(function (a) { return '[' + a.name + '="' + CSS.escape(a.value) + '"]'; }).join(''));
}

function onTap(e) {
  var btn = e.target.closest && e.target.closest('button, a.btn');
  if (!btn || btn.disabled) return;
  var wasOn = btn.getAttribute('aria-pressed') === 'true';
  setTimeout(function () {
    var now = sameButton(btn);
    if (!now) return;
    now.classList.remove('tapped', 'tapped-on');
    void now.offsetWidth; // restart the animation on a quick second tap
    now.classList.add('tapped');
    if (!wasOn && now.getAttribute('aria-pressed') === 'true') now.classList.add('tapped-on');
    setTimeout(function () { now.classList.remove('tapped', 'tapped-on'); }, 400);
  }, 0);
}

// ---------- buttons that save ----------
var saving = {}; // key -> 'saving' | 'done'
var timers = {};

export function isSaving(key) { return saving[key] === 'saving'; }

export function savingButton(key, type, attrs, label, done) {
  done = done || 'Added';
  var st = saving[key];
  return '<button type="' + type + '" ' + attrs + ' class="btn btn-primary' + (st ? ' is-' + st : '') + '" data-saving="' + key + '" data-label="' + escapeHtml(label) + '" data-done="' + done + '">' +
    (st === 'done' ? done : escapeHtml(label)) + '</button>';
}

function show(key, st) {
  if (st) saving[key] = st; else delete saving[key];
  var btn = document.querySelector('[data-saving="' + key + '"]');
  if (!btn) return;
  btn.classList.toggle('is-saving', st === 'saving');
  btn.classList.toggle('is-done', st === 'done');
  btn.textContent = btn.getAttribute(st === 'done' ? 'data-done' : 'data-label');
}

// The save bar covers the bottom of a phone screen: bring a button out from under it
export function keepInView(btn) {
  if (!btn) return;
  var bar = document.getElementById('sync-bar');
  var bottom = window.innerHeight - (bar && getComputedStyle(bar).position !== 'static' ? bar.offsetHeight : 0);
  var box = btn.getBoundingClientRect();
  if (box.bottom > bottom - 12 || box.top < 0) btn.scrollIntoView({ block: 'center' });
}

// Call right after saveState(). "Added" shows only when the server really has the change.
export function startSaving(key) {
  clearTimeout(timers[key]);
  saving[key] = 'saving';
  var mine = sync.change;
  var check = function () {
    if (sync.savedChange < mine) {
      if (sync.status === 'saving') timers[key] = setTimeout(check, 100);
      else show(key, null); // the save bar explains what went wrong
      return;
    }
    show(key, 'done');
    timers[key] = setTimeout(function () { show(key, null); }, 1300);
  };
  timers[key] = setTimeout(function () { keepInView(document.querySelector('[data-saving="' + key + '"]')); check(); }, 100);
}

export function initFeedback() {
  document.addEventListener('click', onTap, true);
}
