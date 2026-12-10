import { ZH_FMT, zhDates } from '../i18n/zh.js';

export function clampCap(val) {
  var n = parseInt(val, 10);
  if (isNaN(n)) return 3;
  if (n < 1) return 1;
  if (n > 8) return 8;
  return n;
}

export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toIsoDate(date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

export function parseIso(iso) {
  var parts = iso.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

export function getSundaysOfMonth(monthStr) {
  var parts = monthStr.split('-').map(Number);
  var year = parts[0];
  var month = parts[1]; // 1..12
  var daysInMonth = new Date(year, month, 0).getDate();
  var sundays = [];
  for (var d = 1; d <= daysInMonth; d++) {
    var dt = new Date(year, month - 1, d);
    if (dt.getDay() === 0) {
      sundays.push(toIsoDate(dt));
    }
  }
  return sundays;
}

export function formatMonthTitle(monthStr) {
  if (zhDates()) return ZH_FMT.formatMonthTitle(monthStr);
  var parts = monthStr.split('-').map(Number);
  var dt = new Date(parts[0], parts[1] - 1, 1);
  return dt.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

export function formatShortSun(iso) {
  if (zhDates()) return ZH_FMT.formatShortSun(iso);
  var dt = parseIso(iso);
  var day = dt.getDate();
  var mon = dt.toLocaleDateString('en-GB', { month: 'short' });
  var wd = dt.toLocaleDateString('en-GB', { weekday: 'short' });
  return wd + ', ' + day + ' ' + mon;
}

export function formatLongDate(iso) {
  if (zhDates()) return ZH_FMT.formatLongDate(iso);
  var dt = parseIso(iso);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function shortDate(iso) {
  if (zhDates()) return ZH_FMT.shortDate(iso);
  return parseIso(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function fmtWhen(iso) {
  if (zhDates()) return ZH_FMT.fmtWhen(iso);
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}

export function fmtDay(iso) {
  if (zhDates()) return ZH_FMT.fmtDay(iso);
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function nowIso() { return new Date().toISOString(); }

export function timeAgo(iso) {
  if (zhDates()) return ZH_FMT.timeAgo(iso);
  if (!iso) return '';
  var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function clockTime(d) {
  if (zhDates()) return ZH_FMT.clockTime(d);
  return new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
}

export function formatLongDay(iso) {
  if (zhDates()) return ZH_FMT.formatLongDay(iso);
  return parseIso(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function pad2(n) { return String(n).padStart(2, '0'); }
