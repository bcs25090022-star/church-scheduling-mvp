import { parseIso } from '../core/format.js';

// Liturgical season calculation (Advent & Christmas from date; others Ordinary Time)
export function getLiturgicalInfo(iso) {
  var dt = parseIso(iso);
  var year = dt.getFullYear();
  var month = dt.getMonth() + 1;
  var day = dt.getDate();

  // Christmas season: 25 Dec to 5 Jan
  if ((month === 12 && day >= 25) || (month === 1 && day <= 5)) {
    return {
      key: 'christmas',
      name: 'Christmas season',
      swatch: '#E3A92B',
      adventNum: 0
    };
  }

  // Advent: 4 Sundays before Christmas Day
  var dec25 = new Date(year, 11, 25);
  var dec25Dow = dec25.getDay(); // 0=Sun..6=Sat
  var daysBefore = dec25Dow === 0 ? 7 : dec25Dow;
  var adv4 = new Date(year, 11, 25 - daysBefore);
  var diffDays = Math.round((adv4.getTime() - dt.getTime()) / 86400000);

  if (diffDays === 21) {
    return { key: 'advent', name: '1st Sunday of Advent', swatch: '#6A3FA0', adventNum: 1 };
  }
  if (diffDays === 14) {
    return { key: 'advent', name: '2nd Sunday of Advent', swatch: '#6A3FA0', adventNum: 2 };
  }
  if (diffDays === 7) {
    return { key: 'advent', name: '3rd Sunday of Advent', swatch: '#6A3FA0', adventNum: 3 };
  }
  if (diffDays === 0) {
    return { key: 'advent', name: '4th Sunday of Advent', swatch: '#6A3FA0', adventNum: 4 };
  }

  return {
    key: 'ordinary',
    name: 'Sunday worship',
    swatch: '#12805C',
    adventNum: 0
  };
}

export function renderAdventWreathSvg(litCount) {
  var cxPositions = [38, 66, 94, 122];
  var candles = cxPositions.map(function (cx, idx) {
    var isLit = idx < litCount;
    var flame = isLit
      ? '<path d="M' + cx + ',6 C' + (cx - 5) + ',14 ' + (cx - 4) + ',21 ' + cx + ',21 C' + (cx + 4) + ',21 ' + (cx + 5) + ',14 ' + cx + ',6 Z" fill="#FDE047" stroke="#E3A92B" stroke-width="1.2" />' +
        '<circle cx="' + cx + '" cy="16" r="2.5" fill="#FFFFFF" />'
      : '<line x1="' + cx + '" y1="18" x2="' + cx + '" y2="23" stroke="#1E1A2B" stroke-width="1.8" />';
    return (
      flame +
      '<rect x="' + (cx - 6) + '" y="23" width="12" height="22" rx="2.5" fill="' +
      (isLit ? '#9F7AEA' : '#D8D0E5') +
      '" stroke="#1E1A2B" stroke-width="1.8" />'
    );
  }).join('');

  return (
    '<svg width="160" height="58" viewBox="0 0 160 58" aria-label="Advent wreath with ' +
    litCount +
    ' of 4 candles lit" role="img">' +
    '<ellipse cx="80" cy="46" rx="64" ry="9" fill="#12805C" stroke="#1E1A2B" stroke-width="2" />' +
    '<ellipse cx="80" cy="46" rx="44" ry="4.5" fill="#0B533B" />' +
    candles +
    '</svg>'
  );
}

export function renderRoleIcon(iconId) {
  var common = 'class="slot-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  switch (iconId) {
    case 'lit': // Open book
      return '<svg ' + common + '><path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H12v17H4.5A2.5 2.5 0 0 0 2 22V5.5z"/><path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H12v17h7.5A2.5 2.5 0 0 1 22 22V5.5z"/></svg>';
    case 'wl': // Microphone
      return '<svg ' + common + '><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>';
    case 'sr': // Bible
      return '<svg ' + common + '><path d="M5 3h13a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><line x1="12" y1="7" x2="12" y2="15"/><line x1="9" y1="10" x2="15" y2="10"/><line x1="3" y1="18" x2="20" y2="18"/></svg>';
    case 'us': // Welcoming door / hand
      return '<svg ' + common + '><path d="M5 21V4a2 2 0 0 1 2-2h7l5 4v15"/><path d="M2 21h20"/><circle cx="15" cy="12" r="1"/></svg>';
    case 'pia': // Piano keys
      return '<svg ' + common + '><rect x="2" y="4" width="20" height="16" rx="2"/><line x1="7" y1="4" x2="7" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/><line x1="17" y1="4" x2="17" y2="20"/><rect x="5.5" y="4" width="3" height="9" fill="currentColor"/><rect x="10.5" y="4" width="3" height="9" fill="currentColor"/><rect x="15.5" y="4" width="3" height="9" fill="currentColor"/></svg>';
    case 'pa': // Speaker
      return '<svg ' + common + '><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
    case 'pc': // Monitor
      return '<svg ' + common + '><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
    case 'custom': // Person: a role the church added
      return '<svg ' + common + '><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
    default:
      return '';
  }
}

export function renderDoveSvg() {
  return '<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 17c4-7 10-8 14-3 2-5 6-8 10-8-1 5-3 9-7 11 3 1 5 3 6 6-4 1-8 0-11-2-3 2-8 2-12-4z"/>' +
    '<circle cx="21" cy="12" r="1" fill="currentColor"/>' +
    '</svg>';
}

/* Echoes the tall twin-spired church tower with the red cross from the WMC Sibu logo */
export function renderTowerWatermarkSvg(isCard) {
  return (
    '<div class="tower-watermark' + (isCard ? ' tower-watermark--card' : '') + '" aria-hidden="true">' +
      '<svg width="170" height="220" viewBox="0 0 170 220" fill="none">' +
        '<path d="M42 182 V22 L62 66 V168 H108 V66 L128 22 V182" fill="var(--watermark-tower)" fill-opacity="0.35" stroke="var(--watermark-tower)" stroke-width="3" stroke-linejoin="round" />' +
        '<path d="M42 182 L14 210 M128 182 L156 210" stroke="var(--watermark-tower)" stroke-width="6" stroke-linecap="round" />' +
        '<rect x="79" y="20" width="12" height="170" fill="#C8202F" />' +
        '<rect x="34" y="76" width="102" height="12" fill="#C8202F" />' +
      '</svg>' +
    '</div>'
  );
}
