// Church Scheduling System - the whole app (moved out of index.html, unchanged)
(function () {
  'use strict';

  var STORAGE_KEY = 'church-scheduling-v3';
  var THEME_KEY = 'wmc-roster-theme';

  var ROLES = [
    // The 5 duty areas from our Gate 1 interview (E06, E07)
    { id: 'lit', name: 'Liturgist', slotsPerService: 1, icon: 'lit' },
    { id: 'pt', name: 'Praise team', slotsPerService: 1, icon: 'wl' },
    { id: 'sr', name: 'Scripture reader', slotsPerService: 1, icon: 'sr' },
    { id: 'us', name: 'Usher', slotsPerService: 1, icon: 'us' },
    { id: 'av', name: 'AV booth', slotsPerService: 1, icon: 'pa' }
  ];
  // Older data used 7 roles. Map them to the 5 duty areas.
  var OLD_ROLE = { wl: 'pt', pia: 'pt', pa: 'av', pc: 'av' };
  function newRoleId(id) { return OLD_ROLE[id] || id; }
  var roleMigrated = false;
  // True once if loading changed old data (so it gets saved again)
  function takeRoleMigrated() { var was = roleMigrated; roleMigrated = false; return was; }
  function linkRosters(st) {
    st.rosters = st.rosters || {};
    if (st.roster && st.roster.month) st.rosters[st.roster.month] = st.roster;
    Object.keys(st.rosters).forEach(function (m) {
      var r = st.rosters[m];
      if (!r || typeof r !== 'object' || !r.cells) delete st.rosters[m]; else r.month = m;
    });
    if (!st.rosters[st.month]) st.rosters[st.month] = { month: st.month, cells: {} };
    st.roster = st.rosters[st.month];
    return st;
  }

  function migrateRoles(st) {
    var valid = {};
    ROLES.forEach(function (r) { valid[r.id] = r.slotsPerService; });
    (st.members || []).forEach(function (m) {
      if (m.stage && OLD_STAGE[m.stage]) { m.stage = OLD_STAGE[m.stage]; roleMigrated = true; }
      if (m.gifts) { m.interests = [m.gifts, m.interests].filter(Boolean).join('; '); delete m.gifts; roleMigrated = true; }
      var before = JSON.stringify(m.roles || []);
      var out = [];
      (m.roles || []).forEach(function (r) { var n = newRoleId(r); if (valid[n] && out.indexOf(n) === -1) out.push(n); });
      m.roles = out;
      if (JSON.stringify(out) !== before) roleMigrated = true;
    });
    (st.events || []).forEach(function (e) {
      var merged = {};
      (e.roles || []).forEach(function (x) {
        var n = newRoleId(x.roleId);
        if (n !== x.roleId) roleMigrated = true;
        if (valid[n]) merged[n] = Math.max(merged[n] || 0, x.count);
      });
      e.roles = Object.keys(merged).map(function (k) { return { roleId: k, count: merged[k] }; });
    });
    var rlist = [];
    if (st.roster) rlist.push(st.roster);
    Object.keys(st.rosters || {}).forEach(function (m) { if (st.rosters[m] && st.rosters[m] !== st.roster) rlist.push(st.rosters[m]); });
    rlist.forEach(function (roster) { migrateCells(roster); });
    function migrateCells(roster) {
    if (roster && roster.cells) {
      var cells = {};
      Object.keys(roster.cells).forEach(function (k) {
        var p = k.split('|');
        var n = newRoleId(p[2]);
        if (n !== p[2]) roleMigrated = true;
        if (!valid[n]) { roleMigrated = true; return; }
        var nk = p[0] + '|' + p[1] + '|' + n + '|' + p[3];
        var isEvent = String(p[1]).indexOf('e:') === 0;
        if (!isEvent && Number(p[3]) >= valid[n]) { roleMigrated = true; return; }
        if (!(nk in cells) || (!cells[nk] && roster.cells[k])) cells[nk] = roster.cells[k];
      });
      roster.cells = cells;
    }
    }
    return st;
  }

  var SERVICES = ['7:30 am', '5:00 pm'];
  // WMC's own groups, from our Gate 1 interview (E06, 16:13–18:20)
  var STAGES = ['Sunday School', 'Youth', 'Young adults', 'Young parents', 'Adults', 'Senior adults'];
  var OLD_STAGE = { '7–12': 'Sunday School', '13–17': 'Youth', '18–25': 'Young adults', '26–40': 'Young parents', '41–60': 'Adults', '61 and above': 'Senior adults' };

  function currentMonth() {
    var now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  }

  function createEmptyState() {
    return linkRosters({
      members: [],
      away: [],
      pairs: [],
      cap: 3,
      month: currentMonth(),
      roster: null,
      rosters: {},
      serviceDays: 'sun',
      published: {},
      publishedCells: {},
      events: []
    });
  }

  // ---- Shared data (MVP): saved online in Cloudflare D1 via /api/state ----
  var sync = {
    loaded: false,
    version: 0,
    updatedBy: null,
    updatedAt: null,
    status: 'loading',   // loading | saved | saving | error | conflict
    message: '',
    timer: null,
    inFlight: false,
    pending: false
  };

  function normalizeState(parsed) {
    if (!parsed || !Array.isArray(parsed.members) || !Array.isArray(parsed.away)) {
      return createEmptyState();
    }
    return linkRosters(migrateRoles({
      members: parsed.members,
      away: parsed.away,
      pairs: Array.isArray(parsed.pairs) ? parsed.pairs : [],
      cap: clampCap(parsed.cap),
      month: typeof parsed.month === 'string' && /^\d{4}-\d{2}$/.test(parsed.month) ? parsed.month : currentMonth(),
      roster: parsed.roster && typeof parsed.roster === 'object' ? parsed.roster : null,
      rosters: parsed.rosters && typeof parsed.rosters === 'object' ? parsed.rosters : {},
      serviceDays: 'sun',
      published: parsed.published && typeof parsed.published === 'object' ? parsed.published : {},
      publishedCells: parsed.publishedCells && typeof parsed.publishedCells === 'object' ? parsed.publishedCells : {},
      events: Array.isArray(parsed.events) ? parsed.events : []
    }));
  }

  function loadState() {
    return createEmptyState();
  }

  function loadFromServer() {
    sync.status = 'loading';
    renderSyncBar();
    return fetch('/api/state', { headers: { 'accept': 'application/json' }, cache: 'no-store' })
      .then(function (res) {
        if (res.status === 401) { authLost(); return null; }
        if (res.status === 403) { checkAuth(); return null; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (body) {
        if (!body) return;
        setState(body.data ? normalizeState(body.data) : createEmptyState());
        sync.version = body.version || 0;
        sync.updatedBy = body.updatedBy || null;
        sync.updatedAt = body.updatedAt || null;
        sync.loaded = true;
        sync.status = 'saved';
        sync.message = '';
        applyVolOverlay();
        render();
        refreshVolData();
        startVolPolling();
        if (takeRoleMigrated()) saveState();
      })
      .catch(function () {
        sync.status = 'error';
        sync.message = 'Could not load the roster. Check your internet connection, then reload the page.';
        renderSyncBar();
        var view = document.getElementById('app-view');
        if (view && !sync.loaded) {
          view.innerHTML = '<div class="empty-note">Could not load the church data. Check your internet connection and <a href="">reload the page</a>.</div>';
        }
      });
  }

  function saveState() {
    if (!sync.loaded) return;
    sync.status = 'saving';
    renderSyncBar();
    clearTimeout(sync.timer);
    sync.timer = setTimeout(pushToServer, 600);
  }

  function pushToServer() {
    if (sync.inFlight) { sync.pending = true; return; }
    sync.inFlight = true;
    fetch('/api/state', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: state, version: sync.version })
    })
      .then(function (res) {
        return res.json().then(function (body) { return { res: res, body: body }; });
      })
      .then(function (r) {
        if (r.res.ok) {
          sync.version = r.body.version;
          sync.updatedBy = r.body.updatedBy || null;
          sync.updatedAt = r.body.updatedAt || null;
          sync.status = 'saved';
          sync.message = '';
        } else if (r.res.status === 401) {
          sync.pending = false;
          authLost();
        } else if (r.res.status === 403) {
          sync.pending = false;
          checkAuth();
        } else if (r.res.status === 409) {
          setState(r.body.data ? normalizeState(r.body.data) : createEmptyState());
          applyVolOverlay();
          sync.version = r.body.version || 0;
          sync.updatedBy = r.body.updatedBy || null;
          sync.status = 'conflict';
          sync.message = (r.body.updatedBy ? r.body.updatedBy : 'Someone else') + ' changed the data at the same time. You are now seeing the latest version; please redo your last change.';
          sync.pending = false;
          render();
        } else {
          throw new Error('HTTP ' + r.res.status);
        }
      })
      .catch(function () {
        sync.status = 'error';
        sync.message = 'Your last change was not saved. Check your internet connection.';
      })
      .then(function () {
        sync.inFlight = false;
        renderSyncBar();
        if (sync.pending) { sync.pending = false; pushToServer(); }
      });
  }

  function renderSyncBar() {
    var bar = document.getElementById('sync-bar');
    if (!bar) return;
    var label = {
      loading: 'Loading church data…',
      saved: 'All changes saved',
      saving: 'Saving…',
      error: 'Not saved',
      conflict: 'Updated by someone else'
    }[sync.status] || '';
    if (sync.status === 'saved' && sync.updatedBy && sync.updatedAt) {
      label += '. Last saved by ' + escapeHtml(sync.updatedBy) + ', ' + escapeHtml(fmtWhen(sync.updatedAt));
    }
    var who = auth.user
      ? 'Signed in as <strong>' + escapeHtml(auth.user.fullName) + '</strong> <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">Log out</button>'
      : '';
    bar.className = 'sync-bar sync-' + sync.status;
    bar.innerHTML =
      '<div class="sync-row"><span class="sync-dot" aria-hidden="true"></span><span>' + label + '</span>' +
      (sync.status === 'error' && sync.loaded ? ' <button type="button" class="btn btn-secondary btn-sm" id="sync-retry-btn">Try again</button>' : '') +
      '<span class="sync-who">' + who + '</span></div>' +
      (sync.message ? '<div class="sync-msg">' + escapeHtml(sync.message) + '</div>' : '');
  }

  function clampCap(val) {
    var n = parseInt(val, 10);
    if (isNaN(n)) return 3;
    if (n < 1) return 1;
    if (n > 8) return 8;
    return n;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toIsoDate(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function parseIso(iso) {
    var parts = iso.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function getSundaysOfMonth(monthStr) {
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

  function formatMonthTitle(monthStr) {
    if (zhDates()) return ZH_FMT.formatMonthTitle(monthStr);
    var parts = monthStr.split('-').map(Number);
    var dt = new Date(parts[0], parts[1] - 1, 1);
    return dt.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  }

  function formatShortSun(iso) {
    if (zhDates()) return ZH_FMT.formatShortSun(iso);
    var dt = parseIso(iso);
    var day = dt.getDate();
    var mon = dt.toLocaleDateString('en-GB', { month: 'short' });
    var wd = dt.toLocaleDateString('en-GB', { weekday: 'short' });
    return wd + ', ' + day + ' ' + mon;
  }

  function formatLongDate(iso) {
    if (zhDates()) return ZH_FMT.formatLongDate(iso);
    var dt = parseIso(iso);
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // Liturgical season calculation (Advent & Christmas from date; others Ordinary Time)
  function getLiturgicalInfo(iso) {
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

  function renderAdventWreathSvg(litCount) {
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

  function renderRoleIcon(iconId) {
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
      default:
        return '';
    }
  }

  function renderDoveSvg() {
    return '<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 17c4-7 10-8 14-3 2-5 6-8 10-8-1 5-3 9-7 11 3 1 5 3 6 6-4 1-8 0-11-2-3 2-8 2-12-4z"/>' +
      '<circle cx="21" cy="12" r="1" fill="currentColor"/>' +
      '</svg>';
  }

  /* Echoes the tall twin-spired church tower with the red cross from the WMC Sibu logo */
  function renderTowerWatermarkSvg(isCard) {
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

  function getRoleById(roleId) {
    return ROLES.find(function (r) { return r.id === roleId; });
  }

  function getMemberById(memberId) {
    return state.members.find(function (m) { return m.id === memberId; }) || null;
  }

  // Special arrangements (US8): partners linked as 'together' or 'apart'
  function getPartners(memberId, type) {
    return (state.pairs || []).filter(function (p) {
      return p.type === type && (p.a === memberId || p.b === memberId);
    }).map(function (p) {
      return p.a === memberId ? p.b : p.a;
    }).filter(function (id) { return !!getMemberById(id); });
  }

  // Which services a member can usually serve (0 = 7:30 am, 1 = 5:00 pm). Missing = both.
  function servesAt(member, sIdx) {
    if (typeof sIdx !== 'number') return true; // events: anyone with the role
    return !member.services || member.services.length === 0 || member.services.indexOf(sIdx) !== -1;
  }

  function serviceLabel(member) {
    if (!member.services || member.services.length !== 1) return '';
    return member.services[0] === 0 ? 'Morning only' : 'Evening only';
  }

  function isOnBreak(memberId) {
    var m = getMemberById(memberId);
    return !!(m && m.onBreak);
  }

  function isMemberAwayOnDate(memberId, isoDate) {
    return state.away.some(function (a) {
      return a.memberId === memberId && a.from <= isoDate && isoDate <= a.to;
    }) || volAwayHas(memberId, isoDate);
  }

  function makeSlotKey(date, serviceIndex, roleId, slotIndex) {
    return date + '|' + serviceIndex + '|' + roleId + '|' + slotIndex;
  }

  function parseSlotKey(key) {
    var parts = key.split('|');
    return {
      date: parts[0],
      serviceIndex: /^\d+$/.test(parts[1]) ? Number(parts[1]) : parts[1],
      roleId: parts[2],
      slotIndex: Number(parts[3])
    };
  }

  // ---- Sundays plus special events (any day) ----
  function isSundayIso(iso) { return parseIso(iso).getDay() === 0; }

  function eventsInMonth(monthStr) {
    return (state.events || []).filter(function (e) { return e.date.slice(0, 7) === monthStr; })
      .sort(function (a, b) { return (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')); });
  }

  function allDaysOfMonth(monthStr) {
    var p = monthStr.split('-').map(Number);
    var n = new Date(p[0], p[1], 0).getDate();
    var out = [];
    for (var d = 1; d <= n; d++) out.push(monthStr + '-' + String(d).padStart(2, '0'));
    return out;
  }

  // The two regular services are on Sundays only. Other days have only the services and events an admin adds.
  function servicesEveryDay() { return false; }

  function getRosterDates(monthStr) {
    var dates = (servicesEveryDay() ? allDaysOfMonth(monthStr) : getSundaysOfMonth(monthStr)).slice();
    eventsInMonth(monthStr).forEach(function (e) { if (dates.indexOf(e.date) === -1) dates.push(e.date); });
    return dates.sort();
  }

  // The services on a date: the two Sunday services, plus any events that day
  function getServicesForDate(date) {
    var out = [];
    if (isSundayIso(date) || servicesEveryDay()) {
      SERVICES.forEach(function (label, i) {
        out.push({ sid: i, label: label, roles: ROLES.map(function (r) { return { role: r, count: r.slotsPerService }; }) });
      });
    }
    (state.events || []).filter(function (e) { return e.date === date; }).forEach(function (e) {
      out.push({
        sid: 'e:' + e.id,
        label: e.name + (e.time ? ' · ' + e.time : ''),
        isEvent: true,
        event: e,
        roles: (e.roles || []).map(function (x) { return { role: getRoleById(x.roleId), count: x.count }; })
          .filter(function (x) { return x.role && x.count > 0; })
      });
    });
    return out;
  }

  function serviceLabelFor(date, sid) {
    var svc = getServicesForDate(date).find(function (x) { return String(x.sid) === String(sid); });
    return svc ? (svc.isEvent ? svc.label : svc.label + ' service') : '';
  }

  function getRosterSlotKeys(monthStr) {
    var keys = [];
    getRosterDates(monthStr).forEach(function (date) {
      getServicesForDate(date).forEach(function (svc) {
        svc.roles.forEach(function (rc) {
          for (var i = 0; i < rc.count; i++) {
            keys.push(makeSlotKey(date, svc.sid, rc.role.id, i));
          }
        });
      });
    });
    return keys;
  }

  function computeDutyCounts(roster) {
    var counts = {};
    state.members.forEach(function (m) { counts[m.id] = 0; });
    if (!roster || !roster.cells) return counts;
    Object.keys(roster.cells).forEach(function (key) {
      var memberId = roster.cells[key];
      if (memberId && counts[memberId] !== undefined) {
        counts[memberId] += 1;
      }
    });
    return counts;
  }

  function computeSundayCounts(roster, isoDate) {
    var counts = {};
    if (!roster || !roster.cells) return counts;
    Object.keys(roster.cells).forEach(function (key) {
      if (key.indexOf(isoDate + '|') === 0) {
        var memberId = roster.cells[key];
        if (memberId) {
          counts[memberId] = (counts[memberId] || 0) + 1;
        }
      }
    });
    return counts;
  }

  function getSlotWarnings(slotKey, roster, dutyCounts, sundayCountsByDate) {
    if (!roster || !roster.cells) return [];
    var memberId = roster.cells[slotKey];
    if (!memberId) return [];

    var info = parseSlotKey(slotKey);
    var member = getMemberById(memberId);
    if (!member) {
      return ['Member was deleted'];
    }

    var warnings = [];
    if (member.roles.indexOf(info.roleId) === -1) {
      warnings.push("Doesn't have that role ticked");
    }
    if (isMemberAwayOnDate(member.id, info.date)) {
      warnings.push('Absent on this date');
    }
    if (!servesAt(member, info.serviceIndex)) {
      warnings.push('Not available for the ' + SERVICES[info.serviceIndex] + ' service');
    }
    if ((dutyCounts[member.id] || 0) > state.cap) {
      warnings.push('Over the monthly limit (' + dutyCounts[member.id] + '/' + state.cap + ')');
    }
    var sunMap = sundayCountsByDate[info.date] || {};
    if ((sunMap[member.id] || 0) > 1) {
      warnings.push('Already serving this Sunday');
    }
    if (member.onBreak) {
      warnings.push('Paused from serving');
    }
    getPartners(member.id, 'apart').forEach(function (pid) {
      if ((sunMap[pid] || 0) > 0) {
        warnings.push('Should be kept apart from ' + getMemberById(pid).name);
      }
    });
    getPartners(member.id, 'together').forEach(function (pid) {
      if (!(sunMap[pid] || 0)) {
        warnings.push('Should serve with ' + getMemberById(pid).name);
      }
    });
    return warnings;
  }

  // Core roster generation rules (Section 5)
  function generateRosterForMonth(monthStr) {
    var sundays = getRosterDates(monthStr);
    var cells = {};
    var dutyCounts = {};
    state.members.forEach(function (m) { dutyCounts[m.id] = 0; });
    getRosterSlotKeys(monthStr).forEach(function (k) { cells[k] = null; });

    // Days that have passed keep who was on them; only today onwards is filled again
    var today = toIsoDate(new Date());
    var old = state.rosters && state.rosters[monthStr];
    var past = sundays.filter(function (d) { return d < today; });
    if (old && old.cells) {
      past.forEach(function (d) {
        Object.keys(old.cells).forEach(function (k) {
          if (k.indexOf(d + '|') === 0 && k in cells && old.cells[k]) {
            cells[k] = old.cells[k];
            dutyCounts[old.cells[k]] = (dutyCounts[old.cells[k]] || 0) + 1;
          }
        });
      });
    }
    // Fill Sundays first, then event days, then other days, so the monthly limit is spent where it matters most
    var hasEvent = function (d) { return (state.events || []).some(function (e) { return e.date === d; }); };
    var rank = function (d) { return isSundayIso(d) || hasEvent(d) ? 0 : 1; };
    var order = sundays.filter(function (d) { return d >= today; }).sort(function (a, b) { return (rank(a) - rank(b)) || a.localeCompare(b); });

    order.forEach(function (date) {
      var assignedThisSunday = {};
      // On weekdays, an event the coordinator added is filled before the regular services
      var svcs = getServicesForDate(date);
      if (!isSundayIso(date)) svcs = svcs.filter(function (x) { return x.isEvent; }).concat(svcs.filter(function (x) { return !x.isEvent; }));
      svcs.forEach(function (svc) {
        var sIdx = svc.sid;
        svc.roles.forEach(function (rc) {
          var role = rc.role;
          for (var slotIdx = 0; slotIdx < rc.count; slotIdx++) {
            var key = makeSlotKey(date, sIdx, role.id, slotIdx);
            var candidates = state.members.filter(function (m) {
              return (
                m.roles.indexOf(role.id) !== -1 &&
                servesAt(m, sIdx) &&
                !isMemberAwayOnDate(m.id, date) &&
                (dutyCounts[m.id] || 0) < state.cap &&
                !assignedThisSunday[m.id] &&
                !m.onBreak &&
                !getPartners(m.id, 'apart').some(function (pid) { return assignedThisSunday[pid]; })
              );
            });

            if (candidates.length === 0) {
              cells[key] = null;
              continue;
            }

            // Randomize order first so ties break at random, then sort by fewest duties
            candidates.sort(function () { return Math.random() - 0.5; });
            // Members whose 'serve together' partner is already on this Sunday come first
            var partnerHere = function (m) {
              var partners = getPartners(m.id, 'together');
              if (partners.some(function (pid) { return assignedThisSunday[pid]; })) return 0;
              // Partner cannot serve this Sunday: pick this member only if nobody else fits
              if (partners.some(function (pid) { return isMemberAwayOnDate(pid, date) || isOnBreak(pid) || (dutyCounts[pid] || 0) >= state.cap; })) return 2;
              return 1;
            };
            candidates.sort(function (a, b) {
              return (partnerHere(a) - partnerHere(b)) || ((dutyCounts[a.id] || 0) - (dutyCounts[b.id] || 0));
            });

            var chosen = candidates[0];
            cells[key] = chosen.id;
            dutyCounts[chosen.id] = (dutyCounts[chosen.id] || 0) + 1;
            assignedThisSunday[chosen.id] = true;
          }
        });
      });
    });

    // Only days from today onwards: past days keep who served
    repairTogetherPairs(order, cells, dutyCounts);

    return {
      month: monthStr,
      cells: cells
    };
  }

  // After filling, try to bring 'serve together' partners onto the same Sunday
  // by giving the missing partner a slot held by someone with no arrangement.
  function repairTogetherPairs(sundays, cells, dutyCounts) {
    (state.pairs || []).filter(function (p) { return p.type === 'together'; }).forEach(function (pair) {
      sundays.forEach(function (date) {
        var keys = Object.keys(cells).filter(function (k) { return k.indexOf(date + '|') === 0; });
        var here = {};
        keys.forEach(function (k) { if (cells[k]) here[cells[k]] = true; });
        var missing = null;
        if (here[pair.a] && !here[pair.b]) missing = pair.b;
        if (here[pair.b] && !here[pair.a]) missing = pair.a;
        var mm = missing ? getMemberById(missing) : null;
        if (!mm || mm.onBreak || isMemberAwayOnDate(mm.id, date) || (dutyCounts[mm.id] || 0) >= state.cap) return;
        if (getPartners(mm.id, 'apart').some(function (pid) { return here[pid]; })) return;
        var linked = function (id) {
          return (state.pairs || []).some(function (p) { return p.a === id || p.b === id; });
        };
        var slot = keys.find(function (k) {
          var info = parseSlotKey(k);
          return mm.roles.indexOf(info.roleId) !== -1 && servesAt(mm, info.serviceIndex) && (!cells[k] || !linked(cells[k]));
        });
        if (!slot) return;
        if (cells[slot]) dutyCounts[cells[slot]] = (dutyCounts[cells[slot]] || 1) - 1;
        cells[slot] = mm.id;
        dutyCounts[mm.id] = (dutyCounts[mm.id] || 0) + 1;
      });
    });
  }

  function buildWhatsAppText(roster) {
    return inEnglish(buildWhatsAppTextInEnglish, this, arguments);
  }
  function buildWhatsAppTextInEnglish(roster) {
    var monthTitle = formatMonthTitle(roster.month);
    var sundays = getRosterDates(roster.month);
    var lines = ['*WMC Worship Roster – ' + monthTitle + '*', ''];

    sundays.forEach(function (date) {
      if (!isSundayIso(date) && !Object.keys(roster.cells).some(function (k) { return k.indexOf(date + '|') === 0 && roster.cells[k]; })) return;
      lines.push('*' + formatShortSun(date) + '*');
      getServicesForDate(date).forEach(function (svc) {
        var sIdx = svc.sid;
        lines.push('_' + svc.label + '_');
        svc.roles.forEach(function (rc) {
          var role = rc.role;
          var names = [];
          for (var i = 0; i < rc.count; i++) {
            var key = makeSlotKey(date, sIdx, role.id, i);
            var memberId = roster.cells[key];
            var member = memberId ? getMemberById(memberId) : null;
            names.push(member ? member.name : 'TBC');
          }
          lines.push('• ' + role.name + ': ' + names.join(', '));
        });
      });
      lines.push('');
    });

    lines.push("Can't make it? Please tell the coordinator early so we can arrange a replacement. Thank you for serving!");
    return lines.join('\n');
  }

  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function shortDate(iso) {
    if (zhDates()) return ZH_FMT.shortDate(iso);
    return parseIso(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function buildRosterPdf(roster) {
    return inEnglish(buildRosterPdfInEnglish, this, arguments);
  }
  function buildRosterPdfInEnglish(roster) {
    var J = window.jspdf && window.jspdf.jsPDF;
    if (!J) return null;
    var doc = new J({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    if (typeof doc.autoTable !== 'function') return null;
    var W = 297;
    var sundays = getSundaysOfMonth(roster.month);
    var monthTitle = formatMonthTitle(roster.month);

    // Header band
    doc.setFillColor(30, 77, 183);
    doc.rect(0, 0, W, 27, 'F');
    doc.setFillColor(200, 32, 47);
    doc.rect(0, 27, W, 1.2, 'F');
    var logo = document.querySelector('.brand-logo');
    if (logo && logo.src) {
      try {
        doc.setFillColor(255, 255, 255);
        doc.circle(19, 13.5, 9.6, 'F');
        doc.addImage(logo.src, 'PNG', 10, 4.5, 18, 18);
      } catch (err) { /* logo is optional */ }
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.text('Worship Roster - ' + monthTitle, 33, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.text('Wesley Methodist Church Sibu   |   Services at 7:30 am and 5:00 pm', 33, 20.5);

    // Table
    var head1 = [{ content: 'Duty', rowSpan: 2, styles: { valign: 'middle', halign: 'left' } }];
    var head2 = [];
    sundays.forEach(function (d) {
      head1.push({ content: formatShortSun(d) + '\n' + getLiturgicalInfo(d).name, colSpan: 2, styles: { halign: 'center' } });
      head2.push('7:30 am', '5:00 pm');
    });
    var body = [];
    ROLES.forEach(function (role) {
      for (var i = 0; i < role.slotsPerService; i++) {
        var row = [role.name + (role.slotsPerService > 1 ? ' ' + (i + 1) : '')];
        sundays.forEach(function (d) {
          SERVICES.forEach(function (_, sIdx) {
            var mid = roster.cells[makeSlotKey(d, sIdx, role.id, i)];
            var m = mid ? getMemberById(mid) : null;
            row.push(m ? m.name : 'Needs someone');
          });
        });
        body.push(row);
      }
    });

    doc.autoTable({
      head: [head1, head2],
      body: body,
      startY: 33,
      margin: { left: 10, right: 10 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 10.5, cellPadding: 3.4, lineColor: [200, 214, 240], lineWidth: 0.2, textColor: [20, 27, 45], valign: 'middle', halign: 'center' },
      headStyles: { fillColor: [30, 77, 183], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 10.5 },
      columnStyles: (function () {
        var cs = { 0: { fontStyle: 'bold', halign: 'left', cellWidth: 34, fillColor: [238, 243, 252] } };
        var each = (W - 20 - 34) / Math.max(1, sundays.length * 2);
        for (var ci = 1; ci <= sundays.length * 2; ci++) cs[ci] = { cellWidth: each };
        return cs;
      })(),
      alternateRowStyles: { fillColor: [248, 250, 254] },
      didParseCell: function (data) {
        if (data.section === 'head' && data.row.index === 0 && data.column.index > 0) {
          data.cell.styles.cellPadding = { top: 3.6, bottom: 2.2, left: 2, right: 2 };
        }
        if (data.section === 'head' && data.row.index === 1) {
          data.cell.styles.fillColor = [21, 57, 140];
          data.cell.styles.fontSize = 9.5;
        }
        if (data.section === 'body' && data.column.index > 0 && data.cell.raw === 'Needs someone') {
          data.cell.styles.fillColor = [255, 245, 222];
          data.cell.styles.textColor = [107, 61, 0];
          data.cell.styles.fontStyle = 'bold';
        }
      },
      didDrawCell: function (data) {
        if (data.section === 'head' && data.row.index === 0 && data.column.index > 0) {
          var d = sundays[Math.floor((data.column.index - 1) / 2)];
          if (!d) return;
          var c = hexToRgb(getLiturgicalInfo(d).swatch);
          doc.setFillColor(c[0], c[1], c[2]);
          doc.rect(data.cell.x, data.cell.y, data.cell.width, 1.8, 'F');
        }
      }
    });

    // Other days: weekday services that have someone on them, and special events (a small table)
    var otherRows = [];
    allDaysOfMonth(roster.month).forEach(function (d) {
      getServicesForDate(d).forEach(function (svc) {
        if (isSundayIso(d) && !svc.isEvent) return;
        var parts = [], filled = 0, missing = [];
        svc.roles.forEach(function (rc) {
          var names = [];
          for (var k2 = 0; k2 < rc.count; k2++) {
            var mid = roster.cells[makeSlotKey(d, svc.sid, rc.role.id, k2)];
            var m = mid ? getMemberById(mid) : null;
            if (m) { names.push(m.name); filled++; }
          }
          if (names.length) parts.push(rc.role.name + ': ' + names.join(', '));
          if (names.length < rc.count) missing.push(rc.role.name);
        });
        if (!svc.isEvent && !filled) return; // empty weekday services are left out
        var who = parts.join('   ') + (missing.length ? (parts.length ? '   ' : '') + 'Needs someone: ' + missing.join(', ') : '');
        otherRows.push([formatShortSun(d), svc.isEvent ? svc.label : svc.label + ' service', who, missing.length ? 1 : 0]);
      });
    });
    var y = doc.lastAutoTable.finalY + 8;
    if (otherRows.length) {
      if (y > 180) { doc.addPage(); y = 18; }
      doc.setTextColor(20, 27, 45);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('Other days', 10, y);
      doc.autoTable({
        head: [['Date', 'Service', 'Who is serving']],
        body: otherRows.map(function (r) { return r.slice(0, 3); }),
        startY: y + 2.5,
        margin: { left: 10, right: 10, bottom: 14 },
        theme: 'grid',
        styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2.4, lineColor: [200, 214, 240], lineWidth: 0.2, textColor: [20, 27, 45], valign: 'middle' },
        headStyles: { fillColor: [30, 77, 183], textColor: [255, 255, 255], fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 30, fontStyle: 'bold' }, 1: { cellWidth: 50 } },
        didParseCell: function (data) {
          if (data.section === 'body' && data.column.index === 2 && otherRows[data.row.index][3]) {
            data.cell.styles.fillColor = [255, 245, 222];
            data.cell.styles.textColor = [107, 61, 0];
          }
        }
      });
      y = doc.lastAutoTable.finalY + 6;
    }

    // Footer on every page
    var pages = doc.getNumberOfPages();
    var printed = 'Printed ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    for (var pg = 1; pg <= pages; pg++) {
      doc.setPage(pg);
      doc.setDrawColor(200, 214, 240);
      doc.setLineWidth(0.3);
      doc.line(10, 199, W - 10, 199);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(70, 83, 112);
      doc.text("Can't make it? Tell the coordinator as early as you can. Thank you for serving!", 10, 204);
      doc.text(printed + (pages > 1 ? '   |   Page ' + pg + ' of ' + pages : ''), W - 10, 204, { align: 'right' });
    }
    return doc;
  }

  var downloadsPromise = null;
  function getDownloads() {
    if (!downloadsPromise && window.claude && typeof window.claude.use === 'function') {
      downloadsPromise = window.claude.use('downloads').catch(function () { return null; });
    }
    return downloadsPromise || Promise.resolve(null);
  }
  getDownloads();

  // Application State
  var state = loadState();
  function setState(s) { state = s; }
  var ui = {
    route: 'roster',
    justGenerated: false,
    editingSlotKey: null,
    lastFocusedElement: null,
    confirmDeleteMemberId: null,
    editRolesMemberId: null,
    memberSearch: '',
    pairA: '',
    pairB: '',
    pairType: 'together',
    pairError: '',
    confirmReset: false,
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

  var resetTimer = null;
  var deleteTimer = null;

  function getRouteFromHash() {
    var hash = window.location.hash.replace('#', '');
    if (hash === 'members' || hash === 'availability' || hash === 'roster' || hash === 'profile') {
      return hash;
    }
    if (hash === 'coordinators' && auth.user && auth.user.isAdmin) {
      return hash;
    }
    return 'roster';
  }

  function syncNavTabs() {
    var tabs = document.querySelectorAll('.nav-tab');
    tabs.forEach(function (tab) {
      if (tab.getAttribute('data-route') === ui.route) {
        tab.setAttribute('aria-current', 'page');
      } else {
        tab.removeAttribute('aria-current');
      }
    });
  }

  // Draws the coordinator screen for the current route (renderSignedIn and render wrap it)
  function renderScreens() {
    ui.route = getRouteFromHash();
    syncNavTabs();

    var container = document.getElementById('app-view');
    if (!container) return;

    if (ui.route === 'members') {
      container.innerHTML = renderMembersScreen();
    } else if (ui.route === 'availability') {
      container.innerHTML = renderAvailabilityScreen();
    } else if (ui.route === 'profile') {
      container.innerHTML = renderProfileScreen();
    } else if (ui.route === 'coordinators') {
      container.innerHTML = renderCoordinatorsScreen();
    } else {
      container.innerHTML = renderRosterScreen();
    }

    if (ui.editingSlotKey) {
      renderSlotModal();
    }
  }

  function renderRosterScreen() {
    var hasMatchingRoster = Boolean(state.roster && state.roster.month === state.month);
    var activeRoster = hasMatchingRoster ? state.roster : null;
    var sundays = getRosterDates(state.month);
    var calDate = pickCalDate(state.month, sundays);

    var controlsHtml =
      '<section class="panel" aria-label="Roster settings">' +
        '<div class="controls-grid">' +
          '<div class="field">' +
            '<label for="cap-input">Max duties per person each month</label>' +
            '<input id="cap-input" class="input" type="number" min="1" max="8" value="' + escapeHtml(state.cap) + '" />' +
          '</div>' +
          '<div>' +
            '<button type="button" id="generate-btn" class="btn btn-primary btn-generate' + (ui.justGenerated ? ' shine' : '') + '" style="width: 100%;">' +
              (activeRoster && Object.keys(activeRoster.cells).some(function (k) { return activeRoster.cells[k]; }) ? 'Generate again' : 'Generate roster') +
            '</button>' +
          '</div>' +
        '</div>' +
      '</section>';

    var noMembersNote = state.members.length === 0
      ? '<div class="notice-bar" role="status">No members yet. Add members on the <a href="#members">Members</a> page, then generate the roster.</div>'
      : '';
    controlsHtml = noMembersNote + controlsHtml;

    if (!activeRoster) {
      return (
        controlsHtml +
        '<section class="empty-window" aria-label="Empty roster">' +
          renderTowerWatermarkSvg(false) +
          '<h2 style="font-size:1.35rem;">No roster for ' + escapeHtml(formatMonthTitle(state.month)) + ' yet</h2>' +
          '<p style="color: var(--text-muted); max-width: 38ch;">' +
            'Generate the roster to fill every Sunday service fairly. Absence dates and monthly limits are respected.' +
          '</p>' +
          '<p style="color: var(--text-muted);">Add any special events on the calendar first, then tap <strong>Generate roster</strong> above.</p>' +
        '</section>' +
        coordCalendarHtml(null) +
        dayPanelHtml(calDate, '', false)
      );
    }

    // Compute roster metrics
    var allKeys = getRosterSlotKeys(state.month);
    var dutyCounts = computeDutyCounts(activeRoster);
    var sundayCountsByDate = {};
    sundays.forEach(function (date) {
      sundayCountsByDate[date] = computeSundayCounts(activeRoster, date);
    });

    var filledCount = 0;
    var emptyCount = 0;
    var warningSlotsCount = 0;

    allKeys.forEach(function (key) {
      var mId = activeRoster.cells[key];
      if (mId) {
        filledCount += 1;
        var w = getSlotWarnings(key, activeRoster, dutyCounts, sundayCountsByDate);
        if (w.length > 0) warningSlotsCount += 1;
      } else {
        emptyCount += 1;
      }
    });

    var needLookCount = warningSlotsCount;
    var maxDuties = 0;
    var notServingCount = 0;
    state.members.forEach(function (m) {
      var c = dutyCounts[m.id] || 0;
      if (c > maxDuties) maxDuties = c;
      if (c === 0) notServingCount += 1;
    });

    // Simple roster summary: one headline, a progress bar, and only the to-dos that apply.
    var totalSlots = allKeys.length;
    var pct = totalSlots ? Math.round(filledCount / totalSlots * 100) : 0;
    var overCapCount = state.members.filter(function (m) { return (dutyCounts[m.id] || 0) > state.cap; }).length;
    var todo = [];
    if (emptyCount > 0) {
      todo.push('<li><strong>' + emptyCount + (emptyCount === 1 ? ' role still needs a person.' : ' roles still need a person.') + '</strong> Tap a box that says "Not assigned" to choose one.</li>');
    }
    if (needLookCount > 0) {
      todo.push('<li><strong>' + needLookCount + (needLookCount === 1 ? ' role to check.' : ' roles to check.') + '</strong> Look for "! Check": the person may be away or already serving that Sunday.</li>');
    }
    if (overCapCount > 0) {
      todo.push('<li><strong>' + overCapCount + (overCapCount === 1 ? ' person has' : ' people have') + ' more than ' + state.cap + ' duties this month.</strong> Swap some of their roles to someone else.</li>');
    }
    // The "roles filled" box was removed: with services every day the count was not useful.
    var summaryHtml = '<div class="summary-anchor" hidden></div>';

    var celebrationHtml = '';
    if (emptyCount === 0 && warningSlotsCount === 0 && allKeys.length > 0) {
      celebrationHtml =
        '<div class="celebration-banner" role="status">' +
          renderDoveSvg() +
          '<span>Every slot is filled. <span class="font-script">Wesley</span> volunteers, thank you for serving!</span>' +
        '</div>';
    }

    // Sunday Cards (Royal blue header + thin liturgical colour stripe + church tower watermark)
    var cardsHtml = sundays.filter(function (d) { return d === calDate; }).map(function (date, idx) {
      var lit = getLiturgicalInfo(date);
      var wreathHtml = lit.adventNum > 0
        ? '<div class="wreath-wrap">' + renderAdventWreathSvg(lit.adventNum) + '</div>'
        : '';

      var servicesHtml = getServicesForDate(date).map(function (svc) {
        var svcLabel = svc.label;
        var sIdx = svc.sid;
        var slotTotal = svc.roles.reduce(function (n, rc) { return n + rc.count; }, 0);
        var rowsHtml = svc.roles.map(function (rc) {
          var role = rc.role;
          var out = '';
          for (var slotIdx = 0; slotIdx < rc.count; slotIdx++) {
            var key = makeSlotKey(date, sIdx, role.id, slotIdx);
            var memberId = activeRoster.cells[key];
            var member = memberId ? getMemberById(memberId) : null;
            var warnings = memberId ? getSlotWarnings(key, activeRoster, dutyCounts, sundayCountsByDate) : [];
            var roleLabel = rc.count > 1 ? role.name + ' ' + (slotIdx + 1) : role.name;

            var btnClass = 'slot-btn';
            if (!memberId) btnClass += ' slot-btn--empty';
            else if (warnings.length > 0) btnClass += ' slot-btn--warn';

            var personText = !memberId
              ? 'Not assigned'
              : (member ? escapeHtml(member.name) : 'Deleted member');

            var warnNote = warnings.length > 0
              ? '<div class="warn-note">' + escapeHtml(warnings.join(' · ')) + '</div>'
              : '';

            var rightSide = !memberId
              ? '<span class="slot-right" style="font-weight:700;font-size:0.88rem;">Assign</span>'
              : (warnings.length > 0
                ? '<span class="slot-right"><span class="warn-badge" title="' + escapeHtml(warnings.join('; ')) + '">! Check</span></span>'
                : '<span class="slot-right" style="color:var(--text-muted);font-size:0.86rem;">Edit</span>');

            out +=
              '<button type="button" class="' + btnClass + '" data-slot-key="' + escapeHtml(key) + '" aria-label="' + escapeHtml(roleLabel + ', ' + svcLabel + ', ' + formatShortSun(date) + ': ' + (member ? member.name : 'Not assigned')) + '">' +
                '<div class="slot-left">' +
                  renderRoleIcon(role.icon) +
                  '<div style="min-width:0;">' +
                    '<div class="slot-role">' + escapeHtml(roleLabel) + '</div>' +
                    '<div class="slot-person">' + personText + '</div>' +
                    warnNote +
                  '</div>' +
                '</div>' +
                rightSide +
              '</button>';
          }
          return out;
        }).join('');

        return (
          '<div class="service-block">' +
            '<div class="service-heading">' +
              '<span>' + escapeHtml(svcLabel) + (svc.isEvent ? '' : ' Service') + '</span>' +
              '<span style="font-family:Atkinson Hyperlegible,sans-serif;text-transform:none;letter-spacing:0;font-size:0.85rem;color:var(--text-muted);">' + slotTotal + (slotTotal === 1 ? ' slot' : ' slots') + '</span>' +
            '</div>' +
            '<div class="slots-list">' + rowsHtml + '</div>' +
          '</div>'
        );
      }).join('');

      return (
        '<article class="sunday-card' + (ui.justGenerated ? ' animate-reveal' : '') + '" style="--card-index:' + idx + ';">' +
          '<div class="liturgical-stripe" style="background:' + lit.swatch + ';" aria-hidden="true"></div>' +
          '<div class="card-header-blue">' +
            '<div class="arch-date">' + escapeHtml(formatShortSun(date)) + '</div>' +
            '<div class="arch-season">' +
              '<span class="season-swatch" style="background:' + lit.swatch + ';" aria-hidden="true"></span>' +
              '<span>' + escapeHtml(isSundayIso(date) ? lit.name : ((state.events || []).some(function (e) { return e.date === date && !/^Service( \d+)?$/.test(e.name); }) ? 'Special event' : 'Weekday services')) + '</span>' +
            '</div>' +
            wreathHtml +
          '</div>' +
          '<div class="card-body">' +
            renderTowerWatermarkSvg(true) +
            '<div class="services-grid">' + servicesHtml + '</div>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    // Workload panel
    var sortedMembers = state.members.slice().sort(function (a, b) {
      var diff = (dutyCounts[b.id] || 0) - (dutyCounts[a.id] || 0);
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
    var maxScale = Math.max(state.cap, maxDuties, 1);

    var workloadRows = sortedMembers.map(function (m) {
      var c = dutyCounts[m.id] || 0;
      var pct = Math.min(100, Math.round((c / maxScale) * 100));
      var isOver = c > state.cap;
      return (
        '<div class="workload-row">' +
          '<span class="workload-name" title="' + escapeHtml(m.name) + '">' + escapeHtml(m.name) + '</span>' +
          '<div class="workload-track" aria-hidden="true">' +
            '<div class="workload-fill' + (isOver ? ' workload-fill--over' : '') + '" style="width:' + pct + '%;"></div>' +
          '</div>' +
          '<span class="workload-count' + (isOver ? ' workload-count--over' : '') + '">' + c + (isOver ? ' (!)' : '') + '</span>' +
        '</div>'
      );
    }).join('');

    // Show the workload only once someone has a duty this month (Gate 2 US7)
    var workloadPanel = maxDuties === 0 ? '' :
      '<section class="panel" aria-labelledby="workload-heading">' +
        '<h2 id="workload-heading" class="panel-title">Who is serving how often</h2>' +
        '<p class="panel-sub">Monthly limit is set to ' + state.cap + ' ' + (state.cap === 1 ? 'duty' : 'duties') + '.</p>' +
        (workloadRows ? '<div class="workload-list">' + workloadRows + '</div>' : '<p class="empty-note">No members yet.</p>') +
      '</section>';

    // WhatsApp panel
    var waText = buildWhatsAppText(activeRoster);
    var fallbackHtml = ui.copyFallbackText
      ? '<textarea id="wa-fallback-textarea" class="copy-fallback-area" readonly aria-label="Roster text to copy">' + escapeHtml(ui.copyFallbackText) + '</textarea>'
      : '';

    var ppSundays = getSundaysOfMonth(activeRoster.month);
    var ppLogo = document.querySelector('.brand-logo');
    var previewHtml =
      '<div class="pdf-preview" aria-hidden="true">' +
        '<div class="pp-band">' + (ppLogo ? '<img src="' + ppLogo.src + '" alt="">' : '') + '<b>Worship Roster - ' + escapeHtml(formatMonthTitle(activeRoster.month)) + '</b></div>' +
        '<div class="pp-grid" style="grid-template-columns:repeat(' + ppSundays.length + ',minmax(0,1fr));">' +
          ppSundays.map(function (d) {
            var lines = '';
            ROLES.forEach(function (role) {
              for (var i = 0; i < role.slotsPerService; i++) {
                var filled = SERVICES.every(function (_, sIdx) { return !!activeRoster.cells[makeSlotKey(d, sIdx, role.id, i)]; });
                lines += '<span' + (filled ? '' : ' class="tbc"') + '></span>';
              }
            });
            return '<div class="pp-col"><i style="background:' + getLiturgicalInfo(d).swatch + ';"></i><b>' + escapeHtml(formatShortSun(d)) + '</b>' + lines + '</div>';
          }).join('') +
        '</div>' +
      '</div>';

    var whatsappPanel =
      '<section class="panel" aria-labelledby="pdf-heading">' +
        '<h2 id="pdf-heading" class="panel-title">Download roster</h2>' +
        '<p class="panel-sub">A one-page PDF of the whole month. Print it for the notice board or send it to volunteers on WhatsApp.</p>' +
        previewHtml +
        '<div class="pdf-actions">' +
          '<button type="button" id="download-pdf-btn" class="btn btn-primary">Download PDF</button>' +
          (ui.pdfStatus ? '<span class="pdf-status" role="status">' + escapeHtml(ui.pdfStatus) + '</span>' : '') +
          (ui.copyStatus ? '<span class="pdf-status" role="status">' + escapeHtml(ui.copyStatus) + '</span>' : '') +
        '</div>' +
        fallbackHtml +
      '</section>';

    return (
      controlsHtml +
      summaryHtml +
      celebrationHtml +
      coordCalendarHtml(activeRoster) +
      dayPanelHtml(calDate, cardsHtml, true) +
      '<div class="lower-panels">' + workloadPanel + whatsappPanel + '</div>'
    );
  }

  function renderMembersScreen() {
    var roleChipsForm = ROLES.map(function (role) {
      var active = ui.memberFormRoles.indexOf(role.id) !== -1;
      return (
        '<button type="button" class="role-chip" data-add-role="' + role.id + '" aria-pressed="' + active + '">' +
          renderRoleIcon(role.icon) +
          '<span>' + escapeHtml(role.name) + '</span>' +
        '</button>'
      );
    }).join('');

    var stageOptions = function (selected) {
      return '<option value=""' + (selected ? '' : ' selected') + ' disabled>Choose a group</option>' + STAGES.map(function (st) {
        return '<option value="' + escapeHtml(st) + '"' + (selected === st ? ' selected' : '') + '>' + escapeHtml(st) + '</option>';
      }).join('');
    };
    var addErr = ui.memberFormErrors || {};
    var fieldErr = function (msg) { return msg ? '<span class="field-msg" role="alert">' + escapeHtml(msg) + '</span>' : ''; };
    var editErr = function (m, f) { return ui.memberEditError && ui.memberEditError.id === m.id && ui.memberEditError.field === f ? fieldErr(ui.memberEditError.msg) : ''; };
    var serviceChips = function (services, attr, memberId) {
      return SERVICES.map(function (label, sIdx) {
        var on = !!services && services.indexOf(sIdx) !== -1;
        return '<button type="button" class="role-chip" ' + attr + '="' + sIdx + '"' + (memberId ? ' data-member-id="' + escapeHtml(memberId) + '"' : '') + ' aria-pressed="' + on + '">' +
          '<span>' + (sIdx === 0 ? 'Morning, ' : 'Evening, ') + escapeHtml(label) + '</span></button>';
      }).join('');
    };

    var formHtml =
      '<section class="panel" aria-labelledby="add-member-heading">' +
        '<h2 id="add-member-heading" class="panel-title">Add Member</h2>' +
        '<form id="add-member-form" class="member-form">' +
          '<div class="form-row">' +
            '<div class="field">' +
              '<label for="member-name-input">Full name</label>' +
              '<input id="member-name-input" class="input" type="text" placeholder="e.g. Joseph Wong" value="' + escapeHtml(ui.memberFormName) + '" />' + fieldErr(addErr.name) +
            '</div>' +
            '<div class="field">' +
              '<label for="member-stage-input">Church group</label>' +
              '<select id="member-stage-input" class="input">' + stageOptions(ui.memberFormStage) + '</select>' + fieldErr(addErr.stage) +
            '</div>' +
          '</div>' +
          '<div class="field">' +
            '<label>Serving roles</label>' +
            '<div class="role-chips">' + roleChipsForm + '</div>' + fieldErr(addErr.roles) +
          '</div>' +
          '<div class="field">' +
            '<label>Usually available for</label>' +
            '<div class="role-chips">' + serviceChips(ui.memberFormServices, 'data-add-service') + '</div>' + fieldErr(addErr.services) +
            '<p class="form-note" style="margin:6px 0 0;">Tap the services this person usually comes to.</p>' +
          '</div>' +
          '<div class="field">' +
            '<label for="member-interests-input">Serving interests (optional)</label>' +
            '<input id="member-interests-input" class="input" type="text" maxlength="120" placeholder="e.g. Wants to learn AV, likes welcoming newcomers" value="' + escapeHtml(ui.memberFormInterests) + '" />' +
          '</div>' +
          '<div>' +
            '<button type="submit" class="btn btn-primary">Add Member</button>' +
          '</div>' +
          (ui.memberFormError ? '<div class="form-error" role="alert">' + escapeHtml(ui.memberFormError) + '</div>' : '') +
        '</form>' +
      '</section>';


    var sorted = state.members.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name);
    });

    var listHtml = sorted.map(function (m) {
      var isConfirming = ui.confirmDeleteMemberId === m.id;
      var isEditing = ui.editRolesMemberId === m.id;
      var tags = ROLES.filter(function (role) { return m.roles.indexOf(role.id) !== -1; }).map(function (role) {
        return '<span class="role-tag">' + renderRoleIcon(role.icon) + '<span>' + escapeHtml(role.name) + '</span></span>';
      }).join('') || '<span class="role-tag role-tag--none">No roles ticked yet</span>';
      var infoTags = '';
      if (serviceLabel(m)) infoTags += '<span class="role-tag">' + serviceLabel(m) + '</span>';
      tags = infoTags + tags;
      if (m.onBreak) tags = '<span class="break-tag">Paused, not scheduled</span>' + tags;
      var extraLine = m.interests ? 'Serving interests: ' + m.interests : '';
      var chips = ROLES.map(function (role) {
        var active = m.roles.indexOf(role.id) !== -1;
        return (
          '<button type="button" class="role-chip" data-member-id="' + escapeHtml(m.id) + '" data-toggle-role="' + role.id + '" aria-pressed="' + active + '">' +
            renderRoleIcon(role.icon) +
            '<span>' + escapeHtml(role.name) + '</span>' +
          '</button>'
        );
      }).join('');

      return (
        '<article class="member-card' + (m.onBreak && !isEditing ? ' member-card--break' : '') + '" data-member-name="' + escapeHtml(m.name.toLowerCase()) + '"' + (ui.memberSearch && m.name.toLowerCase().indexOf(ui.memberSearch.toLowerCase()) === -1 ? ' hidden' : '') + '>' +
          '<div class="member-top">' +
            '<span class="member-name">' + escapeHtml(m.name) + (m.stage ? ' <span class="member-group">· <span>' + escapeHtml(m.stage) + '</span></span>' : '') + '</span>' +
            '<div class="member-actions">' +
              '<button type="button" class="btn btn-sm btn-secondary" data-edit-roles="' + escapeHtml(m.id) + '" aria-expanded="' + isEditing + '">' + (isEditing ? 'Done' : 'Edit') + '</button>' +
            '</div>' +
          '</div>' +
          (isEditing
            ? '<div class="member-edit">' +
                '<div class="form-row">' +
                  '<div class="field"><label for="edit-name-' + escapeHtml(m.id) + '">Full name</label><input id="edit-name-' + escapeHtml(m.id) + '" class="input" type="text" data-edit-field="name" data-member-id="' + escapeHtml(m.id) + '" value="' + escapeHtml(m.name) + '" />' + editErr(m, 'name') + '</div>' +
                  '<div class="field"><label for="edit-stage-' + escapeHtml(m.id) + '">Church group</label><select id="edit-stage-' + escapeHtml(m.id) + '" class="input" data-edit-field="stage" data-member-id="' + escapeHtml(m.id) + '">' + stageOptions(m.stage) + '</select>' + editErr(m, 'stage') + '</div>' +
                '</div>' +
                '<div class="field"><label>Serving roles</label><div class="role-chips">' + chips + '</div>' + editErr(m, 'roles') + '</div>' +
                '<div class="field"><label>Usually available for</label><div class="role-chips">' + serviceChips(m.services, 'data-toggle-service', m.id) + '</div>' + editErr(m, 'services') +
                '</div>' +
                '<div class="form-row">' +
                  '<div class="field"><label for="edit-interests-' + escapeHtml(m.id) + '">Serving interests</label><input id="edit-interests-' + escapeHtml(m.id) + '" class="input" type="text" data-edit-field="interests" data-member-id="' + escapeHtml(m.id) + '" value="' + escapeHtml(m.interests || '') + '" /></div>' +
                '</div>' +
                '<div class="field"><label>Serving status</label>' +
                  '<div class="role-chips">' +
                    '<button type="button" class="role-chip" data-toggle-break="' + escapeHtml(m.id) + '" data-set="active" aria-pressed="' + !m.onBreak + '"><span>Active</span></button>' +
                    '<button type="button" class="role-chip" data-toggle-break="' + escapeHtml(m.id) + '" data-set="paused" aria-pressed="' + !!m.onBreak + '"><span>Paused</span></button>' +
                  '</div>' +
                  '<p class="panel-sub" style="margin:4px 0 0;">Pause a member who has asked for a rest. They are not scheduled until you set them back to Active.</p>' +
                '</div>' +
                '<p class="panel-sub" style="margin:0;">Changes save automatically.</p>' +
                '<div class="member-delete">' +
                  '<button type="button" class="btn btn-sm ' + (isConfirming ? 'btn-warn-solid' : 'btn-secondary') + '" data-delete-member="' + escapeHtml(m.id) + '">' +
                    (isConfirming ? 'Tap again to delete ' + escapeHtml(m.name.split(' ')[0]) : 'Delete this member') +
                  '</button>' +
                  '<span class="panel-sub">' + (isConfirming ? 'They will be removed from every roster.' : 'Removes them from the list and every roster.') + '</span>' +
                '</div>' +
              '</div>'
            : '<div class="role-tags">' + tags + '</div>' + (extraLine ? '<p class="member-extra">' + escapeHtml(extraLine) + '</p>' : '')) +

        '</article>'
      );
    }).join('');

    var pairOptions = function (selected) {
      return '<option value="">Choose a member</option>' + sorted.map(function (m) {
        return '<option value="' + escapeHtml(m.id) + '"' + (selected === m.id ? ' selected' : '') + '>' + escapeHtml(m.name) + '</option>';
      }).join('');
    };
    var pairRows = (state.pairs || []).filter(function (p) {
      return getMemberById(p.a) && getMemberById(p.b);
    }).map(function (p) {
      return (
        '<div class="pair-row">' +
          '<span class="pair-names">' + escapeHtml(getMemberById(p.a).name) + ' and ' + escapeHtml(getMemberById(p.b).name) + '</span>' +
          '<span class="pair-type' + (p.type === 'apart' ? ' pair-type--apart' : '') + '">' + (p.type === 'apart' ? 'Keep apart' : 'Serve together') + '</span>' +
          '<button type="button" class="btn btn-sm btn-quiet" data-remove-pair="' + escapeHtml(p.id) + '">Remove</button>' +
        '</div>'
      );
    }).join('');
    var pairsHtml =
      '<section class="panel" aria-labelledby="pairs-heading">' +
        '<h2 id="pairs-heading" class="panel-title">Special arrangements</h2>' +
        '<p class="panel-sub">Link two members who should serve on the same Sunday, such as married couples.</p>' +
        (state.members.length < 2 ? '<p class="empty-note">Add at least two members first.</p>' : '<form id="add-pair-form" class="pair-form">' +
          '<div class="field"><label for="pair-a-select">Member</label><select id="pair-a-select" class="input">' + pairOptions(ui.pairA) + '</select></div>' +
          '<div class="field"><label for="pair-b-select">And member</label><select id="pair-b-select" class="input">' + pairOptions(ui.pairB) + '</select></div>' +
          '<input type="hidden" id="pair-type-select" value="together" />' +
          '<button type="submit" class="btn btn-primary">Serve together</button>' +
        '</form>') +
        (ui.pairError ? '<div class="form-error" role="alert" style="margin-top:10px;">' + escapeHtml(ui.pairError) + '</div>' : '') +
        (state.members.length < 2 ? '' : '<div class="pair-list">' + (pairRows || '<p class="empty-note">No special arrangements. Add one only if two members must serve together or apart.</p>') + '</div>') +
      '</section>';

    return (
      formHtml +
      '<section class="panel" aria-labelledby="members-list-heading">' +
        '<h2 id="members-list-heading" class="panel-title">Church volunteers (' + state.members.length + ')</h2>' +
        (state.members.length ? '<p class="panel-sub">Tap Edit to change a member\'s details.</p>' : '') +
        (state.members.length === 0
          ? '<div class="empty-note">No members yet. Use Add Member above to get started.</div>'
          : '<div class="field member-search">' +
              '<label for="member-search-input">Find a member</label>' +
              '<input id="member-search-input" class="input" type="search" autocomplete="off" placeholder="Type a name" value="' + escapeHtml(ui.memberSearch) + '" />' +
            '</div>' +
            '<div class="member-list">' + listHtml + '</div>') +
        '<p class="member-empty-search" id="member-empty-search"' + (state.members.length === 0 || sorted.some(function (m) { return !ui.memberSearch || m.name.toLowerCase().indexOf(ui.memberSearch.toLowerCase()) !== -1; }) ? ' hidden' : '') + '>No member matches that name.</p>' +
      '</section>' +
      pairsHtml
    );
  }

  function renderAvailabilityScreen() {
    var sortedMembers = state.members.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name);
    });

    if ((!ui.awayFormMemberId || !getMemberById(ui.awayFormMemberId)) && sortedMembers.length > 0) {
      ui.awayFormMemberId = sortedMembers[0].id;
    }

    var optionsHtml = sortedMembers.map(function (m) {
      var sel = m.id === ui.awayFormMemberId ? ' selected' : '';
      return '<option value="' + escapeHtml(m.id) + '"' + sel + '>' + escapeHtml(m.name) + '</option>';
    }).join('');

    if (sortedMembers.length === 0) {
      return (
        '<section class="panel" aria-labelledby="add-away-heading">' +
          '<h2 id="add-away-heading" class="panel-title">Record absence dates</h2>' +
          '<p class="empty-note">No members yet. Add members on the <a href="#members">Members</a> page first, then record their absence dates here.</p>' +
        '</section>'
      );
    }

    var formHtml =
      '<section class="panel" aria-labelledby="add-away-heading">' +
        '<h2 id="add-away-heading" class="panel-title">Record absence dates</h2>' +
        '<form id="add-away-form" style="margin-top:12px;display:flex;flex-direction:column;gap:12px;">' +
          '<div class="away-form-grid">' +
            '<div class="field">' +
              '<label for="away-member-select">Member</label>' +
              '<select id="away-member-select" class="input">' + optionsHtml + '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="away-from-input">From</label>' +
              '<input id="away-from-input" class="input" type="date" required value="' + escapeHtml(ui.awayFormFrom) + '" />' +
            '</div>' +
            '<div class="field">' +
              '<label for="away-to-input">To</label>' +
              '<input id="away-to-input" class="input" type="date" required value="' + escapeHtml(ui.awayFormTo) + '" />' +
            '</div>' +
            '<div class="field">' +
              '<label for="away-note-input">Reason (optional)</label>' +
              '<input id="away-note-input" class="input" type="text" placeholder="e.g. Work trip" value="' + escapeHtml(ui.awayFormNote) + '" />' +
            '</div>' +
            '<button type="submit" class="btn btn-primary">Add absence dates</button>' +
          '</div>' +
          (ui.awayFormError ? '<div class="form-error" role="alert">' + escapeHtml(ui.awayFormError) + '</div>' : '') +
        '</form>' +
      '</section>';

    var sortedAway = state.away.slice().sort(function (a, b) {
      if (a.from !== b.from) return a.from.localeCompare(b.from);
      var mA = getMemberById(a.memberId);
      var mB = getMemberById(b.memberId);
      return (mA ? mA.name : '').localeCompare(mB ? mB.name : '');
    });

    var awayItemsHtml = sortedAway.length === 0
      ? '<p class="empty-note">No absence dates yet. When a member tells you they can\'t serve, add the dates above.</p>'
      : sortedAway.map(function (a) {
          var m = getMemberById(a.memberId);
          var name = m ? m.name : 'Removed member';
          var range = a.from === a.to
            ? formatLongDate(a.from)
            : formatLongDate(a.from) + ' – ' + formatLongDate(a.to);
          return (
            '<article class="away-card">' +
              '<div class="away-row">' +
                '<div>' +
                  '<div class="away-name">' + escapeHtml(name) + '</div>' +
                  '<div style="font-size:0.94rem;font-weight:700;color:var(--text-muted);font-variant-numeric:tabular-nums;">' + escapeHtml(range) + '</div>' +
                  (a.note ? '<div style="font-size:0.92rem;color:var(--text-muted);margin-top:2px;">' + escapeHtml(a.note) + '</div>' : '') +
                '</div>' +
                '<button type="button" class="btn btn-secondary btn-sm" data-remove-away="' + escapeHtml(a.id) + '">Remove</button>' +
              '</div>' +
            '</article>'
          );
        }).join('');

    return (
      formHtml +
      '<section class="panel" aria-labelledby="away-list-heading">' +
        '<h2 id="away-list-heading" class="panel-title">Absence dates (' + sortedAway.length + ')</h2>' +
        '<p class="panel-sub">Members are not scheduled on their absence dates.</p>' +
        '<div class="away-list">' + awayItemsHtml + '</div>' +
      '</section>'
    );
  }

  // Slot Editor Modal
  function openSlotModal(slotKey, triggerEl) {
    ui.editingSlotKey = slotKey;
    ui.lastFocusedElement = triggerEl || document.activeElement;
    var modal = document.getElementById('slot-modal');
    modal.classList.remove('hidden');
    renderSlotModal();
    var closeBtn = document.getElementById('modal-close-btn');
    if (closeBtn) closeBtn.focus();
  }

  function closeSlotModal() {
    ui.editingSlotKey = null;
    var modal = document.getElementById('slot-modal');
    modal.classList.add('hidden');
    if (ui.lastFocusedElement && typeof ui.lastFocusedElement.focus === 'function') {
      ui.lastFocusedElement.focus();
    }
    ui.lastFocusedElement = null;
  }

  function renderSlotModal() {
    var slotKey = ui.editingSlotKey;
    if (!slotKey || !state.roster) return;

    var info = parseSlotKey(slotKey);
    var role = getRoleById(info.roleId);
    var roleLabel = (role.slotsPerService > 1 || info.slotIndex > 0) ? role.name + ' #' + (info.slotIndex + 1) : role.name;
    var svcLabel = serviceLabelFor(info.date, info.serviceIndex);

    document.getElementById('modal-title').textContent = roleLabel;
    document.getElementById('modal-sub').textContent = formatShortSun(info.date) + ' · ' + svcLabel;

    var dutyCounts = computeDutyCounts(state.roster);
    var sundayCounts = computeSundayCounts(state.roster, info.date);
    var sundayCountsByDate = {};
    sundayCountsByDate[info.date] = sundayCounts;

    var currentMemberId = state.roster.cells[slotKey];
    var currentMember = currentMemberId ? getMemberById(currentMemberId) : null;
    var currentWarnings = currentMemberId ? getSlotWarnings(slotKey, state.roster, dutyCounts, sundayCountsByDate) : [];

    var currentHtml = '';
    if (currentMemberId) {
      var warnText = currentWarnings.length > 0
        ? '<div class="warn-note">' + escapeHtml(currentWarnings.join(' · ')) + '</div>'
        : '';

      var markAwayBtn = currentMember
        ? '<button type="button" id="modal-mark-away-btn" class="btn btn-warn btn-sm">Mark absent this Sunday</button>'
        : '';

      currentHtml =
        '<div class="current-box">' +
          '<div>' +
            '<div style="font-size:0.86rem;font-weight:700;color:var(--text-muted);">Currently assigned</div>' +
            '<div style="font-size:1.1rem;font-weight:700;">' + (currentMember ? escapeHtml(currentMember.name) : 'Deleted member') + '</div>' +
            warnText +
          '</div>' +
          '<div class="current-actions">' +
            markAwayBtn +
            '<button type="button" id="modal-clear-slot-btn" class="btn btn-secondary btn-sm">Clear this slot</button>' +
          '</div>' +
        '</div>';
    } else {
      currentHtml =
        '<div class="current-box">' +
          '<div style="font-weight:700;color:var(--warn-text);">This slot needs someone. Choose a volunteer below.</div>' +
        '</div>';
    }

    // Swap with list: everyone with that role except current person
    var candidates = state.members.filter(function (m) {
      return m.roles.indexOf(info.roleId) !== -1 && m.id !== currentMemberId;
    }).map(function (m) {
      var issues = [];
      var count = dutyCounts[m.id] || 0;
      var sunCount = sundayCounts[m.id] || 0;

      if (isMemberAwayOnDate(m.id, info.date)) {
        issues.push('Absent');
      }
      if (!servesAt(m, info.serviceIndex)) {
        issues.push(m.services[0] === 0 ? 'Morning only' : 'Evening only');
      }
      var soft = [];
      if (count >= state.cap) {
        soft.push('Will have ' + (count + 1) + ' duties this month');
      }
      if (sunCount > 0) {
        issues.push('Already serving this Sunday');
      }
      if (m.onBreak) {
        issues.push('Paused');
      }
      getPartners(m.id, 'apart').forEach(function (pid) {
        if ((sundayCounts[pid] || 0) > 0) issues.push('Kept apart from ' + getMemberById(pid).name);
      });
      var withPartner = getPartners(m.id, 'together').filter(function (pid) {
        return (sundayCounts[pid] || 0) > 0;
      }).map(function (pid) { return getMemberById(pid).name; });

      return {
        member: m,
        count: count,
        issues: issues,
        soft: soft,
        withPartner: withPartner
      };
    });

    candidates.sort(function (a, b) {
      if (a.issues.length !== b.issues.length) {
        return a.issues.length - b.issues.length;
      }
      if (a.soft.length !== b.soft.length) {
        return a.soft.length - b.soft.length;
      }
      if ((a.withPartner.length > 0) !== (b.withPartner.length > 0)) {
        return a.withPartner.length > 0 ? -1 : 1;
      }
      if (a.count !== b.count) {
        return a.count - b.count;
      }
      return a.member.name.localeCompare(b.member.name);
    });

    var allClash = candidates.length > 0 && candidates.every(function (c) { return c.issues.length > 0; });
    var swapHtml = candidates.length === 0
      ? '<p style="color:var(--text-muted);">No other volunteers have ' + escapeHtml(role.name) + ' ticked yet.</p>'
      : candidates.map(function (c, idx) {
          var hasIssues = c.issues.length > 0;
          var isBest = idx === 0 && !hasIssues;
          var issueTags = (isBest ? '<span class="best-tag">Best choice</span>' : '') +
            c.soft.map(function (tag) {
              return '<span class="soft-tag">' + escapeHtml(tag) + '</span>';
            }).join('') +
            c.issues.map(function (tag) {
              return '<span class="issue-tag">' + escapeHtml(tag) + '</span>';
            }).join('');

          return (
            '<button type="button" class="swap-btn' + (hasIssues ? ' swap-btn--has-issues' : '') + (isBest ? ' swap-btn--best' : '') + '" data-pick-member="' + escapeHtml(c.member.id) + '">' +
              '<div style="min-width:0;">' +
                '<div style="font-weight:700;font-size:1rem;">' + escapeHtml(c.member.name) + '</div>' +
                (isBest || hasIssues || c.soft.length || c.withPartner.length ? '<div class="swap-issues">' +
                  (c.withPartner.length ? '<span class="good-tag">Serves with ' + escapeHtml(c.withPartner.join(', ')) + '</span>' : '') +
                  issueTags + '</div>' : '') +
              '</div>' +
              '<span class="swap-count">' + c.count + ' ' + (c.count === 1 ? 'duty' : 'duties') + '</span>' +
            '</button>'
          );
        }).join('');

    document.getElementById('modal-body').innerHTML =
      currentHtml +
      '<div>' +
        '<h3 style="font-size:1.02rem;margin-bottom:4px;">Swap with</h3>' +
        '<p class="panel-sub" style="margin:0 0 10px;">Best matches are at the top. Amber names are absent, paused or already serving this Sunday.</p>' +
        (allClash ? '<p class="no-free">No free ' + escapeHtml(role.name.toLowerCase()) + ' this day. Everyone below has a clash, so pick carefully or ask someone new.</p>' : '') +
        '<div class="swap-list">' + swapHtml + '</div>' +
      '</div>';
  }

  // ---- Coordinator accounts: log in, sign up, profile, coordinators (admin) ----
  var auth = {
    user: null,
    mode: 'welcome',       // login | signup | waiting | change | offline
    message: '',
    messageOk: false,
    busy: false,
    profileMsg: null,     // { text, ok }
    passwordMsg: null,
    coordinators: null,
    activity: null,
    loadingAdmin: false,
    adminMsg: null,
    newCode: null,        // recovery code to show once, then forget
    confirmKey: null
  };

  function api(method, path, body) {
    var opts = { method: method, cache: 'no-store', credentials: 'same-origin', headers: { 'accept': 'application/json' } };
    if (body !== undefined) {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (b) {
        return { status: res.status, ok: res.ok, body: b || {} };
      });
    });
  }

  function fmtWhen(iso) {
    if (zhDates()) return ZH_FMT.fmtWhen(iso);
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  }

  function fmtDay(iso) {
    if (zhDates()) return ZH_FMT.fmtDay(iso);
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function servicesText(list) {
    if (!list || !list.length) return 'Not set';
    return list.map(function (i) { return SERVICES[i]; }).join(' and ');
  }

  function serviceChecks(prefix, list) {
    list = list || [];
    return '<div class="check-row">' +
      '<label><input type="checkbox" name="' + prefix + '-svc" value="0"' + (list.indexOf(0) > -1 ? ' checked' : '') + '> 7:30 am service</label>' +
      '<label><input type="checkbox" name="' + prefix + '-svc" value="1"' + (list.indexOf(1) > -1 ? ' checked' : '') + '> 5:00 pm service</label>' +
      '</div>';
  }

  function readServices(form, prefix) {
    var out = [];
    form.querySelectorAll('input[name="' + prefix + '-svc"]:checked').forEach(function (el) { out.push(parseInt(el.value, 10)); });
    return out;
  }

  function msgHtml(text, ok) {
    if (!text) return '';
    return '<div class="form-msg' + (ok ? ' ok' : '') + '" role="' + (ok ? 'status' : 'alert') + '">' + escapeHtml(text) + '</div>';
  }

  // --- moving between the sign-in screens and the app ---
  function checkAuth() {
    return api('GET', '/api/auth/me').then(function (r) {
      if (r.status === 401) {
        auth.user = null;
        return volOrWelcome();
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      auth.user = r.body.user;
      routeForUser();
    }).catch(function () {
      showAuth('offline');
    });
  }

  function routeForUser() {
    var u = auth.user;
    if (!u) { showAuth('login'); return; }
    if (u.status === 'pending') { showAuth('waiting'); return; }
    if (u.status === 'disabled') { auth.user = null; showAuth('login', 'Your account is turned off. Ask an admin to turn it back on.'); return; }
    if (u.mustChangePassword) { showAuth('change'); return; }
    enterApp();
  }

  function authLost() {
    auth.user = null;
    resetAppData();
    showAuth('login', 'You have been logged out. Please log in again.');
  }

  function resetAppData() {
    sync.loaded = false;
    sync.version = 0;
    sync.updatedBy = null;
    sync.updatedAt = null;
    sync.message = '';
    clearTimeout(sync.timer);
    setState(createEmptyState());
    auth.coordinators = null;
    auth.activity = null;
    auth.newCode = null;
    auth.profileMsg = null;
    auth.passwordMsg = null;
    auth.adminMsg = null;
    var view = document.getElementById('app-view');
    if (view) view.innerHTML = '<div class="empty-note">Loading church data…</div>';
  }

  function updateNavForUser() {
    var isAdmin = !!(auth.user && auth.user.isAdmin);
    var navCoord = document.getElementById('nav-coordinators');
    if (navCoord) navCoord.hidden = !isAdmin;
    var resetBtn = document.getElementById('reset-sample-btn');
    if (resetBtn) resetBtn.style.display = isAdmin ? '' : 'none';
  }

  function enterApp() {
    auth.busy = false;
    var authBox = document.getElementById('auth-view');
    if (authBox) authBox.innerHTML = '';
    document.body.classList.remove('auth-mode');
    updateNavForUser();
    if (!sync.loaded) {
      renderSyncBar();
      loadFromServer();
    } else {
      render();
    }
  }

  function showAuth(mode, message, ok) {
    auth.mode = mode;
    auth.message = message || '';
    auth.messageOk = !!ok;
    auth.busy = false;
    if (ui.editingSlotKey) closeSlotModal();
    document.body.classList.add('auth-mode');
    renderAuth();
  }

  // The log in, sign up, forgot password ... pages (renderAuth wraps it)
  function renderAuthForms() {
    var box = document.getElementById('auth-view');
    if (!box) return;
    var m = auth.mode;
    var html = '';
    var busy = auth.busy ? ' disabled' : '';

    if (m === 'login') {
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Log in</h2>' +
          '<p class="panel-sub">For church coordinators who plan the roster.</p>' +
          '<form id="login-form" class="auth-form" novalidate>' +
            msgHtml(auth.message, auth.messageOk) +
            '<div class="field"><label for="login-email">Email</label><input id="login-email" name="email" type="email" class="input" autocomplete="email" required></div>' +
            '<div class="field"><label for="login-password">Password</label><input id="login-password" name="password" type="password" class="input" autocomplete="current-password" required></div>' +
            '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Logging in…' : 'Log in') + '</button>' +
            '<p class="form-note"><button type="button" class="link-btn" data-auth-mode="forgot">Forgot password?</button></p>' +
          '</form>' +
        '</section>' +
        '<p class="auth-switch">New coordinator?<button type="button" class="link-btn" data-auth-mode="signup">Create an account</button></p>';
    } else if (m === 'signup') {
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Create a coordinator account</h2>' +
          '<p class="panel-sub">For church coordinators who plan the roster.</p>' +
          '<form id="signup-form" class="auth-form" novalidate>' +
            '<div class="field"><label for="su-name">Full name</label><input id="su-name" name="fullName" class="input" autocomplete="name" maxlength="80" required></div>' +
            '<div class="field"><label for="su-email">Email</label><input id="su-email" name="email" type="email" class="input" autocomplete="email" maxlength="120" required></div>' +
            '<div class="field"><label for="su-phone">Phone (WhatsApp)</label><input id="su-phone" name="phone" type="tel" class="input" autocomplete="tel" maxlength="20" placeholder="e.g. 012-345 6789" required></div>' +
            '<div class="field"><label for="su-role">Your role in church</label><input id="su-role" name="churchRole" class="input" maxlength="40" placeholder="e.g. Church helper, Worship coordinator" required></div>' +
            '<div class="field"><span style="font-weight:700;">Services you usually help plan</span>' + serviceChecks('su', [0, 1]) + '</div>' +
            '<div class="field"><label for="su-password">Password</label><input id="su-password" name="password" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
            '<div class="field"><label for="su-password2">Confirm password</label><input id="su-password2" name="password2" type="password" class="input" autocomplete="new-password" required></div>' +
            msgHtml(auth.message, auth.messageOk) +
            (/already exists/.test(auth.message || '') ? '<p class="form-note" style="margin:0;"><button type="button" class="link-btn" data-auth-mode="login">Log in with this email</button></p>' : '') +
            '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Creating account…' : 'Create account') + '</button>' +
            '<p class="form-note">We keep your name, email and phone only to run the church roster.</p>' +
          '</form>' +
        '</section>' +
        '<p class="auth-switch">Already have an account?<button type="button" class="link-btn" data-auth-mode="login">Log in</button></p>';
    } else if (m === 'waiting') {
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Waiting for approval</h2>' +
          msgHtml(auth.message, auth.messageOk) +
          '<p>Thanks, <strong>' + escapeHtml(auth.user ? auth.user.fullName : '') + '</strong>. Your account is made.</p>' +
          '<p>Before you can see the roster, an admin needs to approve you. Ask them to open <strong>Coordinators</strong> and tap <strong>Approve</strong>.</p>' +
          '<div class="coord-actions" style="margin-top:14px;">' +
            '<button type="button" class="btn btn-primary" id="auth-recheck-btn"' + busy + '>I have been approved</button>' +
            '<button type="button" class="btn btn-secondary" id="logout-btn">Log out</button>' +
          '</div>' +
        '</section>';
    } else if (m === 'forgot') {
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Forgot password</h2>' +
          '<p class="panel-sub">Type your email, the recovery code you saved when you made your account, and a new password.</p>' +
          '<form id="forgot-form" class="auth-form" novalidate>' +
            msgHtml(auth.message, auth.messageOk) +
            '<div class="field"><label for="fg-email">Email</label><input id="fg-email" name="email" type="email" class="input" autocomplete="email" required></div>' +
            '<div class="field"><label for="fg-code">Recovery code</label><input id="fg-code" name="code" class="input" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" placeholder="e.g. K7QM-2XPA" required></div>' +
            '<div class="field"><label for="fg-new">New password</label><input id="fg-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
            '<div class="field"><label for="fg-new2">Confirm new password</label><input id="fg-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" required></div>' +
            '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Saving…' : 'Save new password') + '</button>' +
          '</form>' +
        '</section>' +
        '<button type="button" class="btn btn-secondary back-box" data-auth-mode="login">Back</button>';
    } else if (m === 'recovery-code') {
      // Shown once: after making an account, after a reset, or the first log in without a code
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Save your recovery code</h2>' +
          msgHtml(auth.message, auth.messageOk) +
          '<p>If you forget your password, you can choose a new one with this code. Save it now, for example take a screenshot. It is shown only once.</p>' +
          '<div class="temp-pw recovery-code" id="recovery-code">' + escapeHtml(auth.newCode || '') + '</div>' +
          '<p class="panel-sub">Keep it private. You can make a new code any time in My profile.</p>' +
          '<button type="button" class="btn btn-primary" id="code-saved-btn" style="margin-top:10px;">I have saved it</button>' +
        '</section>';
    } else if (m === 'change') {
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Choose a new password</h2>' +
          '<p class="panel-sub">An admin reset your password. Type the temporary password they sent you, then choose your own.</p>' +
          '<form id="change-form" class="auth-form" novalidate>' +
            msgHtml(auth.message, auth.messageOk) +
            '<div class="field"><label for="ch-current">Temporary password</label><input id="ch-current" name="currentPassword" type="password" class="input" autocomplete="current-password" required></div>' +
            '<div class="field"><label for="ch-new">New password</label><input id="ch-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" required><span class="form-note">At least 8 characters.</span></div>' +
            '<div class="field"><label for="ch-new2">Confirm new password</label><input id="ch-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" required></div>' +
            '<button type="submit" class="btn btn-primary"' + busy + '>' + (auth.busy ? 'Saving…' : 'Save new password') + '</button>' +
          '</form>' +
        '</section>' +
        '<p class="auth-switch"><button type="button" class="link-btn" id="logout-btn">Log out</button></p>';
    } else {
      html =
        '<section class="panel" aria-labelledby="auth-title">' +
          '<h2 id="auth-title" class="panel-title">Cannot reach the app</h2>' +
          '<p>Check your internet connection, then try again.</p>' +
          '<div class="coord-actions" style="margin-top:14px;"><button type="button" class="btn btn-primary" id="auth-recheck-btn">Try again</button></div>' +
        '</section>';
    }
    box.innerHTML = '<div class="auth-wrap">' + html + '</div>';
  }

  function submitForgot(form) {
    var data = { email: form.email.value.trim(), code: form.code.value.trim(), password: form.newPassword.value };
    var p2 = form.newPassword2.value;
    // Keep what was typed (except the passwords when they were the problem)
    var keep = function (msg, keepPw) {
      showAuth('forgot', msg);
      var f = document.getElementById('forgot-form');
      if (!f) return;
      f.email.value = data.email; f.code.value = data.code;
      if (keepPw) { f.newPassword.value = data.password; f.newPassword2.value = p2; }
    };
    if (!data.email || data.email.indexOf('@') < 1) { keep('Please type your email.', true); return; }
    if (!data.code) { keep('Please type your recovery code.', true); return; }
    if (data.password.length < 8) { keep('Password must be at least 8 characters.', false); return; }
    if (data.password !== p2) { keep('The two passwords do not match.', false); return; }
    auth.busy = true; renderAuth();
    api('POST', '/api/auth/recover', data).then(function (r) {
      if (!r.ok) { keep((r.body && r.body.message) || 'Could not save. Please try again.', true); return; }
      auth.user = r.body.user;
      resetAppData();
      showCode(r.body.recoveryCode, 'Your new password is saved and you are logged in. Your old recovery code no longer works, so save this new one.');
    }).catch(function () { keep('Could not reach the app. Check your internet connection.', true); });
  }

  // Show a recovery code once; "I have saved it" goes on into the app
  function showCode(code, message) {
    auth.newCode = code;
    showAuth('recovery-code', message || '', true);
  }

  document.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('#code-saved-btn'))) return;
    auth.newCode = null;
    if (auth.user) auth.user.hasRecoveryCode = true;
    routeForUser();
  });


  function setAuthBusy(on) {
    auth.busy = on;
    var form = document.querySelector('#auth-view form');
    var btn = form ? form.querySelector('button[type="submit"]') : null;
    if (btn) btn.disabled = on;
  }

  function submitLogin(form) {
    var email = form.email.value.trim();
    var password = form.password.value;
    if (!email || !password) { auth.message = 'Please type your email and password.'; auth.messageOk = false; renderAuth(); return; }
    setAuthBusy(true);
    api('POST', '/api/auth/login', { email: email, password: password }).then(function (r) {
      auth.busy = false;
      if (r.ok) {
        auth.user = r.body.user;
        resetAppData();
        if (!auth.user.hasRecoveryCode && !auth.user.mustChangePassword && auth.user.status === 'active') {
          // Accounts made before recovery codes: make one now and ask them to save it
          api('POST', '/api/profile/recovery-code', { currentPassword: password }).then(function (c) {
            if (c.ok) showCode(c.body.recoveryCode, 'Your account has no recovery code yet, so we made one for you.');
            else routeForUser();
          }).catch(function () { routeForUser(); });
          return;
        }
        routeForUser();
        return;
      }
      auth.message = r.body.message || 'Could not log in. Please try again.';
      auth.messageOk = false;
      renderAuth();
      var el = document.getElementById('login-email');
      if (el) el.value = email;
    }).catch(function () {
      auth.busy = false;
      auth.message = 'Could not reach the app. Check your internet connection.';
      auth.messageOk = false;
      renderAuth();
    });
  }

  function submitSignup(form) {
    var data = {
      fullName: form.fullName.value.trim(),
      email: form.email.value.trim(),
      phone: form.phone.value.trim(),
      churchRole: form.churchRole.value.trim(),
      services: readServices(form, 'su'),
      password: form.password.value
    };
    var problem = '';
    if (!data.fullName) problem = 'Please type your full name.';
    else if (data.email.indexOf('@') < 1) problem = 'Please type a valid email address.';
    else if (!data.phone) problem = 'Please type your phone number.';
    else if (!data.churchRole) problem = 'Please type your role in church.';
    else if (data.password.length < 8) problem = 'Password must be at least 8 characters.';
    else if (data.password !== form.password2.value) problem = 'The two passwords are different. Please type them again.';
    var keep = function () {
      var f = document.getElementById('signup-form');
      if (!f) return;
      f.fullName.value = data.fullName;
      f.email.value = data.email;
      f.phone.value = data.phone;
      f.churchRole.value = data.churchRole;
      f.querySelectorAll('input[name="su-svc"]').forEach(function (el) { el.checked = data.services.indexOf(parseInt(el.value, 10)) > -1; });
      // Keep the passwords unless they were the problem
      if (!/password/i.test(auth.message)) { f.password.value = data.password; f.password2.value = password2; }
      // Show the message where the person can see it
      var msg = f.querySelector('.form-msg');
      if (msg) msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    var password2 = form.password2.value;
    if (problem) { auth.message = problem; auth.messageOk = false; renderAuth(); keep(); return; }
    setAuthBusy(true);
    api('POST', '/api/auth/signup', data).then(function (r) {
      auth.busy = false;
      if (r.ok) {
        auth.user = r.body.user;
        resetAppData();
        if (r.body.recoveryCode) { showCode(r.body.recoveryCode, 'Your account is made.'); return; }
        routeForUser();
        return;
      }
      auth.message = r.body.message || 'Could not create the account. Please try again.';
      auth.messageOk = false;
      renderAuth();
      keep();
    }).catch(function () {
      auth.busy = false;
      auth.message = 'Could not reach the app. Check your internet connection.';
      auth.messageOk = false;
      renderAuth();
      keep();
    });
  }

  function submitForcedChange(form) {
    var cur = form.currentPassword.value;
    var next = form.newPassword.value;
    var problem = '';
    if (!cur) problem = 'Please type the temporary password.';
    else if (next.length < 8) problem = 'New password must be at least 8 characters.';
    else if (next !== form.newPassword2.value) problem = 'The two new passwords are different.';
    if (problem) { auth.message = problem; auth.messageOk = false; renderAuth(); return; }
    setAuthBusy(true);
    api('PUT', '/api/profile/password', { currentPassword: cur, newPassword: next }).then(function (r) {
      auth.busy = false;
      if (r.ok) {
        auth.user.mustChangePassword = false;
        routeForUser();
        return;
      }
      if (r.status === 401) { authLost(); return; }
      auth.message = r.body.message || 'Could not save the new password.';
      auth.messageOk = false;
      renderAuth();
    }).catch(function () {
      auth.busy = false;
      auth.message = 'Could not reach the app. Check your internet connection.';
      renderAuth();
    });
  }

  function logOut() {
    api('POST', '/api/auth/logout').catch(function () {}).then(function () {
      auth.user = null;
      resetAppData();
      clearInterval(volData.timer);
      showAuth('welcome', 'You are logged out.', true);
    });
  }

  // --- My profile ---
  function renderProfileScreen() {
    var u = auth.user;
    if (!u) return '';
    var editing = !!ui.profileEdit;
    var ro = editing ? '' : ' readonly';
    var checks = serviceChecks('pf', u.services);
    if (!editing) checks = checks.replace(/<input /g, '<input disabled ');
    if (!editing) {
      var svcNames = (u.services && u.services.length ? u.services : [0, 1]).map(function (i) { return SERVICES[i] + ' service'; }).join(', ');
      var fact = function (label, val) { return '<div class="field"><span class="pf-label">' + label + '</span><span class="pf-value">' + escapeHtml(val || '–') + '</span></div>'; };
      var viewHtml =
        '<a href="#roster" class="back-link">&lsaquo; Back to roster</a>' +
        '<section class="panel" aria-labelledby="profile-heading">' +
          '<h2 id="profile-heading" class="panel-title">My profile</h2>' +
          '<div class="profile-facts">' +
            '<span>Account: <strong>Coordinator</strong></span>' +
            '<span>Joined ' + escapeHtml(fmtDay(u.createdAt)) + '</span>' +
            (u.lastLoginAt ? '<span>Last login ' + escapeHtml(fmtWhen(u.lastLoginAt)) + '</span>' : '') +
          '</div>' +
          msgHtml(auth.profileMsg && auth.profileMsg.text, auth.profileMsg && auth.profileMsg.ok) +
          '<div class="form-row pf-view">' + fact('Full name', u.fullName) + fact('Email (used to log in)', u.email) + fact('Phone (WhatsApp)', u.phone) + fact('Your role in church', u.churchRole) + '</div>' +
          '<div class="pf-view">' + fact('Services you usually help plan', svcNames) + '</div>' +
          '<div><button type="button" class="btn btn-primary" id="profile-edit-btn">Edit profile</button></div>' +
        '</section>';
      return viewHtml + passwordPanelHtml();
    }
    return '' +
      '<a href="#roster" class="back-link">&lsaquo; Back to roster</a>' +
      '<section class="panel" aria-labelledby="profile-heading">' +
        '<h2 id="profile-heading" class="panel-title">My profile</h2>' +
        '<div class="profile-facts">' +
          '<span>Account: <strong>Coordinator</strong></span>' +
          '<span>Joined ' + escapeHtml(fmtDay(u.createdAt)) + '</span>' +
          (u.lastLoginAt ? '<span>Last login ' + escapeHtml(fmtWhen(u.lastLoginAt)) + '</span>' : '') +
        '</div>' +
        '<form id="profile-form" class="auth-form profile-form" novalidate>' +
          msgHtml(auth.profileMsg && auth.profileMsg.text, auth.profileMsg && auth.profileMsg.ok) +
          '<div class="form-row">' +
            '<div class="field"><label for="pf-name">Full name</label><input id="pf-name" name="fullName" class="input" maxlength="80" value="' + escapeHtml(u.fullName) + '" required' + ro + '></div>' +
            '<div class="field"><label for="pf-email">Email (used to log in)</label><input id="pf-email" class="input" value="' + escapeHtml(u.email) + '" readonly></div>' +
            '<div class="field"><label for="pf-phone">Phone (WhatsApp)</label><input id="pf-phone" name="phone" type="tel" class="input" maxlength="20" value="' + escapeHtml(u.phone) + '" required' + ro + '></div>' +
            '<div class="field"><label for="pf-role">Your role in church</label><input id="pf-role" name="churchRole" class="input" maxlength="40" value="' + escapeHtml(u.churchRole) + '" placeholder="e.g. Church helper"' + ro + '></div>' +
          '</div>' +
          '<div class="field"><span style="font-weight:700;">Services you usually help plan</span>' + checks + '</div>' +
          (editing
            ? '<div class="coord-actions"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn btn-secondary" id="profile-cancel-btn">Cancel</button></div>'
            : '<div><button type="button" class="btn btn-primary" id="profile-edit-btn">Edit profile</button></div>') +
        '</form>' +
      '</section>' +
      passwordPanelHtml();
  }

  function passwordPanelHtml() {
    return '<section class="panel" aria-labelledby="password-heading">' +
        '<h2 id="password-heading" class="panel-title">Change password</h2>' +
        '<form id="password-form" class="auth-form" novalidate>' +
          msgHtml(auth.passwordMsg && auth.passwordMsg.text, auth.passwordMsg && auth.passwordMsg.ok) +
          '<div class="pw-col">' +
            '<div class="field"><label for="pw-current">Current password</label><input id="pw-current" name="currentPassword" type="password" class="input" autocomplete="current-password"><span class="pw-match" id="pw-current-note" aria-live="polite"></span><span class="form-note" id="pw-current-hint">Type your current password first. Then you can choose a new one.</span></div>' +
            '<div class="field"><label for="pw-new">New password</label><input id="pw-new" name="newPassword" type="password" class="input" autocomplete="new-password" minlength="8" disabled><span class="form-note">At least 8 characters, different from your current one.</span></div>' +
            '<div class="field"><label for="pw-new2">Confirm new password</label><input id="pw-new2" name="newPassword2" type="password" class="input" autocomplete="new-password" disabled></div>' +
            '<div><button type="submit" class="btn btn-secondary" disabled>Change password</button></div>' +
          '</div>' +
        '</form>' +
      '</section>' + recoveryPanelHtml();
  }

  function recoveryPanelHtml() {
    var code = ui.profileCode;
    var msg = auth.codeMsg;
    return '<section class="panel" aria-labelledby="code-heading">' +
        '<h2 id="code-heading" class="panel-title">Recovery code</h2>' +
        '<p class="panel-sub">If you forget your password, you can choose a new one with your recovery code. Making a new code stops the old one from working.</p>' +
        (code
          ? '<p style="margin:8px 0 4px;font-weight:700;">Your new recovery code. Save it now, for example take a screenshot. It is shown only once.</p>' +
            '<div class="temp-pw recovery-code" id="profile-recovery-code">' + escapeHtml(code) + '</div>' +
            '<div style="margin-top:10px;"><button type="button" class="btn btn-secondary btn-sm" id="profile-code-done">I have saved it</button></div>'
          : '<form id="code-form" class="auth-form" novalidate>' +
              msgHtml(msg && msg.text, msg && msg.ok) +
              '<div class="pw-col">' +
                '<div class="field"><label for="code-current">Current password</label><input id="code-current" name="currentPassword" type="password" class="input" autocomplete="current-password"></div>' +
                '<div><button type="submit" class="btn btn-secondary">Make a new recovery code</button></div>' +
              '</div>' +
            '</form>') +
      '</section>';
  }

  function submitNewCode(form) {
    var cur = form.currentPassword.value;
    if (!cur) { auth.codeMsg = { text: 'Please type your current password.', ok: false }; render(); return; }
    api('POST', '/api/profile/recovery-code', { currentPassword: cur }).then(function (r) {
      if (r.status === 401) { authLost(); return; }
      if (r.ok) { ui.profileCode = r.body.recoveryCode; auth.codeMsg = null; if (auth.user) auth.user.hasRecoveryCode = true; }
      else auth.codeMsg = { text: (r.body && r.body.message) || 'Could not make a new code.', ok: false };
      render();
    }).catch(function () {
      auth.codeMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
      render();
    });
  }

  document.addEventListener('click', function (e) {
    if (!(e.target.closest && e.target.closest('#profile-code-done'))) return;
    ui.profileCode = null;
    render();
  });

  function submitProfile(form) {
    var data = {
      fullName: form.fullName.value.trim(),
      phone: form.phone.value.trim(),
      churchRole: form.churchRole.value.trim(),
      services: readServices(form, 'pf')
    };
    if (!data.fullName || !data.phone || !data.churchRole) {
      auth.profileMsg = { text: 'Name, phone and church role are needed.', ok: false };
      render();
      return;
    }
    api('PUT', '/api/profile', data).then(function (r) {
      if (r.status === 401) { authLost(); return; }
      if (r.ok) {
        auth.user = r.body.user;
        ui.profileEdit = false;
        auth.profileMsg = { text: 'Profile saved.', ok: true };
      } else {
        auth.profileMsg = { text: r.body.message || 'Could not save your profile.', ok: false };
      }
      render();
    }).catch(function () {
      auth.profileMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
      render();
    });
  }

  function submitPassword(form) {
    var cur = form.currentPassword.value;
    var next = form.newPassword.value;
    var problem = '';
    if (!cur) problem = 'Please type your current password.';
    else if (next.length < 8) problem = 'New password must be at least 8 characters.';
    else if (next !== form.newPassword2.value) problem = 'The two new passwords are different.';
    if (problem) { auth.passwordMsg = { text: problem, ok: false }; render(); return; }
    api('PUT', '/api/profile/password', { currentPassword: cur, newPassword: next }).then(function (r) {
      if (r.status === 401) { authLost(); return; }
      if (!r.ok && r.body && (r.body.error === 'wrong' || r.body.error === 'locked')) {
        // Show it under the Current password box, and keep what they typed
        setCurrentNote(r.body.message, false);
        var cbox = document.getElementById('pw-current');
        if (cbox) { cbox.focus(); cbox.select(); }
        return;
      }
      auth.passwordMsg = r.ok
        ? (forgetCheckedPassword(), { text: 'Password changed. Other devices were signed out.', ok: true })
        : { text: r.body.message || 'Could not change your password.', ok: false };
      render();
    }).catch(function () {
      auth.passwordMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
      render();
    });
  }

  // --- Coordinators (admins only) ---
  var ACTION_WORDS = {
    signup: 'created an account',
    login: 'logged in',
    roster_save: 'changed the roster',
    approve: 'approved',
    disable: 'turned off',
    enable: 'turned on',
    make_admin: 'made admin:',
    remove_admin: 'removed admin from',
    reset_pw: 'reset the password of',
    password_change: 'changed their password',
    profile_edit: 'updated their profile',
    clear_data: 'deleted all church data'
  };

  function loadAdminData() {
    if (auth.loadingAdmin) return;
    auth.loadingAdmin = true;
    Promise.all([api('GET', '/api/coordinators'), api('GET', '/api/activity')]).then(function (rs) {
      auth.loadingAdmin = false;
      if (rs[0].status === 401) { authLost(); return; }
      if (!rs[0].ok) { auth.adminMsg = { text: 'Only admins can see this page.', ok: false }; auth.coordinators = []; auth.activity = []; render(); return; }
      auth.coordinators = rs[0].body.coordinators || [];
      auth.activity = rs[1].ok ? (rs[1].body.activity || []) : [];
      if (ui.route === 'coordinators') render();
    }).catch(function () {
      auth.loadingAdmin = false;
      auth.adminMsg = { text: 'Could not load the coordinator list. Check your internet connection.', ok: false };
      auth.coordinators = [];
      auth.activity = [];
      render();
    });
  }

  function coordCard(c) {
    var me = auth.user && c.id === auth.user.id;
    var tags = '<span class="status-tag status-' + c.status + '">' +
      (c.status === 'pending' ? 'Waiting for approval' : c.status === 'active' ? 'Active' : 'Turned off') + '</span>' +
      '';
    var buttons = '';
    var key = function (a) { return c.id + ':' + a; };
    var confirmLabel = function (a, normal, sure) { return auth.confirmKey === key(a) ? sure : normal; };
    if (!me) {
      if (c.status === 'pending') {
        buttons += '<button type="button" class="btn btn-primary btn-sm" data-coord-action="approve" data-coord-id="' + c.id + '">Approve</button>';
        buttons += '<button type="button" class="btn btn-secondary btn-sm" data-coord-action="disable" data-coord-id="' + c.id + '">' + confirmLabel('disable', 'Reject', 'Tap again to reject') + '</button>';
      } else if (c.status === 'active') {
        buttons += '<button type="button" class="btn btn-warn btn-sm" data-coord-action="disable" data-coord-id="' + c.id + '">' + confirmLabel('disable', 'Turn off account', 'Tap again to turn off') + '</button>';
      } else {
        buttons += '<button type="button" class="btn btn-secondary btn-sm" data-coord-action="enable" data-coord-id="' + c.id + '">Turn on account</button>';
      }
    }
    return '<div class="coord-card">' +
      '<div class="coord-head"><span class="coord-name">' + escapeHtml(c.fullName) + (me ? ' (you)' : '') + '</span>' + tags + '</div>' +
      '<div class="coord-meta">' + escapeHtml(c.churchRole) + ' · ' + escapeHtml(servicesText(c.services)) + '</div>' +
      '<div class="coord-meta">' + escapeHtml(c.email) + ' · ' + escapeHtml(c.phone) + '</div>' +
      '<div class="coord-meta">' + (c.lastLoginAt ? 'Last login ' + escapeHtml(fmtWhen(c.lastLoginAt)) : 'Joined ' + escapeHtml(fmtDay(c.createdAt))) + '</div>' +
      (buttons ? '<div class="coord-actions">' + buttons + '</div>' : '') +
    '</div>';
  }

  function renderCoordinatorsScreen() {
    if (!auth.coordinators) {
      loadAdminData();
      return '<div class="empty-note">Loading coordinators…</div>';
    }
    var pending = auth.coordinators.filter(function (c) { return c.status === 'pending'; });
    var others = auth.coordinators.filter(function (c) { return c.status !== 'pending'; });
    var html = '';
    if (auth.adminMsg) html += msgHtml(auth.adminMsg.text, auth.adminMsg.ok);
    // Shown only when someone is waiting, so the page stays short
    if (pending.length) html += '<section class="panel" aria-labelledby="pending-heading">' +
      '<h2 id="pending-heading" class="panel-title">Waiting for approval (' + pending.length + ')</h2>' +
      '<p class="panel-sub">Only approve people you know are helping plan the roster.</p><div class="coord-list">' + pending.map(coordCard).join('') + '</div>' +
    '</section>';
    html += '<section class="panel" aria-labelledby="coord-heading">' +
      '<h2 id="coord-heading" class="panel-title">Coordinators (' + others.length + ')</h2>' +
      '<p class="panel-sub">People who can log in and change the roster.</p>' +
      '<div class="coord-list">' + others.map(coordCard).join('') + '</div>' +
    '</section>';
    var acts = (auth.activity || []).slice(0, 20);
    html += '<section class="panel" aria-labelledby="activity-heading">' +
      '<h2 id="activity-heading" class="panel-title">Recent activity</h2>' +
      (acts.length
        ? '<ul class="activity-list">' + acts.map(function (a) {
            return '<li>' + escapeHtml(a.by || 'Someone') + ' ' + escapeHtml(ACTION_WORDS[a.action] || a.action) +
              (a.detail && ['approve', 'disable', 'enable', 'make_admin', 'remove_admin', 'reset_pw'].indexOf(a.action) > -1 ? ' ' + escapeHtml(a.detail) : '') +
              '<span class="activity-when">' + escapeHtml(fmtWhen(a.at)) + '</span></li>';
          }).join('') + '</ul>'
        : '<p class="panel-sub" style="margin:0;">Nothing yet.</p>') +
    '</section>';
    return html;
  }

  function runCoordAction(btn) {
    var id = btn.getAttribute('data-coord-id');
    var action = btn.getAttribute('data-coord-action');
    var key = id + ':' + action;
    if (action === 'disable' && auth.confirmKey !== key) {
      auth.confirmKey = key;
      render();
      return;
    }
    auth.confirmKey = null;
    var body = action === 'admin' ? { isAdmin: btn.getAttribute('data-make-admin') === '1' } : {};
    btn.disabled = true;
    api('POST', '/api/coordinators/' + id + '/' + action, body).then(function (r) {
      if (r.status === 401) { authLost(); return; }
      auth.adminMsg = r.ok ? null : { text: r.body.message || 'That did not work. Please try again.', ok: false };
      if (r.ok && action === 'admin' && auth.user && String(auth.user.id) === id) {
        auth.user.isAdmin = body.isAdmin;
      }
      auth.coordinators = null;
      render();
    }).catch(function () {
      auth.adminMsg = { text: 'Could not reach the app. Check your internet connection.', ok: false };
      render();
    });
  }

  function handleAuthClick(target) {
    var modeBtn = target.closest('[data-auth-mode]');
    if (modeBtn) {
      showAuth(modeBtn.getAttribute('data-auth-mode'));
      var first = document.querySelector('#auth-view input');
      if (first) first.focus();
      return true;
    }
    if (target.closest('#logout-btn')) { logOut(); return true; }
    if (target.closest('#auth-recheck-btn')) {
      auth.busy = true;
      renderAuth();
      checkAuth().then(function () {
        if (auth.mode === 'waiting') {
          auth.message = 'Not approved yet. Please ask an admin.';
          auth.messageOk = false;
          renderAuth();
        }
      });
      return true;
    }
    var coordBtn = target.closest('[data-coord-action]');
    if (coordBtn) { runCoordAction(coordBtn); return true; }
    if (auth.confirmKey) { auth.confirmKey = null; if (ui.route === 'coordinators') render(); }
    return false;
  }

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

  function renderSignedIn() {
    if (!sync.loaded) return;
    if (document.body.classList.contains('auth-mode')) return;
    renderScreens();
    renderSyncBar();
  }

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

  // Light & Dark Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var label = document.getElementById('theme-label');
    var icon = document.getElementById('theme-icon');
    if (label) {
      label.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
    }
    if (icon) {
      icon.innerHTML = theme === 'dark'
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }
  }

  function initTheme() {
    var saved = 'light';
    try {
      var stored = window.localStorage.getItem(THEME_KEY);
      if (stored === 'dark' || stored === 'light') {
        saved = stored;
      } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        saved = 'dark';
      }
    } catch (err) {
      saved = 'light';
    }
    applyTheme(saved);
  }

  function toggleTheme() {
    var current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    var next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch (err) {
      // ignore
    }
  }

  if (!window.location.hash) {
    window.location.hash = '#roster';
  }
  initTheme();
  var bootView = document.getElementById('app-view');
  if (bootView) bootView.innerHTML = '<div class="empty-note">Loading church data…</div>';
  document.body.classList.add('auth-mode');
  var bootAuth = document.getElementById('auth-view');
  if (bootAuth) bootAuth.innerHTML = '<div class="auth-wrap"><div class="empty-note">Checking your account…</div></div>';

  // =====================================================================
  // Sprint 1: volunteers use the app too
  //   Volunteers: personal link sign-in, My serving (confirm / can't make it),
  //   Away dates, Open slots, Full roster.
  //   Coordinators: Get link per member, Volunteer replies tab, Publish roster,
  //   live slot status and a feed of the latest volunteer updates.
  // Volunteer actions live in their own tables on the server and are laid on top
  // of the coordinator's roster, so they never clash with a coordinator's save.
  // =====================================================================
  var volData = { links: [], away: [], slots: [], log: [], loaded: false, timer: null };
  var vol = { active: false, me: null, msg: '', err: '', draft: null, busy: false, loading: false };

  function nowIso() { return new Date().toISOString(); }

  function timeAgo(iso) {
    if (zhDates()) return ZH_FMT.timeAgo(iso);
    if (!iso) return '';
    var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function slotWords(key) {
    if (vol.active && vol.me && vol.me.info && vol.me.info[key]) return vol.me.info[key];
    var p = parseSlotKey(key);
    if (typeof p.serviceIndex !== 'number') {
      var rr = getRoleById(p.roleId);
      return { date: formatShortSun(p.date), svc: serviceLabelFor(p.date, p.serviceIndex), role: rr ? rr.name : p.roleId };
    }
    var role = ROLES.find(function (r) { return r.id === p.roleId; });
    var roleName = role ? (role.slotsPerService > 1 ? role.name + ' ' + (p.slotIndex + 1) : role.name) : p.roleId;
    return { date: formatShortSun(p.date), svc: (SERVICES[p.serviceIndex] || '') + ' service', role: roleName };
  }

  function firstNameOf(id) {
    var m = getMemberById(id);
    return m ? m.name.split(' ')[0] : 'Someone';
  }

  // ---------- coordinator: volunteer data from the server ----------
  function volAwayHas(memberId, isoDate) {
    return volData.away.some(function (a) { return a.memberId === memberId && a.dates.indexOf(isoDate) !== -1; });
  }

  // Lay volunteer changes on top of the roster (same rules as the server)
  function applyVolOverlay() {
    if (!state.roster || !state.roster.cells) return;
    volData.slots.forEach(function (s) {
      if (!(s.slotKey in state.roster.cells)) return;
      if (s.kind === 'cant' && state.roster.cells[s.slotKey] === s.memberId) state.roster.cells[s.slotKey] = null;
      if (s.kind === 'took' && !state.roster.cells[s.slotKey]) state.roster.cells[s.slotKey] = s.memberId;
    });
  }

  // Has the coordinator changed the roster since it was published? (Volunteer changes don't count.)
  function rosterDraftChanged() {
    var r = state.roster && state.roster.month === state.month ? state.roster : null;
    if (!r) return false;
    state.publishedCells = state.publishedCells || {};
    var snap = state.publishedCells[state.month];
    if (!snap) { state.publishedCells[state.month] = JSON.parse(JSON.stringify(r.cells)); return false; } // published before drafts existed
    var eff = Object.assign({}, snap);
    volData.slots.forEach(function (s) {
      if (!(s.slotKey in eff)) return;
      if (s.kind === 'cant' && eff[s.slotKey] === s.memberId) eff[s.slotKey] = null;
      if (s.kind === 'took' && !eff[s.slotKey]) eff[s.slotKey] = s.memberId;
    });
    var keys = Object.keys(Object.assign({}, eff, r.cells));
    return keys.some(function (k) { return (eff[k] || null) !== (r.cells[k] || null); });
  }

  function slotStatus(key) {
    var s = volData.slots.find(function (x) { return x.slotKey === key; });
    if (!s || !state.roster) return null;
    var cell = state.roster.cells[key];
    if ((s.kind === 'ok' || s.kind === 'took') && cell === s.memberId) return { kind: 'ok', by: s.memberId };
    if (s.kind === 'cant' && !cell) return { kind: 'cant', by: s.memberId };
    return null;
  }

  function refreshVolData(rerender) {
    if (!auth.user || vol.active) return Promise.resolve();
    return api('GET', '/api/vol/summary').then(function (r) {
      if (!r.ok) return;
      volData.links = r.body.links || [];
      volData.away = r.body.away || [];
      volData.slots = r.body.slots || [];
      volData.log = r.body.log || [];
      volData.loaded = true;
      volData.checkedAt = new Date();
      applyVolOverlay();
      if (rerender !== false && !ui.editingSlotKey && !document.activeElement.matches('input, textarea, select')) render();
    }).catch(function () {});
  }

  function startVolPolling() {
    clearInterval(volData.timer);
    volData.timer = setInterval(function () { if (!document.hidden) refreshVolData(); }, 30000);
  }

  // ---------- top-right menu ----------
  function updateMenu() {
    var resetBtn = document.getElementById('reset-sample-btn');
    if (resetBtn) resetBtn.hidden = !(auth.user && auth.user.isAdmin && !vol.active);
    var who = document.getElementById('menu-name');
    var isCoord = !!auth.user && !vol.active && !document.body.classList.contains('auth-mode');
    var isVol = vol.active;
    var whoName = isCoord ? auth.user.fullName : (isVol && vol.me ? vol.me.member.name : '');
    if (who) who.textContent = 'Menu';
    var whoLine = document.getElementById('menu-who');
    if (whoLine) { whoLine.hidden = !whoName; whoLine.textContent = whoName ? 'Signed in as ' + whoName : ''; }
    document.querySelectorAll('.menu-coord').forEach(function (el) { el.hidden = !isCoord; });
    var admin = document.getElementById('menu-coordinators');
    if (admin) admin.hidden = !(isCoord && auth.user.isAdmin);
    var out = document.getElementById('menu-logout');
    if (out) out.hidden = !(isCoord || isVol);
    var signedOut = !auth.user && !vol.active;
    var sb = document.getElementById('signin-btn');
    var mb = document.getElementById('menu-btn');
    if (sb) sb.hidden = !signedOut;
    if (mb) mb.hidden = signedOut;
    if (signedOut) closeMenu();
    document.body.classList.toggle('vol-limited', !!(vol.active && vol.me && vol.me.limited));
  }

  function closeMenu() {
    var panel = document.getElementById('menu-panel');
    var btn = document.getElementById('menu-btn');
    if (panel) panel.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  // ---------- welcome page (not signed in) ----------
  // The sign-in area: the welcome page with its role choice, or one of the forms
  function renderAuth() {
    updateMenu();
    if (auth.mode !== 'welcome' && auth.mode !== 'roster') {
      renderAuthForms();
      var box0 = document.getElementById('auth-view');
      var sw = box0 && box0.querySelector('.auth-switch');
      if (sw && (auth.mode === 'login' || auth.mode === 'signup')) {
        sw.insertAdjacentHTML('afterend', '<button type="button" class="btn btn-secondary back-box" data-auth-mode="welcome">Back</button>');
      }
      return;
    }
    var box = document.getElementById('auth-view');
    if (auth.mode === 'roster') {
      if (!pub.data && !pub.loading) loadPublic();
      box.innerHTML =
        '<div class="notice-banner" role="note"><b>Notice</b>Public view. Anyone can see this page. Names are shown only to people who sign in.</div>' +
        publicCalendarHtml() +
        '<button type="button" class="btn btn-secondary back-box" data-auth-mode="welcome">Back</button>';
      return;
    }
    if (!startPrev.data && !startPrev.loading) loadStartPreview();
    box.innerHTML =
      (auth.message ? '<div class="welcome-msg">' + msgHtml(auth.message, auth.messageOk) + '</div>' : '') +
      '<section class="panel" aria-labelledby="start-title">' +
        '<h2 id="start-title" class="panel-title start-title">Choose your role</h2>' +
        '<div class="role-choices">' +
          '<button type="button" class="signin-choice role-choice" data-start-role="admin"><b>Admin</b><span>Log in to plan the roster</span></button>' +
          '<button type="button" class="signin-choice role-choice" data-start-role="volunteer"><b>Volunteer</b><span>Serving opportunities and availability</span></button>' +
          '<button type="button" class="signin-choice role-choice" data-start-role="roster"><b>Worship Roster</b><span>See upcoming worship schedules</span></button>' +
        '</div>' +
        '<p class="panel-sub start-note">Only Admin needs to log in. Volunteer and Worship Roster do not.</p>' +
      '</section>' +
      startPreviewHtml();
  }

  // Start page: a short preview of the next day with services (public data, no names)
  var startPrev = { data: null, loading: false };

  function loadStartPreview() {
    var thisMonth = toIsoDate(new Date()).slice(0, 7);
    startPrev.loading = true;
    function get(month) {
      return api('GET', '/api/public/calendar?month=' + month).then(function (r) { return r.ok ? r.body : null; });
    }
    return get(thisMonth).then(function (d) {
      if (d && nextServiceDay(d)) return d;
      return get(moveMonth(thisMonth, 1)).then(function (d2) { return d2 || d; });
    }).then(function (d) {
      startPrev.loading = false;
      startPrev.data = d || { days: [] };
      if (auth.mode === 'welcome' && document.body.classList.contains('auth-mode')) renderAuth();
    }).catch(function () { startPrev.loading = false; startPrev.data = { days: [] }; });
  }

  function nextServiceDay(d) {
    var today = toIsoDate(new Date());
    return (d.days || []).find(function (x) { return x.date >= today && x.services && x.services.length; }) || null;
  }

  function worshipName(label) {
    if (label === '7:30 am service') return '7:30 am · Morning worship';
    if (label === '5:00 pm service') return '5:00 pm · Evening worship';
    return label.replace(/ service$/, '');
  }

  function serviceStatus(s, published) {
    var roles = s.roles || [];
    if (!published) return '<span class="pub-st">Being planned · ' + roles.length + (roles.length === 1 ? ' duty' : ' duties') + '</span>';
    var left = roles.filter(function (r) { return (r.filled || 0) < r.total; }).map(function (r) { return escapeHtml(r.name); });
    return left.length ? '<span class="pub-st need">Still needed: ' + left.join(', ') + '</span>' : '<span class="pub-st ok">✓ All duties filled</span>';
  }

  function startPreviewHtml() {
    var d = startPrev.data;
    var day = d && nextServiceDay(d);
    var body = !d
      ? '<p class="empty-note" style="margin:0;">Loading upcoming services…</p>'
      : !day
      ? '<p class="empty-note" style="margin:0;">No upcoming services yet.</p>'
      : '<p class="start-day">' + escapeHtml(formatLongDay(day.date)) + '</p>' +
        day.services.map(function (s) {
          return '<div class="pub-svc"><span class="pub-name">' + escapeHtml(worshipName(s.label)) + '</span>' + serviceStatus(s, d.published) + '</div>';
        }).join('');
    return '<section class="panel start-upcoming" aria-labelledby="upcoming-title">' +
      '<h2 id="upcoming-title" class="panel-title">Upcoming services</h2>' + body + '</section>';
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-start-role]');
    if (!el) return;
    var role = el.getAttribute('data-start-role');
    if (role === 'admin') {
      showAuth('login');
      var first = document.querySelector('#auth-view input');
      if (first) first.focus();
    } else if (role === 'volunteer') {
      openSignin(); signin.step = 'vol'; renderSignin();
      var vf = document.querySelector('#signin-body input'); if (vf) vf.focus();
    } else if (role === 'roster') {
      showAuth('roster');
      window.scrollTo(0, 0);
    }
  });

  function volOrWelcome() {
    return api('GET', '/api/v/me').then(function (r) {
      if (r.ok) { enterVolunteer(r.body); return; }
      showAuth(auth.mode === 'signup' || auth.mode === 'login' ? auth.mode : 'welcome', auth.mode === 'welcome' ? auth.message : '');
    }).catch(function () { showAuth('offline'); });
  }

  // ---------- volunteer mode ----------
  function enterVolunteer(me) {
    vol.active = true;
    vol.me = me;
    auth.user = null;
    document.body.classList.remove('auth-mode');
    document.body.classList.add('vol-mode');
    var authBox = document.getElementById('auth-view');
    if (authBox) authBox.innerHTML = '';
    if (!/^#(me|my-dates|open|team-roster)$/.test(window.location.hash)) {
      history.replaceState(null, '', window.location.pathname + '#me');
    }
    render();
  }

  function loadMe() {
    vol.loading = true;
    return api('GET', '/api/v/me').then(function (r) {
      vol.loading = false;
      if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
      if (!r.ok) { vol.err = (r.body && r.body.message) || 'Could not load your roster. Try again.'; render(); return; }
      vol.me = r.body;
      render();
    }).catch(function () { vol.loading = false; vol.err = 'Could not reach the app. Check your internet connection.'; render(); });
  }

  function leaveVolunteer(message) {
    vol.active = false;
    vol.me = null;
    vol.draft = null;
    vol.awayMonth = null;
    vol.savedAt = null;
    vol.range = null;
    document.body.classList.remove('vol-mode');
    document.body.classList.remove('vol-limited');
    history.replaceState(null, '', window.location.pathname);
    showAuth('welcome', message || '', !message);
  }

  function volAction(path, body, okMsg, after) {
    if (vol.busy) return;
    vol.busy = true;
    vol.err = '';
    render();
    api('POST', path, body).then(function (r) {
      vol.busy = false;
      if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
      if (!r.ok) { vol.err = (r.body && r.body.message) || 'That did not work. Please try again.'; vol.msg = ''; return loadMe(); }
      vol.msg = okMsg;
      if (after) after();
      return loadMe();
    }).catch(function () { vol.busy = false; vol.err = 'Could not reach the app. Check your internet connection.'; render(); });
  }

  function volRoute() {
    if (vol.me && vol.me.limited) return 'my-dates';
    var h = window.location.hash.replace('#', '');
    return ['me', 'my-dates', 'open', 'team-roster'].indexOf(h) !== -1 ? h : 'me';
  }

  function volNotice() {
    return (vol.msg ? '<p class="v-done" role="status">' + escapeHtml(vol.msg) + '</p>' : '') +
      (vol.err ? '<div class="form-msg" role="alert">' + escapeHtml(vol.err) + '</div>' : '');
  }

  function renderVolHome() {
    var me = vol.me;
    var month = formatMonthTitle(me.month);
    var html = '<section class="panel"><h2 class="v-hello">Hi ' + escapeHtml(me.member.name.split(' ')[0]) + '</h2>' +
      '<p class="panel-sub" style="margin:0;">Your serving for ' + escapeHtml(month) + '.</p>' + volNotice() + '</section>';
    if (!me.published) {
      return html + '<section class="panel"><h3 class="panel-title">The ' + escapeHtml(month) + ' roster is not out yet</h3>' +
        (me.reply
          ? '<p class="v-done">You told us your away dates (' + escapeHtml(timeAgo(me.reply.repliedAt)) + '). Thank you!</p><p class="panel-sub">You can still change them until the roster is out.</p><a class="btn btn-secondary" href="#my-dates">Change my away dates</a>'
          : '<p>The coordinator is planning it now. Which days are you away? It takes 10 seconds.</p><a class="btn btn-primary" href="#my-dates">Tell us your away dates</a>') +
        '</section>';
    }
    var dis = vol.busy ? ' disabled' : '';
    var toConfirm = me.mine.filter(function (d) { return !d.confirmed; }).length;
    html += '<section class="panel"><h3 class="panel-title">My serving dates</h3>' +
      (me.mine.length
        ? '<p class="panel-sub" style="margin:0;">' + (toConfirm ? toConfirm + ' to confirm. Tap "I\'ll be there" so the coordinator knows.' : 'All confirmed. Thank you for serving!') + '</p>' +
          '<ul class="v-list">' + me.mine.map(function (d) {
            var t = slotWords(d.slotKey);
            return '<li class="v-duty' + (d.confirmed ? ' v-duty--ok' : '') + '">' +
              '<div class="v-duty-main"><div class="v-duty-date">' + escapeHtml(t.date) + ' · ' + escapeHtml(t.svc) + '</div>' +
              '<div class="v-duty-role">' + escapeHtml(t.role) + ' ' + (d.confirmed ? '<span class="v-pill v-pill--ok">Confirmed</span>' : '<span class="v-pill v-pill--wait">Please confirm</span>') + '</div></div>' +
              '<div class="v-duty-actions">' +
                (d.confirmed ? '' : '<button type="button" class="btn btn-primary btn-sm" data-v-ok="' + escapeHtml(d.slotKey) + '"' + dis + '>I\'ll be there</button>') +
                '<button type="button" class="btn btn-secondary btn-sm" data-v-cant="' + escapeHtml(d.slotKey) + '"' + dis + '>I can\'t make it</button>' +
              '</div></li>';
          }).join('') + '</ul>'
        : '<p class="empty-note">You are not on the roster this month. Want to help? See the open slots.</p>') +
      '</section>';
    html += '<section class="panel"><h3 class="panel-title">Open slots</h3>' +
      (me.open.length
        ? '<p>' + me.open.length + (me.open.length === 1 ? ' slot needs someone, and you can do it.' : ' slots need someone, and you can do them.') + '</p><a class="btn btn-secondary" href="#open">See open slots</a>'
        : '<p class="empty-note" style="margin:0;">No open slots that fit you right now.</p>') + '</section>';
    return html;
  }

  function awayMonthNow() {
    var ms = vol.me.awayMonths || [];
    var cur = ms.find(function (m) { return m.month === vol.awayMonth; }) || ms[0];
    vol.awayMonth = cur ? cur.month : null;
    return cur;
  }

  function clockTime(d) {
    if (zhDates()) return ZH_FMT.clockTime(d);
    return new Date(d).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
  }

  var REASONS = ['Outstation', 'Work', 'Family', 'Not well'];

  function reasonChips(attr, date, current) {
    return '<div class="reason-chips" role="group" aria-label="Quick reason">' + REASONS.map(function (r) {
      return '<button type="button" class="reason-chip" ' + attr + '="' + escapeHtml(r) + '"' + (date ? ' data-date="' + date + '"' : '') + ' aria-pressed="' + (current === r) + '">' + escapeHtml(r) + '</button>';
    }).join('') + '</div>';
  }

  function renderVolDates() {
    var me = vol.me;
    var am = awayMonthNow();
    if (!am) return '<section class="panel"><p class="empty-note">Nothing to show yet.</p></section>';
    var today = toIsoDate(new Date());
    var grid = calendarGridHtml(am.month, function (iso) {
      var away = am.away.indexOf(iso) !== -1 || am.coordAway.indexOf(iso) !== -1;
      var serving = am.serving[iso];
      var svc = am.services[iso];
      var past = iso < today;
      if (away) return { cls: 'away', pill: 'Away', sub: serving ? 'On roster' : (svc || ''), aria: 'Not available' + (serving ? ', you are on the roster' : ''), disabled: past };
      if (serving) return { cls: 'serve', pill: 'Serving', sub: svc || '', aria: 'You serve: ' + serving, disabled: past };
      if (svc) return { cls: 'plain', sub: svc, aria: svc, disabled: past };
      return past ? { cls: '', disabled: true } : null;
    }, null, true, 'data-v-cal');
    var ms = me.awayMonths || [];
    var mi = ms.findIndex(function (m) { return m.month === am.month; });
    var prevM = mi > 0 ? ms[mi - 1].month : '';
    var nextM = mi < ms.length - 1 ? ms[mi + 1].month : '';
    var switcher = '<div class="cal-top v-month-nav">' +
        '<button type="button" class="btn btn-secondary btn-sm"' + (prevM ? ' data-v-month="' + prevM + '"' : ' disabled') + ' aria-label="Previous month">&lsaquo;</button>' +
        '<h3 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(am.month)) + '</h3>' +
        '<button type="button" class="btn btn-secondary btn-sm"' + (nextM ? ' data-v-month="' + nextM + '"' : ' disabled') + ' aria-label="Next month">&rsaquo;</button>' +
      '</div>';
    var saved = vol.busy
      ? '<p class="saved-line busy" role="status">Saving…</p>'
      : (vol.savedAt ? '<p class="saved-line" role="status">✓ Saved at ' + escapeHtml(clockTime(vol.savedAt)) + '</p>'
        : (am.repliedAt ? '<p class="saved-line" role="status">Last updated ' + escapeHtml(timeAgo(am.repliedAt)) + '</p>' : '<p class="saved-line" role="status"></p>'));
    var dis = vol.busy ? ' disabled' : '';
    var rows = am.away.concat(am.coordAway.filter(function (d) { return am.away.indexOf(d) === -1; })).sort().map(function (d) {
      var byCoord = am.away.indexOf(d) === -1;
      var reason = (am.reasons || {})[d] || '';
      var past = d < today;
      // Saved days are plain rows; Edit opens the reason form. Red is only used on the calendar.
      var editing = !byCoord && !past && vol.editReason === d;
      return '<li><div class="ar-top"><span>' + escapeHtml(formatLongDay(d)) + (reason && !editing ? ' <span class="ar-why">· ' + escapeHtml(reason) + '</span>' : '') + '</span>' +
          (byCoord ? '<small>Recorded by the coordinator</small>' : (past ? '<small>Passed</small>' :
            '<span class="ar-btns">' + (editing ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-v-edit-reason="' + d + '"' + dis + '>Edit</button>') +
            '<button type="button" class="btn btn-secondary btn-sm" data-v-undo="' + d + '"' + dis + '>I can serve</button></span>')) + '</div>' +
        (am.serving[d] && !past ? '<div class="ar-note">You are on the roster: ' + escapeHtml(am.serving[d]) + '. The coordinator has been told.</div>' : '') +
        (!editing ? '' : reasonChips('data-v-reason-pick', d, reason) +
          '<div class="ar-reason"><input class="input" maxlength="60" data-v-reason="' + d + '" value="' + escapeHtml(reason) + '" placeholder="Or type a reason (optional)" aria-label="Reason for ' + escapeHtml(formatLongDay(d)) + '">' +
          '<button type="button" class="btn btn-primary btn-sm" data-v-reason-save="' + d + '"' + dis + '>Save</button></div>') +
        '</li>';
    }).join('');
    var months = me.awayMonths || [];
    var minD = today;
    var maxD = months.length ? (function (m) { var p = m.split('-').map(Number); return toIsoDate(new Date(p[0], p[1], 0)); })(months[months.length - 1].month) : today;
    var r = vol.range || {};
    var rangeForm = '<section class="panel"><h2 class="panel-title">Away for several days?</h2>' +
      '<p class="panel-sub" style="margin:0;">For example a holiday. Choose the first and last day.</p>' +
      '<form id="v-range-form" class="range-form" novalidate>' +
        '<div class="field"><label for="v-from">From</label><input id="v-from" type="date" class="input" min="' + minD + '" max="' + maxD + '" value="' + escapeHtml(r.from || '') + '" required></div>' +
        '<div class="field"><label for="v-to">To</label><input id="v-to" type="date" class="input" min="' + minD + '" max="' + maxD + '" value="' + escapeHtml(r.to || '') + '" required></div>' +
        '<div class="field full"><span style="font-weight:700;">Reason (optional)</span>' + reasonChips('data-v-range-reason', '', r.reason || '') + '</div>' +
        '<div class="full"><button type="submit" class="btn btn-primary"' + dis + '>Mark these days not available</button></div>' +
      '</form></section>';
    var top = '<section class="panel"><div class="v-topline"><h2 class="v-hello">Hi ' + escapeHtml(me.member.name.split(' ')[0]) + '</h2>' +
        (me.limited ? '<span>Not you? <button type="button" class="btn btn-secondary btn-sm" id="v-logout">Log out</button></span>' : '') + '</div></section>';
    var sv = am.servingList || [];
    var servingPanel = '<section class="panel"><h2 class="panel-title">My serving days</h2>' +
      '<p class="panel-sub" style="margin:0;">' + escapeHtml(formatMonthTitle(am.month)) + '</p>' +
      (sv.length
        ? '<ul class="my-serving">' + sv.map(function (x) {
            return '<li><span>' + escapeHtml(formatShortSun(x.date)) + '</span><span class="ms-sep"> · </span><span>' + escapeHtml(x.svc) + '</span><span class="ms-sep"> · </span><span>' + escapeHtml(x.role) + '</span></li>';
          }).join('') + '</ul>'
        : '<p class="empty-note">' + (am.published ? 'No duties this month yet.' : 'No duties this month yet. The roster is not out yet.') + '</p>') +
      '</section>';
    return (me.limited ? top : '') + servingPanel + '<section class="panel cal-panel"><h2 class="panel-title">My availability</h2>' + switcher +
        '<p class="panel-sub">Tap a date you are <strong>not available</strong>. Tap it again to undo. It saves straight away.</p>' +
        volNotice() + grid +
        '<div class="cal-legend-row"><span class="lg-away">Not available</span><span class="lg-serve">You serve</span><span class="lg-svc">Service or event</span></div>' +
        saved +
      '</section>' +
      '<section class="panel"><h2 class="panel-title">Not available in ' + escapeHtml(formatMonthTitle(am.month)) + ' (' + (am.away.length + am.coordAway.filter(function (d) { return am.away.indexOf(d) === -1; }).length) + ')</h2>' +
        (rows ? '<ul class="away-rows">' + rows + '</ul>'
          : '<p class="empty-note">None. You are available every day this month.</p>' +
            (am.repliedAt ? '' : '<button type="button" class="btn btn-primary" id="v-all-free" style="margin-top:10px;"' + dis + '>I\'m available every day this month</button>')) +
      '</section>' + rangeForm;
  }

  function volSaveDay(date, away, reason) {
    if (vol.busy) return;
    var am = awayMonthNow();
    // show it straight away, then save
    if (away && am.away.indexOf(date) === -1) am.away.push(date);
    if (!away) am.away = am.away.filter(function (d) { return d !== date; });
    vol.busy = true; vol.err = ''; vol.msg = '';
    render();
    api('POST', '/api/v/day', { date: date, away: away, reason: reason || '' }).then(function (r) {
      vol.busy = false;
      if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
      if (!r.ok) { vol.err = (r.body && r.body.message) || 'Not saved. Please try again.'; return loadMe(); }
      vol.savedAt = r.body.savedAt;
      var day = formatLongDay(date);
      vol.msg = !away ? 'Saved: you can serve on ' + day + '.'
        : (r.body.rostered ? 'Saved. You are on the roster that day, so the coordinator will be told.' : 'Saved: not available on ' + day + '.');
      return loadMe();
    }).catch(function () { vol.busy = false; vol.err = 'Not saved. Check your internet connection and try again.'; loadMe(); });
  }

  function renderVolOpen() {
    var me = vol.me;
    if (!me.published) return '<section class="panel"><h2 class="panel-title">Open slots</h2><p class="empty-note">The roster is not out yet.</p></section>';
    var row = function (k, canTake) {
      var t = slotWords(k);
      return '<li class="v-duty' + (canTake ? '' : ' v-duty--cant') + '"><div class="v-duty-main"><div class="v-duty-date">' + escapeHtml(t.date) + ' · ' + escapeHtml(t.svc) + '</div>' +
        '<div class="v-duty-role">' + escapeHtml(t.role) + '</div></div>' +
        (canTake ? '<div class="v-duty-actions"><button type="button" class="btn btn-primary btn-sm" data-v-take="' + escapeHtml(k) + '"' + (vol.busy ? ' disabled' : '') + '>I\'ll take it</button></div>' : '') + '</li>';
    };
    return '<section class="panel"><h2 class="panel-title">Open slots you can take</h2>' +
      '<p class="panel-sub">Only roles you serve in, on Sundays you are free, and within the monthly limit of ' + me.cap + '.</p>' + volNotice() +
      (me.open.length ? '<ul class="v-list">' + me.open.map(function (k) { return row(k, true); }).join('') + '</ul>' : '<p class="empty-note">Nothing that fits you right now.</p>') +
      '</section>' +
      (me.otherOpen.length
        ? '<section class="panel"><h3 class="panel-title">Other open slots</h3><p class="panel-sub">These need someone with a different role. Know someone? Tell them.</p><ul class="v-list">' +
          me.otherOpen.map(function (k) { return row(k, false); }).join('') + '</ul></section>'
        : '');
  }

  function renderVolRoster() {
    var me = vol.me;
    if (!me.published) return '<section class="panel"><h2 class="panel-title">Roster</h2><p class="empty-note">The roster for ' + escapeHtml(formatMonthTitle(me.month)) + ' is not out yet.</p></section>';
    var groups = [];
    me.roster.forEach(function (r) {
      var info = me.info[r.slotKey] || {};
      var g = groups[groups.length - 1];
      if (!g || g.iso !== info.iso) { g = { iso: info.iso, date: info.date, svcs: [] }; groups.push(g); }
      var sv = g.svcs[g.svcs.length - 1];
      if (!sv || sv.sid !== info.sid) { sv = { sid: info.sid, label: info.svc, rows: [] }; g.svcs.push(sv); }
      sv.rows.push('<div class="v-roster-row' + (r.me ? ' me' : '') + '"><span>' + escapeHtml(info.role || '') + '</span>' +
        (r.name ? '<span>' + escapeHtml(r.name) + '</span>' : '<span class="tbc">Needs someone</span>') + '</div>');
    });
    var days = groups.map(function (g) {
      return '<div class="v-roster-day"><h3>' + escapeHtml(g.date) + '</h3>' + g.svcs.map(function (sv) {
        return '<div class="v-roster-svc"><h4>' + escapeHtml(sv.label) + '</h4>' + sv.rows.join('') + '</div>';
      }).join('') + '</div>';
    }).join('');
    return '<section class="panel"><h2 class="panel-title">Full roster · ' + escapeHtml(formatMonthTitle(me.month)) + '</h2>' +
      '<p class="panel-sub">Your name is highlighted. This page always shows the latest version.</p>' + days + '</section>';
  }

  function renderVolunteer() {
    var route = volRoute();
    ui.route = route;
    syncNavTabs();
    updateMenu();
    var n = vol.me && vol.me.published ? vol.me.open.length : 0;
    var badge = document.getElementById('v-open-count');
    if (badge) { badge.textContent = n; badge.hidden = n === 0; }
    var c = document.getElementById('app-view');
    if (!vol.me) { c.innerHTML = '<div class="empty-note">Loading…</div>'; return; }
    if (route === 'my-dates') c.innerHTML = renderVolDates();
    else if (route === 'open') c.innerHTML = renderVolOpen();
    else if (route === 'team-roster') c.innerHTML = renderVolRoster();
    else c.innerHTML = renderVolHome();
  }

  // ---------- coordinator: replies tab (F8) ----------
  function reminderText(missing) {
    if (curLang === 'zh') return zhReminderText(missing);
    var link = window.location.origin + '/';
    return 'Hi! A reminder from the English congregation roster team. We are planning the ' + formatMonthTitle(state.month) + ' roster. ' +
      'Please open the church roster website, tap "Sign in", choose "Volunteer" and type your name. Then tap the days you are not available. It takes 30 seconds. ' +
      '\n\nThank you for serving!' +
      (missing.length ? '\n\n(Not replied yet: ' + missing.map(function (m) { return m.name; }).join(', ') + ')' : '') +
      '\n\n' + link;
  }

  function renderRepliesScreen(monthArg) {
    var month = monthArg || state.month;
    var replied = {};
    volData.away.forEach(function (a) { if (a.month === month) replied[a.memberId] = a; });
    var members = state.members.filter(function (m) { return !m.onBreak; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var done = members.filter(function (m) { return replied[m.id]; });
    var missing = members.filter(function (m) { return !replied[m.id]; });
    var hasLink = {};
    volData.links.forEach(function (l) { hasLink[l.memberId] = l; });
    var pct = members.length ? Math.round(done.length / members.length * 100) : 0;
    if (!members.length) {
      return '<section class="panel"><h2 class="panel-title">Volunteer replies</h2><p class="empty-note">No members yet. Add members on the <a href="#members">Members</a> page, then send each one their link.</p></section>';
    }
    return '<section class="summary-strip summary-simple" aria-label="Replies">' +
        '<div class="sum-head"><span class="sum-big">' + done.length + ' of ' + members.length + '</span> volunteers updated their availability for ' + escapeHtml(formatMonthTitle(month)) + '</div>' +
        '<div class="sum-bar" role="progressbar" aria-label="Replies" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>' +
        '<ul class="sum-todo"><li>Dates people are not available count straight away, so <a href="#roster">Generate</a> never puts them on those days.</li></ul>' +
      '</section>' +
      '<div class="reply-cols">' +
        '<section class="panel"><h2 class="panel-title">Not replied yet (' + missing.length + ')</h2>' +
          (missing.length
            ? '<ul class="reply-list">' + missing.map(function (m) {
                return '<li><span>' + escapeHtml(m.name) + '</span></li>';
              }).join('') + '</ul>' +
              '<p class="panel-sub" style="margin-top:12px;">Send one reminder in the WhatsApp group instead of messaging each person.</p>' +
              '<button type="button" class="btn btn-primary" id="copy-reminder-btn">Copy reminder message</button>' +
              (ui.v2CopyMsg ? ' <span class="pdf-status" role="status">' + escapeHtml(ui.v2CopyMsg) + '</span>' : '') +
              '<textarea class="reminder-box" id="reminder-text" readonly aria-label="Reminder message">' + escapeHtml(reminderText(missing)) + '</textarea>'
            : '<p class="v-done">Everyone has replied.</p>') +
        '</section>' +
        '<section class="panel"><h2 class="panel-title">Replied (' + done.length + ')</h2>' +
          (done.length
            ? '<ul class="reply-list">' + done.map(function (m) {
                var d = replied[m.id].dates;
                return '<li><span>' + escapeHtml(m.name) + '<br><small>' + (d.length ? 'not available ' + d.map(formatShortSun).join(', ') : 'available every day') + '</small></span><small>' + escapeHtml(timeAgo(replied[m.id].repliedAt)) + '</small></li>';
              }).join('') + '</ul>'
            : '<p class="empty-note">No replies yet.</p>') +
        '</section>' +
      '</div>';
  }

  // ---------- coordinator: publish, slot status, feed (F9, F10) ----------
  function decorateRoster() {
    var r = state.roster && state.roster.month === state.month ? state.roster : null;
    if (!r || !Object.keys(r.cells).some(function (k) { return r.cells[k]; })) return;
    var keys = getRosterSlotKeys(state.month);
    var filled = keys.filter(function (k) { return r.cells[k]; });
    var ok = filled.filter(function (k) { var s = slotStatus(k); return s && s.kind === 'ok'; }).length;
    var cant = keys.filter(function (k) { var s = slotStatus(k); return s && s.kind === 'cant'; }).length;
    var pub = state.published && state.published[state.month];
    var draft = pub && rosterDraftChanged();
    // Roster page: only problems that are on the roster right now. The full feed is on Availability.
    var clashes = keys.filter(function (k) { return r.cells[k] && isMemberAwayOnDate(r.cells[k], parseSlotKey(k).date); });
    var feed = clashes.length
      ? '<h3 class="feed-title">Needs your attention (' + clashes.length + ')</h3><ul class="v-log">' + clashes.map(function (k) {
          var w = slotWords(k);
          var m = getMemberById(r.cells[k]);
          return '<li class="warn">' + escapeHtml((m ? m.name : 'Someone') + ' is not available on ' + w.date + ' (' + w.role + ', ' + w.svc + '). Tap that day and choose someone else.') + '</li>';
        }).join('') + '</ul><p class="panel-sub" style="margin:6px 0 0;">See all updates on <a href="#availability">Availability</a>.</p>'
      : '';
    var hideLink = '<button type="button" class="link-btn pub-hide" id="unpublish-btn">Hide from volunteers</button>';
    var panel = draft
      ? '<section class="panel pub-draft" aria-label="Changes not published"><div class="pub-bar"><div>' +
          '<h2 class="panel-title" style="margin:0;">Changes not published yet</h2>' +
          '<p class="panel-sub" style="margin:2px 0 0;">Volunteers still see the roster you published ' + escapeHtml(timeAgo(pub)) + '. Publish to share your changes.</p>' +
        '</div><button type="button" class="btn btn-primary" id="publish-btn">Publish changes</button></div>' + hideLink + feed + '</section>'
      : pub
      ? '<section class="panel" aria-label="Published"><div class="pub-bar"><div>' +
          '<h2 class="panel-title" style="margin:0;">Published</h2>' +
          '<p class="panel-sub" style="margin:2px 0 0;">Volunteers can see this roster.</p>' +
          '<div class="pub-stats"><span class="v-pill v-pill--ok">' + ok + ' confirmed</span>' +
          '<span class="v-pill v-pill--wait">' + (filled.length - ok) + ' not confirmed yet</span>' +
          (cant ? '<span class="v-pill v-pill--cant">' + cant + ' can\'t make it</span>' : '') + '</div>' +
        '</div></div>' + hideLink + feed + '</section>'
      : '<section class="panel" aria-label="Share with volunteers"><div class="pub-bar"><div>' +
          '<h2 class="panel-title" style="margin:0;">Ready? Share it with volunteers</h2>' +
          '<p class="panel-sub" style="margin:2px 0 0;">Serving days are shown once the roster is published.</p>' +
        '</div><button type="button" class="btn btn-primary" id="publish-btn">Publish roster</button></div>' + feed + '</section>';
    var summary = document.querySelector('#app-view .summary-anchor');
    if (summary) summary.insertAdjacentHTML('afterend', panel);
    document.querySelectorAll('#app-view .slot-btn[data-slot-key]').forEach(function (btn) {
      var key0 = btn.getAttribute('data-slot-key');
      var who = r.cells[key0];
      if (who && isMemberAwayOnDate(who, parseSlotKey(key0).date)) {
        btn.classList.add('slot-btn--away');
        var spot0 = btn.querySelector('.slot-person') || btn.querySelector('.slot-text') || btn;
        spot0.insertAdjacentHTML('afterend', '<span class="slot-v2 slot-v2--away">Not available. Find someone else</span>');
      }
      var st = slotStatus(key0);
      if (!st) return;
      var spot = btn.querySelector('.slot-person') || btn.querySelector('.slot-text') || btn;
      spot.insertAdjacentHTML('afterend', st.kind === 'ok'
        ? '<span class="slot-v2 slot-v2--ok">✓ Confirmed</span>'
        : '<span class="slot-v2 slot-v2--cant">' + escapeHtml(firstNameOf(st.by)) + ' can\'t make it</span>');
    });
  }

  // ---------- coordinator: personal links on the Members page (F4) ----------
  function decorateMembers() {
    var hasLink = {};
    volData.links.forEach(function (l) { hasLink[l.memberId] = l; });
    document.querySelectorAll('#app-view .member-card').forEach(function (card) {
      var del = card.querySelector('[data-edit-roles]');
      if (!del) return;
      var id = del.getAttribute('data-edit-roles');
      var l = hasLink[id];
      var actions = card.querySelector('.member-actions');
      actions.insertAdjacentHTML('afterbegin',
        '<button type="button" class="btn btn-sm btn-secondary" data-vol-link="' + escapeHtml(id) + '">' + (l ? 'Send link again' : 'Send sign-in link') + '</button>');
      if (l) {
        var badge = l.lastUsedAt ? '<span class="v-pill v-pill--ok">Link opened ✓</span>' : '<span class="v-pill v-pill--wait">Link sent, not opened yet</span>';
        card.querySelector('.member-top').insertAdjacentHTML('afterend', '<p class="link-info">' + badge + '</p>');
      }
      if (ui.linkFor === id && ui.linkErr) {
        card.insertAdjacentHTML('beforeend', '<div class="form-msg" role="alert">' + escapeHtml(ui.linkErr) + '</div>');
      }
      if (ui.linkFor === id && ui.linkText) {
        card.insertAdjacentHTML('beforeend',
          '<div class="link-box"><p><strong>Send ' + escapeHtml(getMemberById(id).name.split(' ')[0]) + ' their sign-in link</strong>. It lets them sign in without a password, so send it only to them.</p>' +
          '<div class="coord-actions"><a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(ui.linkText) + '">Send on WhatsApp</a>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="copy-link-btn">Copy message</button>' +
          '<button type="button" class="btn btn-quiet btn-sm" id="close-link-btn">Close</button>' +
          (ui.linkMsg ? '<span class="pdf-status" role="status">' + escapeHtml(ui.linkMsg) + '</span>' : '') + '</div>' +
          '<details class="link-more"><summary>Show message</summary><textarea class="reminder-box" readonly id="link-text" aria-label="Sign-in link message">' + escapeHtml(ui.linkText) + '</textarea></details>' +
          (ui.linkWasResend ? '<p class="panel-sub">The link sent earlier no longer works. Ask them to use this one.</p>' : '') + '</div>');
      }
    });
  }

  // ---------- coordinator: availability (Sprint 4) ----------
  function feedHtml(n) {
    if (!volData.log.length) return '';
    return '<h3 class="feed-title">Latest updates</h3><ul class="v-log">' + volData.log.slice(0, n).map(function (l) {
      var warn = l.text.indexOf('⚠') === 0;
      return '<li' + (warn ? ' class="warn"' : '') + '><time>' + escapeHtml(timeAgo(l.at)) + '</time>' + escapeHtml(l.text.replace(/^⚠ /, '⚠ ')) + '</li>';
    }).join('') + '</ul>';
  }

  // Who is not available on each date of a month: from volunteers and from the coordinator
  function unavailableByDate(month) {
    var out = {};
    var add = function (date, memberId, reason, by, at) {
      if (date.slice(0, 7) !== month) return;
      var m = getMemberById(memberId);
      if (!m) return;
      var list = out[date] = out[date] || [];
      var have = list.find(function (x) { return x.memberId === memberId; });
      if (have) { if (!have.reason && reason) have.reason = reason; return; }
      list.push({ memberId: memberId, name: m.name, reason: reason || '', by: by, at: at });
    };
    volData.away.forEach(function (a) {
      a.dates.forEach(function (d) { add(d, a.memberId, (a.reasons || {})[d], 'volunteer', a.repliedAt); });
    });
    (state.away || []).forEach(function (a) {
      var d = parseIso(a.from > month + '-01' ? a.from : month + '-01');
      var end = a.to;
      while (toIsoDate(d) <= end && toIsoDate(d).slice(0, 7) === month) {
        add(toIsoDate(d), a.memberId, a.note, 'coordinator', null);
        d.setDate(d.getDate() + 1);
      }
    });
    Object.keys(out).forEach(function (d) { out[d].sort(function (a, b) { return a.name.localeCompare(b.name); }); });
    return out;
  }

  function dutiesOn(memberId, date) {
    var r = state.roster;
    if (!r || !r.cells || r.month !== date.slice(0, 7)) return [];
    return Object.keys(r.cells).filter(function (k) { return k.indexOf(date + '|') === 0 && r.cells[k] === memberId; }).map(function (k) {
      var w = slotWords(k);
      return w.role + ', ' + w.svc;
    });
  }

  function renderAvailabilityPage() {
    var month = ui.avMonth || state.month;
    ui.avMonth = month;
    var byDate = unavailableByDate(month);
    var dates = getRosterDates(month);
    if (!ui.avDate || ui.avDate.slice(0, 7) !== month) {
      var today = toIsoDate(new Date());
      ui.avDate = Object.keys(byDate).sort().find(function (d) { return d >= today; }) || dates.find(function (d) { return d >= today; }) || dates[0] || month + '-01';
    }
    var grid = calendarGridHtml(month, function (iso) {
      var list = byDate[iso] || [];
      var clash = list.some(function (x) { return dutiesOn(x.memberId, iso).length; });
      var svc = dates.indexOf(iso) !== -1;
      if (list.length) return { cls: clash ? 'away' : 'warn', pill: list.length + ' away', sub: clash ? 'Roster clash' : '', aria: list.length + ' not available' + (clash ? ', roster clash' : '') };
      if (svc) return { cls: 'plain', aria: 'Everyone available' };
      return null;
    }, ui.avDate, true, 'data-av-cal');
    var list = byDate[ui.avDate] || [];
    var detail = '<div class="day-panel"><h3 class="day-title">' + escapeHtml(formatLongDay(ui.avDate)) + '</h3>' +
      (list.length
        ? '<p class="panel-sub" style="margin:0;">' + list.length + (list.length === 1 ? ' person is' : ' people are') + ' not available.</p><ul class="av-list">' + list.map(function (x) {
            var duty = dutiesOn(x.memberId, ui.avDate);
            return '<li><div class="av-name">' + escapeHtml(x.name) + '</div>' +
              '<div class="av-meta">' + (x.reason ? escapeHtml(x.reason) + ' · ' : '') + (x.by === 'volunteer' ? 'Updated by them' + (x.at ? ' ' + escapeHtml(timeAgo(x.at)) : '') : 'Recorded by a coordinator') + '</div>' +
              (duty.length ? '<div class="av-duty">On the roster: ' + escapeHtml(duty.join('; ')) + '. <a href="#roster">Find someone else</a></div>' : '') +
              '</li>';
          }).join('') + '</ul>'
        : '<p class="empty-note" style="margin:0;">Everyone is available.</p>') +
      '</div>';
    var checked = volData.checkedAt ? clockTime(volData.checkedAt) : '';
    return '<section class="panel cal-panel" aria-label="Availability calendar">' +
        '<div class="cal-top">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-av-month="' + moveMonth(month, -1) + '" aria-label="Previous month">&lsaquo;</button>' +
          '<h2 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(month)) + '</h2>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-av-month="' + moveMonth(month, 1) + '" aria-label="Next month">&rsaquo;</button>' +
        '</div>' +
        '<p class="panel-sub" style="margin:0 0 8px;"><span class="live-dot" aria-hidden="true"></span>Updates by itself every 30 seconds' + (checked ? '. Last checked ' + escapeHtml(checked) : '') + '. Tap a date to see who and why.</p>' +
        grid +
        '<div class="cal-legend-row"><span class="lg-warn">Someone not available</span><span class="lg-away">Not available but on the roster</span><span class="lg-svc">Service day</span></div>' +
        detail +
      '</section>' +
      renderRepliesScreen(month) +
      renderAvailabilityScreen().replace('>Record absence dates<', '>Add for someone who told you directly<').replace('>Record absence dates<', '>Add for someone who told you directly<');
  }

  // ---------- render wrapper ----------
  // Draws whatever is showing: the volunteer view, the availability page or the coordinator screens
  function render() {
    document.body.classList.toggle('page-profile', !vol.active && window.location.hash === '#profile');
    if (vol.active) { renderVolunteer(); return; }
    updateMenu();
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
      state.published = state.published || {};
      state.published[state.month] = nowIso();
      // Volunteers see this copy. Later edits stay a draft until Publish changes.
      state.publishedCells = state.publishedCells || {};
      if (state.roster && state.roster.month === state.month) state.publishedCells[state.month] = JSON.parse(JSON.stringify(state.roster.cells));
      saveState();
      render();
      return;
    }
    if (t.closest('#unpublish-btn')) {
      if (state.published) delete state.published[state.month];
      if (state.publishedCells) delete state.publishedCells[state.month];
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

  // ---------- start ----------
  function startApp() {
    var m = window.location.hash.match(/^#v=([0-9a-f]{64})$/);
    if (m) {
      history.replaceState(null, '', window.location.pathname);
      api('POST', '/api/v/session', { token: m[1] }).then(function (r) {
        if (!r.ok) { showAuth('welcome', (r.body && r.body.message) || 'This link does not work.'); return; }
        return api('GET', '/api/v/me').then(function (me) {
          if (me.ok) enterVolunteer(me.body); else showAuth('welcome', (me.body && me.body.message) || 'Could not open your roster.');
        });
      }).catch(function () { showAuth('offline'); });
      return;
    }
    checkAuth();
  }

  // =====================================================================
  // Sprint 2: calendar view, special events on any day, public calendar
  // =====================================================================
  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function formatLongDay(iso) {
    if (zhDates()) return ZH_FMT.formatLongDay(iso);
    return parseIso(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  // A month grid. dayInfo(iso) -> { cls, pill, sub } or null; empty days are clickable only when allowEmpty
  function calendarGridHtml(monthStr, dayInfo, selected, allowEmpty, attr) {
    attr = attr || 'data-cal-date';
    var todayIso = toIsoDate(new Date());
    var first = parseIso(monthStr + '-01');
    var startDow = first.getDay();
    var daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    var html = (zhDates() ? ZH_WD : WEEKDAYS).map(function (d) { return '<div class="cal-h" aria-hidden="true">' + d + '</div>'; }).join('');
    for (var b = 0; b < startDow; b++) html += '<div class="cal-blank" aria-hidden="true"></div>';
    for (var d = 1; d <= daysIn; d++) {
      var iso = monthStr + '-' + String(d).padStart(2, '0');
      var info = dayInfo(iso);
      var can = (!!info || allowEmpty) && !(info && info.disabled);
      html += '<button type="button" class="cal-day' + (info && info.cls ? ' cal-day--' + info.cls : '') + (iso === selected ? ' is-selected' : '') + (iso === todayIso ? ' is-today' : '') + (info && info.disabled ? ' is-past' : '') + '"' +
        ' ' + attr + '="' + iso + '"' + (can ? '' : ' disabled') + ' aria-pressed="' + (iso === selected) + '"' +
        ' aria-label="' + escapeHtml(formatLongDay(iso) + (info && info.aria ? ', ' + info.aria : '')) + '">' +
        '<span class="cal-num">' + d + (iso === todayIso ? ' <span class="cal-today">Today</span>' : '') + '</span>' +
        (info && info.sub ? '<span class="cal-sub">' + escapeHtml(info.sub) + '</span>' : '') +
        (info && info.pill ? '<span class="cal-pill">' + escapeHtml(info.pill) + '</span>' : '') +
        '</button>';
    }
    return '<div class="cal-grid" role="group" aria-label="' + escapeHtml(formatMonthTitle(monthStr)) + '">' + html + '</div>';
  }

  function pickCalDate(monthStr, dates) {
    if (ui.calDate && ui.calDate.slice(0, 7) === monthStr) return ui.calDate;
    var today = toIsoDate(new Date());
    var next = dates.find(function (d) { return d >= today; });
    ui.calDate = next || dates[0] || (monthStr + '-01');
    return ui.calDate;
  }

  function moveMonth(monthStr, step) {
    var p = monthStr.split('-').map(Number);
    var dt = new Date(p[0], p[1] - 1 + step, 1);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
  }

  // ---------- coordinator calendar ----------
  function coordCalendarHtml(roster) {
    var month = state.month;
    var dates = getRosterDates(month);
    var sel = pickCalDate(month, dates);
    var keys = roster ? getRosterSlotKeys(month) : [];
    var grid = calendarGridHtml(month, function (iso) {
      if (dates.indexOf(iso) === -1) return null;
      var evs = (state.events || []).filter(function (e) { return e.date === iso; });
      var sub = evs.length ? evs[0].name + (evs.length > 1 ? ' +' + (evs.length - 1) : '') : '';
      if (!roster) return { cls: '', sub: sub, aria: sub || 'Services' };
      var dayKeys = keys.filter(function (k) { return k.indexOf(iso + '|') === 0; });
      var filled = dayKeys.filter(function (k) { return roster.cells[k]; }).length;
      // No colours: a day only stands out when it is tapped. A small count shows once someone is on it.
      return { cls: filled ? 'count' : '', pill: filled ? filled + '/' + dayKeys.length : '', sub: sub, aria: filled + ' of ' + dayKeys.length + ' roles filled' + (sub ? ', ' + sub : '') };
    }, sel, true);
    return '<section class="panel cal-panel" aria-label="Roster calendar">' +
        '<div class="cal-top">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-month-step="-1" aria-label="Previous month">&lsaquo;</button>' +
          '<h2 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(month)) + '</h2>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-month-step="1" aria-label="Next month">&rsaquo;</button>' +
        '</div>' +
        grid +
        '<p class="panel-sub" style="margin:10px 0 0;">Tap a day to see its duties. Tap any other day to add a service or a special event.</p>' +
      '</section>';
  }

  function eventManagerHtml(date) {
    var evs = (state.events || []).filter(function (e) { return e.date === date; });
    var list = evs.map(function (e) {
      var roles = (e.roles || []).map(function (x) { var r = getRoleById(x.roleId); return r ? x.count + ' ' + r.name.toLowerCase() : ''; }).filter(Boolean).join(', ');
      var confirming = ui.confirmEvent === e.id;
      return '<li class="event-row"><div><strong>' + escapeHtml(e.name) + '</strong>' + (e.time ? ' · ' + escapeHtml(e.time) : '') +
        '<br><small>' + escapeHtml(roles || 'No roles') + '</small></div>' +
        '<span class="event-actions"><button type="button" class="btn btn-sm btn-quiet" data-edit-event="' + escapeHtml(e.id) + '">Edit</button>' +
        '<button type="button" class="btn btn-sm ' + (confirming ? 'btn-warn-solid' : 'btn-quiet') + '" data-remove-event="' + escapeHtml(e.id) + '">' + (confirming ? 'Tap again to remove' : 'Remove') + '</button></span></li>';
    }).join('');
    var editing = ui.editEventId ? evs.find(function (e) { return e.id === ui.editEventId; }) : null;
    var draft = ui.eventDraft || (editing ? { name: editing.name, time: editing.time || '', counts: (editing.roles || []).reduce(function (o, x) { o[x.roleId] = x.count; return o; }, {}) } : null);
    var roleVal = function (id) { return draft ? (draft.counts[id] || 0) : 1; };
    var draftTime = draft ? toTimeInput(draft.time) : '';
    var fieldMsg = function (f) { return ui.eventError && ui.eventErrorField === f ? '<span class="field-msg" role="alert">' + escapeHtml(ui.eventError) + '</span>' : ''; };
    var form = ui.eventFormOpen
      ? '<form id="add-event-form" class="event-form" novalidate>' +
          (editing ? '<h3 class="feed-title">Edit ' + escapeHtml(editing.name) + '</h3>' : '') +
          (!editing && ui.eventKind === 'service' ? '<h3 class="feed-title">Add a service</h3>' : '') +
          (ui.eventError && !ui.eventErrorField ? '<div class="form-msg" role="alert">' + escapeHtml(ui.eventError) + '</div>' : '') +
          '<div class="form-row">' +
            '<div class="field"><label for="ev-name">Event name</label><input id="ev-name" class="input" maxlength="50" placeholder="Christmas carol night" required value="' + escapeHtml(draft ? draft.name : '') + '">' + fieldMsg('name') + '</div>' +
            '<div class="field time-field"><label for="ev-time">Time</label><input id="ev-time" class="input time-input" readonly inputmode="none" autocomplete="off" aria-haspopup="dialog" aria-expanded="false" placeholder="Tap to choose" data-value="' + escapeHtml(draftTime) + '" value="' + escapeHtml(draftTime ? fromTimeInput(draftTime) : '') + '">' + fieldMsg('time') +
              (draft && draft.time && !toTimeInput(draft.time) ? '<span class="form-note">Saved as "' + escapeHtml(draft.time) + '". Choose the time again, with am or pm.</span>' : '') + '</div>' +
          '</div>' +
          '<fieldset class="ev-roles"><legend>How many people for each role?</legend>' +
            ROLES.map(function (r) {
              return '<label class="ev-role"><span>' + escapeHtml(r.name) + '</span><input type="number" class="input" min="0" max="10" value="' + roleVal(r.id) + '" data-ev-role="' + r.id + '"></label>';
            }).join('') +
          '</fieldset>' +
          '<div class="coord-actions"><button type="submit" class="btn btn-primary">' + (editing ? (ui.confirmTrim ? 'Save anyway' : 'Save') : (ui.eventKind === 'service' ? 'Add service' : 'Add event')) + '</button>' +
          '<button type="button" class="btn btn-secondary" id="cancel-event-btn">Cancel</button></div>' +
        '</form>'
      : '<div class="coord-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" data-quick-service="' + date + '">Add a service on ' + escapeHtml(formatShortSun(date)) + '</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="open-event-btn">Add a special event</button></div>' +
        '<p class="panel-sub" style="margin:6px 0 0;">A service has the same 5 duties as Sunday: Liturgist, Praise team, Scripture reader, Usher and AV booth.</p>';
    return '<div class="event-manager">' + (list ? '<h3 class="feed-title">Added on this day</h3><ul class="event-list">' + list + '</ul>' : '') + form + '</div>';
  }

  function dayPanelHtml(date, cardHtml, hasRoster) {
    var services = getServicesForDate(date);
    var body;
    if (!services.length) body = '<p class="empty-note">No services on this day.</p>';
    else if (!hasRoster) body = '<p class="empty-note">Generate the roster to fill this day.</p>';
    else body = cardHtml;
    return '<section class="day-panel" aria-label="' + escapeHtml(formatLongDay(date)) + '">' +
      '<h2 class="day-title">' + escapeHtml(formatLongDay(date)) + '</h2>' + body + eventManagerHtml(date) + '</section>';
  }

  // Times: the form uses a time picker ("19:30"); events store and show "7:30 pm".
  function fromTimeInput(v) {
    var m = /^(\d{1,2}):(\d{2})/.exec(v || '');
    if (!m) return '';
    var h = parseInt(m[1], 10);
    return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'am' : 'pm');
  }
  // Reads a saved time back into the picker. Returns '' when it is unclear (e.g. "7:30" without am or pm).
  function toTimeInput(t) {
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
  function pad2(n) { return String(n).padStart(2, '0'); }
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
  function closeClock() {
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

  function closeEventForm() {
    ui.eventFormOpen = false; ui.eventError = ''; ui.eventErrorField = ''; ui.editEventId = null; ui.eventDraft = null; ui.confirmTrim = false; ui.eventKind = '';
    closeClock();
  }

  function addEventFromForm(form) {
    var name = form.querySelector('#ev-name').value.trim().slice(0, 50);
    var time = fromTimeInput(form.querySelector('#ev-time').getAttribute('data-value'));
    var roles = [];
    var counts = {};
    form.querySelectorAll('[data-ev-role]').forEach(function (inp) {
      var n = Math.max(0, Math.min(10, parseInt(inp.value, 10) || 0));
      counts[inp.getAttribute('data-ev-role')] = n;
      if (n > 0) roles.push({ roleId: inp.getAttribute('data-ev-role'), count: n });
    });
    ui.eventDraft = { name: name, time: time, counts: counts };
    ui.eventErrorField = '';
    var fail = function (field, msg) {
      ui.eventError = msg; ui.eventErrorField = field; ui.confirmTrim = false; render();
      var f = field && document.getElementById(field === 'name' ? 'ev-name' : 'ev-time'); if (f) f.focus();
    };
    if (!name) { fail('name', 'Enter a name for the event.'); return; }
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

  function removeEvent(id) {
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

  // ---------- public calendar (not signed in): dates and counts, never names ----------
  var pub = { data: null, month: null, loading: false, sel: null };

  function loadPublic(month) {
    pub.loading = true;
    return api('GET', '/api/public/calendar' + (month ? '?month=' + month : '')).then(function (r) {
      pub.loading = false;
      if (r.ok) { pub.data = r.body; pub.month = r.body.month; }
      if (auth.mode === 'roster') renderAuth();
    }).catch(function () { pub.loading = false; if (auth.mode === 'roster') renderAuth(); });
  }

  function publicCalendarHtml() {
    var d = pub.data;
    if (!d) return '<section class="panel"><p class="empty-note">' + (pub.loading ? 'Loading the calendar…' : 'The calendar is not set up yet.') + '</p></section>';
    if (!d.month) return '<section class="panel"><p class="empty-note">The church has not set up a roster yet.</p></section>';
    var byDate = {};
    d.days.forEach(function (x) { byDate[x.date] = x; });
    var dates = d.days.map(function (x) { return x.date; });
    if (!pub.sel || pub.sel.slice(0, 7) !== d.month) {
      var today = toIsoDate(new Date());
      pub.sel = dates.find(function (x) { return x >= today; }) || dates[0] || null;
    }
    var grid = calendarGridHtml(d.month, function (iso) {
      var day = byDate[iso];
      if (!day) return null;
      var total = 0, filled = 0;
      day.services.forEach(function (s) { total += s.total; filled += s.filled || 0; });
      var ev = day.services.filter(function (s) { return !/service$/.test(s.label); });
      var sub = ev.length ? ev[0].label.replace(/ \(.*\)$/, '') : '';
      if (!d.published) return { cls: '', sub: sub, aria: sub || 'Services' };
      return { cls: filled ? 'count' : '', pill: filled ? filled + '/' + total : '', sub: sub, aria: filled + ' of ' + total + ' roles filled' };
    }, pub.sel, true);
    var day = pub.sel && byDate[pub.sel];
    var detail = !day && pub.sel
      ? '<div class="day-panel"><h3 class="day-title">' + escapeHtml(formatLongDay(pub.sel)) + '</h3>' +
          '<p class="empty-note" style="margin:0;">No service or event on this day.</p></div>'
      : day
      ? '<div class="day-panel"><h3 class="day-title">' + escapeHtml(formatLongDay(day.date)) + '</h3><ul class="reply-list">' +
          '</ul>' + day.services.map(function (s) {
            return '<div class="pub-svc"><span class="pub-name">' + escapeHtml(worshipName(s.label)) + '</span>' + serviceStatus(s, d.published) + '</div>';
          }).join('') +
          '<p class="panel-sub" style="margin:8px 0 0;">Names are shown only to people who sign in.</p></div>'
      : '';
    return '<section class="panel cal-panel" aria-label="Church calendar">' +
        '<div class="cal-top">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-pub-month="' + moveMonth(d.month, -1) + '" aria-label="Previous month">&lsaquo;</button>' +
          '<h2 class="panel-title" style="margin:0;">' + escapeHtml(formatMonthTitle(d.month)) + '</h2>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-pub-month="' + moveMonth(d.month, 1) + '" aria-label="Next month">&rsaquo;</button>' +
        '</div>' +
        (d.published ? '' : '<p class="panel-sub" style="margin:0 0 8px;">The roster for this month is not out yet. Once it is published, you will see which duties are filled here.</p>') +
        grid + detail +
      '</section>';
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;
    if ((el = t.closest('[data-pub-month]'))) { pub.sel = null; loadPublic(el.getAttribute('data-pub-month')); return; }
    if (vol.active) return;
    if ((el = t.closest('[data-av-cal]'))) { ui.avDate = el.getAttribute('data-av-cal'); render(); return; }
    if ((el = t.closest('[data-av-month]'))) { ui.avMonth = el.getAttribute('data-av-month'); ui.avDate = null; render(); return; }
    if ((el = t.closest('[data-cal-date]'))) {
      if (document.body.classList.contains('auth-mode')) { pub.sel = el.getAttribute('data-cal-date'); renderAuth(); return; }
      ui.calDate = el.getAttribute('data-cal-date');
      ui.eventFormOpen = false; ui.eventError = ''; ui.confirmEvent = null;
      render();
      var panel = document.querySelector('.day-panel');
      if (panel && window.innerWidth < 720) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if ((el = t.closest('[data-quick-service]'))) {
      var qd = el.getAttribute('data-quick-service');
      var n0 = (state.events || []).filter(function (e) { return e.date === qd; }).length;
      closeEventForm();
      ui.calDate = qd; ui.eventFormOpen = true; ui.eventKind = 'service';
      ui.eventDraft = { name: n0 ? 'Service ' + (n0 + 1) : 'Service', time: '',
        counts: ROLES.reduce(function (o, r) { o[r.id] = r.slotsPerService; return o; }, {}) };
      render();
      var qt = document.getElementById('ev-time'); if (qt) qt.focus();
      return;
    }
    if (t.closest('#open-event-btn')) { closeEventForm(); ui.eventFormOpen = true; render(); var n = document.getElementById('ev-name'); if (n) n.focus(); return; }
    if (t.closest('#cancel-event-btn')) { closeEventForm(); render(); return; }
    if ((el = t.closest('[data-edit-event]'))) {
      closeEventForm();
      ui.editEventId = el.getAttribute('data-edit-event');
      ui.eventFormOpen = true; ui.confirmEvent = null;
      render();
      var en = document.getElementById('ev-name'); if (en) en.focus();
      return;
    }
    if ((el = t.closest('[data-remove-event]'))) {
      var id = el.getAttribute('data-remove-event');
      if (ui.confirmEvent === id) removeEvent(id); else { ui.confirmEvent = id; render(); }
      return;
    }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'add-event-form') return;
    e.preventDefault();
    addEventFromForm(e.target);
  });

  // =====================================================================
  // Sprint 3: Sign in / Sign up pop-up (top right)
  // =====================================================================
  var signin = { step: 'choose', busy: false, err: '' };

  function openSignin() {
    signin.step = 'choose'; signin.err = ''; signin.busy = false;
    closeMenu();
    document.getElementById('signin-modal').classList.remove('hidden');
    renderSignin();
    var first = document.querySelector('#signin-body button, #signin-body input');
    if (first) first.focus();
  }

  function closeSignin() {
    document.getElementById('signin-modal').classList.add('hidden');
    var b = document.getElementById('signin-btn');
    if (b && !b.hidden) b.focus();
  }

  function renderSignin() {
    var title = document.getElementById('signin-title');
    var sub = document.getElementById('signin-sub');
    var body = document.getElementById('signin-body');
    var back = '<button type="button" class="link-btn signin-back" data-signin-step="choose">&lsaquo; Back</button>';
    if (signin.step === 'coord') {
      title.textContent = 'Coordinator';
      sub.textContent = 'Plan the roster, members and absence dates.';
      body.innerHTML = '<div class="signin-actions">' +
        '<button type="button" class="btn btn-primary" data-signin-auth="login">Log in</button>' +
        '<button type="button" class="btn btn-secondary" data-signin-auth="signup">New coordinator? Create an account</button>' +
        back + '</div>';
    } else if (signin.step === 'vol') {
      title.textContent = 'Volunteer';
      sub.textContent = 'Tell us the days you are away. No password needed.';
      body.innerHTML = '<form id="vol-name-form" class="auth-form" novalidate>' +
        (signin.err ? '<div class="form-msg" role="alert">' + escapeHtml(signin.err) + '</div>' : '') +
        '<div class="field"><label for="vol-name">Your name</label>' +
        '<input id="vol-name" name="name" class="input" autocomplete="name" maxlength="80" placeholder="e.g. Mary Tan" required></div>' +
        '<p class="form-note">Type it the way your coordinator saved it.</p>' +
        '<button type="submit" class="btn btn-primary"' + (signin.busy ? ' disabled' : '') + '>' + (signin.busy ? 'Checking…' : 'Continue') + '</button>' +
        back + '</form>';
    } else {
      title.textContent = 'Sign in';
      sub.textContent = 'Who are you?';
      body.innerHTML = '<div class="signin-choices">' +
        '<button type="button" class="signin-choice" data-signin-step="coord"><b>Coordinator</b><span>Log in or create an account to plan the roster.</span></button>' +
        '<button type="button" class="signin-choice" data-signin-step="vol"><b>Volunteer</b><span>Enter the days you are not available.</span></button>' +
        '</div>';
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var el;
    if (t.closest('#signin-btn')) { openSignin(); return; }
    if (t.closest('#vol-signin-link')) {
      openSignin(); signin.step = 'vol'; renderSignin();
      var vf = document.querySelector('#signin-body input'); if (vf) vf.focus();
      return;
    }
    if (t.closest('#signin-close') || t.id === 'signin-modal') { closeSignin(); return; }
    if ((el = t.closest('[data-signin-step]'))) {
      signin.step = el.getAttribute('data-signin-step'); signin.err = '';
      renderSignin();
      var f = document.querySelector('#signin-body input, #signin-body button');
      if (f) f.focus();
      return;
    }
    if ((el = t.closest('[data-signin-auth]'))) {
      closeSignin();
      showAuth(el.getAttribute('data-signin-auth'));
      return;
    }
  });

  document.addEventListener('keydown', function (e) {
    // In sign-up and password forms, Enter moves to the next box. Only the last box sends the form.
    if (e.key === 'Enter' && e.target.matches && e.target.matches('#signup-form input, #change-form input, #password-form input:not(#pw-current), #profile-form input, #login-form input, #reset-form input, #add-event-form input, #add-member-form input, #add-away-form input')) {
      var boxes = Array.prototype.slice.call(e.target.form.querySelectorAll('input:not([type=hidden]):not([disabled]), select'));
      var i = boxes.indexOf(e.target);
      if (i !== -1 && i < boxes.length - 1) {
        e.preventDefault();
        boxes[i + 1].focus();
        return;
      }
    }
    if (e.key === 'Escape' && !document.getElementById('signin-modal').classList.contains('hidden')) closeSignin();
    if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-v-reason]')) {
      e.preventDefault(); vol.editReason = null;
      volSaveDay(e.target.getAttribute('data-v-reason'), true, e.target.value);
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'v-from' || e.target.id === 'v-to') {
      vol.range = vol.range || {};
      vol.range[e.target.id === 'v-from' ? 'from' : 'to'] = e.target.value;
    }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'v-range-form') return;
    e.preventDefault();
    if (vol.busy) return;
    var from = document.getElementById('v-from').value;
    var to = document.getElementById('v-to').value || from;
    vol.range = vol.range || {};
    vol.range.from = from; vol.range.to = to;
    if (!from) { vol.msg = ''; vol.err = 'Choose the first day you are away.'; render(); return; }
    vol.busy = true; vol.err = ''; vol.msg = '';
    render();
    api('POST', '/api/v/range', { from: from, to: to, reason: vol.range.reason || '' }).then(function (r) {
      vol.busy = false;
      if (r.status === 401) { leaveVolunteer('Please sign in again.'); return; }
      if (!r.ok) { vol.err = (r.body && r.body.message) || 'Not saved. Please try again.'; render(); return; }
      vol.savedAt = r.body.savedAt;
      vol.msg = 'Saved: ' + r.body.days + (r.body.days === 1 ? ' day' : ' days') + ' not available.' + (r.body.rostered ? ' You were on the roster in that time, so the coordinator will be told.' : '');
      vol.awayMonth = from.slice(0, 7);
      vol.range = null;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return loadMe();
    }).catch(function () { vol.busy = false; vol.err = 'Not saved. Check your internet connection and try again.'; render(); });
  });

  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'vol-name-form') return;
    e.preventDefault();
    if (signin.busy) return;
    var name = e.target.name.value.trim();
    if (!name) { signin.err = 'Please type your name.'; renderSignin(); return; }
    signin.busy = true; signin.err = '';
    renderSignin();
    api('POST', '/api/v/signin-name', { name: name }).then(function (r) {
      if (!r.ok) {
        signin.busy = false;
        signin.err = (r.body && r.body.message) || 'That did not work. Please try again.';
        renderSignin();
        var i = document.getElementById('vol-name'); if (i) { i.value = name; i.focus(); }
        return;
      }
      return api('GET', '/api/v/me').then(function (me) {
        signin.busy = false;
        if (!me.ok) { signin.err = (me.body && me.body.message) || 'Could not open your page.'; renderSignin(); return; }
        closeSignin();
        history.replaceState(null, '', window.location.pathname + '#my-dates');
        enterVolunteer(me.body);
      });
    }).catch(function () { signin.busy = false; signin.err = 'Could not reach the app. Check your internet connection.'; renderSignin(); });
  });

  // ---------- password boxes: show / hide, and live "passwords match" ----------
  var CONFIRM_OF = { password2: 'password', newPassword2: 'newPassword' };
  function enhancePasswords(root) {
    (root || document).querySelectorAll('input[type="password"]:not([data-pw-ready])').forEach(function (inp) {
      inp.setAttribute('data-pw-ready', '1');
      var wrap = document.createElement('span');
      wrap.className = 'pw-wrap';
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      var eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'pw-eye';
      eye.textContent = 'Show';
      eye.setAttribute('aria-label', 'Show password');
      wrap.appendChild(eye);
      if (CONFIRM_OF[inp.name]) {
        var note = document.createElement('span');
        note.className = 'pw-match';
        note.setAttribute('aria-live', 'polite');
        wrap.parentNode.insertBefore(note, wrap.nextSibling);
      }
    });
  }
  function checkMatch(form) {
    Object.keys(CONFIRM_OF).forEach(function (n) {
      var c = form.querySelector('input[name="' + n + '"]');
      var p = form.querySelector('input[name="' + CONFIRM_OF[n] + '"]');
      if (!c || !p) return;
      var note = c.closest('.pw-wrap').nextSibling;
      if (!note || !note.classList || !note.classList.contains('pw-match')) return;
      if (!c.value) { note.textContent = ''; note.className = 'pw-match'; return; }
      var same = c.value === p.value;
      note.textContent = same ? '✓ Passwords match' : 'Passwords don\'t match yet';
      note.className = 'pw-match ' + (same ? 'ok' : 'bad');
    });
  }
  document.addEventListener('click', function (e) {
    var eye = e.target.closest && e.target.closest('.pw-eye');
    if (!eye) return;
    var inp = eye.parentNode.querySelector('input');
    var show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    eye.textContent = show ? 'Hide' : 'Show';
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    inp.focus();
  });
  document.addEventListener('input', function (e) {
    if (e.target.form && e.target.closest('.pw-wrap')) checkMatch(e.target.form);
  });
  new MutationObserver(function () { enhancePasswords(); }).observe(document.body, { childList: true, subtree: true });

  // ---------- Change password: check the current password as soon as it is typed ----------
  function setCurrentNote(text, ok) {
    var n = document.getElementById('pw-current-note');
    if (!n) return;
    n.textContent = text ? (ok === true ? '✓ ' + text : text) : '';
    n.className = 'pw-match' + (text && ok !== null ? (ok ? ' ok' : ' bad') : '');
    var box = document.getElementById('pw-current');
    if (box) box.setAttribute('aria-invalid', text && !ok ? 'true' : 'false');
  }
  var lastChecked = null;
  function forgetCheckedPassword() { lastChecked = null; }
  // New password boxes stay locked until the current password is checked and correct
  function setNewPwLocked(locked) {
    ['pw-new', 'pw-new2'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.disabled = locked;
      if (locked) el.value = '';
      var wrap = el.closest('.pw-wrap');
      if (wrap) wrap.classList.toggle('is-locked', locked);
    });
    var btn = document.querySelector('#password-form button[type="submit"]');
    if (btn) btn.disabled = locked;
    var hint = document.getElementById('pw-current-hint');
    if (hint) hint.hidden = !locked || !!(document.getElementById('pw-current-note') || {}).textContent;
  }
  function checkCurrent(goNext) {
    var box = document.getElementById('pw-current');
    if (!box) return;
    var v = box.value;
    if (!v) { setCurrentNote('Type your current password.', false); setNewPwLocked(true); return; }
    if (v === lastChecked) { if (goNext && !document.getElementById('pw-new').disabled) document.getElementById('pw-new').focus(); return; }
    lastChecked = v;
    setCurrentNote('Checking…', null);
    api('POST', '/api/profile/check-password', { currentPassword: v }).then(function (r) {
      var b2 = document.getElementById('pw-current');
      if (!b2 || b2.value !== v) return; // changed since
      if (r.ok && r.body.ok) {
        setCurrentNote('Correct', true);
        setNewPwLocked(false);
        if (goNext) document.getElementById('pw-new').focus();
      } else {
        setCurrentNote((r.body && r.body.message) || 'Could not check right now.', false);
        setNewPwLocked(true);
        lastChecked = null;
        b2.focus(); b2.select();
      }
    }).catch(function () { lastChecked = null; setCurrentNote('Could not check right now. Check your internet connection.', false); setNewPwLocked(true); });
  }
  document.addEventListener('focusout', function (e) {
    if (e.target && e.target.id === 'pw-current' && e.target.value && e.target.value !== lastChecked) checkCurrent(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'pw-current') { e.preventDefault(); checkCurrent(true); }
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'pw-current') { lastChecked = null; setCurrentNote('', true); setNewPwLocked(true); }
  });

  // ---------- My profile: edit mode ----------
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('#profile-edit-btn')) { ui.profileEdit = true; auth.profileMsg = null; render(); var n = document.getElementById('pf-name'); if (n) n.focus(); return; }
    if (e.target.closest && e.target.closest('#profile-cancel-btn')) { ui.profileEdit = false; auth.profileMsg = null; render(); return; }
  });
  window.addEventListener('hashchange', function () { if (window.location.hash !== '#profile') { ui.profileEdit = false; ui.profileCode = null; auth.codeMsg = null; } });


  // ---------- Language: English / 中文 (all screen text; typed-in names and details stay as typed) ----------
  var LANG_KEY = 'wmc-lang';
  var ZH = {
    'Roster': '排班表', 'Members': '成员', 'Availability': '可服事时间', 'My profile': '我的资料', 'Language': '语言',
    'Dark mode': '深色模式', 'Light mode': '浅色模式', 'Log out': '登出', 'Coordinators': '协调员', 'Menu': '菜单',
    'Sign in / Sign up': '登录 / 注册', 'Sign in': '登录', 'Log in': '登录', 'Create account': '创建账户', 'Create an account': '创建账户',
    'Coordinator': '协调员', 'Volunteer': '义工', 'Email': '电邮', 'Password': '密码', 'Confirm password': '确认密码',
    'Full name': '全名', 'Phone (WhatsApp)': '电话（WhatsApp）', 'Your role in church': '您在教会的角色', 'Email (used to log in)': '电邮（用于登录）',
    'Services you usually help plan': '您通常协助安排的崇拜', 'Edit profile': '编辑资料', 'Save': '保存', 'Cancel': '取消', 'Time': '时间', 'Tap to choose': '点击选择', 'Choose a time.': '请选择时间。', 'Tap the hour': '点选小时', 'Tap the minutes': '点选分钟', 'Tap AM or PM': '点选上午或下午', 'Tap Done': '点击完成', 'Done': '完成', 'Add service': '添加崇拜', 'Add a service': '添加崇拜', 'Close': '关闭',
    'Change password': '更改密码', 'Current password': '当前密码', 'New password': '新密码', 'Confirm new password': '确认新密码',
    'Show': '显示', 'Hide': '隐藏', 'Back to roster': '返回排班表', '‹ Back to roster': '‹ 返回排班表',
    'Generate roster': '生成排班', 'Generate again': '重新生成', 'Publish roster': '发布排班', 'Hide from volunteers': '对义工隐藏',
    'Download PDF': '下载 PDF', 'Month': '月份', 'Max duties per person each month': '每人每月最多服事次数',
    'Liturgist': '主礼', 'Praise team': '敬拜团', 'Scripture reader': '读经', 'Usher': '招待', 'AV booth': '影音控制',
    '7:30 am service': '早上 7:30 崇拜', '5:00 pm service': '傍晚 5:00 崇拜', 'Not assigned': '未安排',
    'Assign': '安排', 'Edit': '编辑', 'Delete': '删除', 'Add Member': '添加成员', 'Church group': '教会小组', 'Serving roles': '服事岗位',
    'Usually available for': '通常可服事', 'Morning, 7:30 am': '早上 7:30', 'Evening, 5:00 pm': '傍晚 5:00',
    'Serving interests (optional)': '服事兴趣（可选）', 'Choose a group': '选择小组', 'Choose a church group.': '请选择小组。', 'Choose at least one serving role.': '请至少选择一个服事岗位。', 'Choose at least one service.': '请至少选择一堂崇拜。', 'Enter a name.': '请输入姓名。', 'Tap the services this person usually comes to.': '点选此人通常参加的崇拜。', 'Find a member': '查找成员', 'Not set': '未设定',
    'Sunday School': '主日学', 'Youth': '青少年', 'Young adults': '青年', 'Young parents': '年轻父母', 'Adults': '成人', 'Senior adults': '乐龄',
    'Send sign-in link': '发送登录链接', 'Send link again': '再次发送链接', 'Send on WhatsApp': '用 WhatsApp 发送', 'Copy message': '复制信息',
    'Show message': '显示信息', 'Link opened ✓': '链接已打开 ✓', 'Link sent, not opened yet': '链接已发送，尚未打开',
    'Not replied yet': '尚未回复', 'Replied': '已回复', 'Copy reminder message': '复制提醒信息', 'Everyone is available.': '大家都可以服事。',
    'Add a special event': '添加特别活动', 'Who is serving how often': '服事次数', 'Needs your attention': '需要处理',
    'My availability': '我的服事时间', 'I can serve': '我可以服事', 'Away': '不在', 'Serving': '服事', 'Service': '崇拜', 'Today': '今天',
    'Not available': '不能服事', 'You serve': '您服事', 'Service or event': '崇拜或活动', 'Outstation': '出外', 'Work': '工作', 'Family': '家庭', 'Not well': '身体不适',
    'Away for several days?': '要离开几天？', 'From': '从', 'To': '到', 'Mark these days not available': '标记这些日子不能服事',
    'Sun': '日', 'Mon': '一', 'Tue': '二', 'Wed': '三', 'Thu': '四', 'Fri': '五', 'Sat': '六',
    'Add for someone who told you directly': '为直接告诉您的人添加', 'Add absence dates': '添加不在日期', 'Member': '成员', 'Reason (optional)': '原因（可选）',
    'Special arrangements': '特别安排', 'Serve together': '一起服事', 'Download roster': '下载排班表', 'Account:': '账户：',
    'Someone not available': '有人不能服事', 'Not available but on the roster': '不能服事但已排班', 'Service day': '崇拜日',
    'Ready? Share it with volunteers': '准备好了？与义工分享', 'Shared with volunteers': '已与义工分享',
    'Who are you?': '您是谁？', 'Your name': '您的名字', 'Continue': '继续', 'Back': '返回',
    'Choose your role': '选择您的身份', 'Admin': '管理员', 'Worship Roster': '崇拜排班表', 'Upcoming services': '即将举行的崇拜',
    'Log in to plan the roster': '登录以安排排班', 'Serving opportunities and availability': '服事机会与可服事时间',
    'See upcoming worship schedules': '查看即将举行的崇拜安排', 'Back to start': '返回首页', 'Notice': '通告',
    'Only Admin needs to log in. Volunteer and Worship Roster do not.': '只有管理员需要登录。义工和崇拜排班表不需要。',
    '7:30 am · Morning worship': '早上 7:30 · 早堂崇拜', '5:00 pm · Evening worship': '傍晚 5:00 · 晚堂崇拜'
  };
  var curLang = (function () { try { return localStorage.getItem(LANG_KEY) || 'en'; } catch (e) { return 'en'; } })();
  // Every other screen text. Names, event names and other typed-in details stay as typed.
  var ZH2 = {
    'Church Scheduling System': '教会排班系统', 'English': 'English', 'Worship Roster': '崇拜排班表',
    'My serving': '我的服事', 'Open slots': '空缺岗位', 'Full roster': '完整排班表', 'My serving dates': '我的服事日期',
    'Open slots you can take': '您可以接的空缺', 'Other open slots': '其他空缺', 'Other days': '其他日子',
    'Loading church data…': '正在载入教会资料…', 'Loading…': '载入中…', 'Loading coordinators…': '正在载入协调员…',
    'Loading the calendar…': '正在载入日历…', 'Loading upcoming services…': '正在载入即将举行的崇拜…',
    'Church data is saved online and shared with all coordinators.': '教会资料保存在网上，所有协调员共用。',
    'All changes saved': '所有更改已保存', 'Not saved': '未保存', 'Saving…': '正在保存…', 'Checking…': '正在检查…',
    'Your last change was not saved. Check your internet connection.': '您上一个更改没有保存。请检查网络连接。',
    'Try again': '再试一次', 'Edit slot': '编辑岗位', 'Close slot editor': '关闭岗位编辑',
    'Main pages': '主页面', 'Switch colour mode': '切换颜色模式', 'Show password': '显示密码', 'Hide password': '隐藏密码',
    'Public view. Anyone can see this page. Names are shown only to people who sign in.': '公开页面。任何人都可以查看此页。只有登录的人才能看到名字。',
    'Names are shown only to people who sign in.': '只有登录的人才能看到名字。',
    'The roster for this month is not out yet. Once it is published, you will see which duties are filled here.': '本月排班表尚未公布。公布后，您可在这里看到哪些岗位已有人服事。',
    'Church calendar': '教会日历', 'Previous month': '上个月', 'Next month': '下个月', 'Roster calendar': '排班日历', 'Availability calendar': '可服事时间日历',
    'No service or event on this day.': '这天没有崇拜或活动。', 'No services on this day.': '这天没有崇拜。',
    'No upcoming services yet.': '暂时没有即将举行的崇拜。', 'The calendar is not set up yet.': '日历尚未设置。',
    'Being planned': '安排中', 'Published': '已发布', 'Services': '崇拜', 'Sunday worship': '主日崇拜', 'Special event': '特别活动',
    'Weekday services': '平日崇拜', 'Christmas season': '圣诞期', 'Everyone available': '大家都可以服事',
    '1st Sunday of Advent': '将临期第一主日', '2nd Sunday of Advent': '将临期第二主日', '3rd Sunday of Advent': '将临期第三主日', '4th Sunday of Advent': '将临期第四主日',
    // login, sign-up, password
    'For church coordinators who plan the roster.': '供安排排班的教会协调员使用。',
    // Recovery codes
    'Recovery code': '恢复码', 'Save your recovery code': '请保存您的恢复码', 'I have saved it': '我已保存',
    'Type your email, the recovery code you saved when you made your account, and a new password.': '请输入您的电邮、创建账户时保存的恢复码，以及新密码。',
    'If you forget your password, you can choose a new one with this code. Save it now, for example take a screenshot. It is shown only once.': '如果忘记密码，您可以用这个恢复码设定新密码。请现在保存，例如截图。它只会显示一次。',
    'Keep it private. You can make a new code any time in My profile.': '请不要给别人看。您可以随时在“我的资料”中制作新的恢复码。',
    'If you forget your password, you can choose a new one with your recovery code. Making a new code stops the old one from working.': '如果忘记密码，您可以用恢复码设定新密码。制作新的恢复码后，旧的就不能再用。',
    'Your new recovery code. Save it now, for example take a screenshot. It is shown only once.': '这是您的新恢复码。请现在保存，例如截图。它只会显示一次。',
    'Make a new recovery code': '制作新的恢复码', 'Could not make a new code.': '无法制作新的恢复码。',
    'Please type your recovery code.': '请输入您的恢复码。', 'e.g. K7QM-2XPA': '例如 K7QM-2XPA',
    'Your account is made.': '您的账户已创建。',
    'Your new password is saved and you are logged in. Your old recovery code no longer works, so save this new one.': '新密码已保存，您已登录。旧的恢复码不能再用，请保存这个新的恢复码。',
    'Your account has no recovery code yet, so we made one for you.': '您的账户还没有恢复码，所以我们为您制作了一个。',
    'That email and recovery code do not match. Check the code and try again.': '电邮和恢复码不相符。请检查恢复码后再试。',
    'Too many wrong tries. Wait 15 minutes, then try again.': '错误次数太多。请等 15 分钟再试。',
    'Password is too long.': '密码太长。',
    'Forgot password?': '忘记密码？', 'Forgot password': '忘记密码', 'New coordinator?': '新协调员？', 'New coordinator? Create an account': '新协调员？创建账户',
    'Already have an account?': '已经有账户？', 'Back to log in': '返回登录', 'Log in with this email': '用这个电邮登录',
    'Create a coordinator account': '创建协调员账户', 'At least 8 characters.': '至少 8 个字符。',
    'At least 8 characters, different from your current one.': '至少 8 个字符，并且与目前的密码不同。',
    'We keep your name, email and phone only to run the church roster.': '您的名字、电邮和电话只用于教会排班。',
    'e.g. Church helper, Worship coordinator': '例如：教会帮手、崇拜协调', 'e.g. Church helper': '例如：教会帮手',
    'Please type your email and password.': '请输入电邮和密码。', 'Please type your full name.': '请输入全名。', 'Please type your name.': '请输入您的名字。',
    'Please type your email.': '请输入电邮。', 'Please type your phone number.': '请输入电话号码。', 'Please type your role in church.': '请输入您在教会的角色。',
    'Please type a valid email address.': '请输入有效的电邮地址。', 'Please type the temporary password.': '请输入临时密码。', 'Please type your current password.': '请输入目前的密码。',
    'Password must be at least 8 characters.': '密码至少要 8 个字符。', 'New password must be at least 8 characters.': '新密码至少要 8 个字符。', 'Password is too long.': '密码太长。',
    'The two passwords are different. Please type them again.': '两个密码不一样。请重新输入。', 'The two passwords do not match.': '两个密码不一样。',
    'The two new passwords are different.': '两个新密码不一样。', "Passwords don't match yet": '两个密码还不一样', 'Correct': '正确',
    'Logging in…': '正在登录…', 'Creating account…': '正在创建账户…', 'Checking your account…': '正在检查您的账户…', 'Sending…': '正在发送…', 'Deleting…': '正在删除…',
    'Could not log in. Please try again.': '无法登录。请再试一次。', 'Could not create the account. Please try again.': '无法创建账户。请再试一次。',
    'Email or password is wrong.': '电邮或密码不正确。', 'An account with this email already exists. Log in instead.': '这个电邮已有账户。请改为登录。',
    'Name, phone and church role are needed.': '需要填写名字、电话和教会角色。',
    'Type the email you log in with. We will send you a link to choose a new password.': '输入您用来登录的电邮。我们会寄一个链接让您设定新密码。',
    'Send reset link': '发送重设链接', 'Email me a reset link': '电邮重设链接给我', 'Reset password': '重设密码', 'Choose a new password': '设定新密码',
    'Save new password': '保存新密码', 'Temporary password': '临时密码', 'Check your email.': '请查看您的电邮。',
    'If that email has an account, we have sent a reset link. Check your inbox and spam folder.': '如果这个电邮有账户，我们已寄出重设链接。请查看收件箱和垃圾邮件。',
    'Email reset is not set up yet. Ask an admin to reset your password in Coordinators.': '电邮重设尚未设置。请请管理员在“协调员”页面重设您的密码。',
    'We could not send the email right now. Please try again later, or ask an admin to reset your password.': '现在无法寄出电邮。请稍后再试，或请管理员重设您的密码。',
    'This reset link does not work. Ask for a new one.': '这个重设链接无效。请重新申请。', 'This reset link has expired or was already used. Ask for a new one.': '这个重设链接已过期或已使用。请重新申请。',
    'Ask for a new link': '重新申请链接', 'This link does not work.': '这个链接无效。',
    'An admin reset your password. Type the temporary password they sent you, then choose your own.': '管理员已重设您的密码。请输入管理员给您的临时密码，然后设定您自己的密码。',
    'Type your current password first. Then you can choose a new one.': '请先输入目前的密码，然后才能设定新密码。',
    'Type your current password.': '请输入目前的密码。', 'Type your password first.': '请先输入密码。', 'Forgot your current password?': '忘记目前的密码？',
    'Current password is wrong.': '目前的密码不正确。', 'Choose a password different from the old one.': '请设定一个与旧密码不同的密码。',
    'Could not check right now.': '现在无法检查。', 'Could not check right now. Check your internet connection.': '现在无法检查。请检查网络连接。',
    'Could not change your password.': '无法更改密码。', 'Could not save the new password.': '无法保存新密码。',
    'Password changed. Other devices were signed out.': '密码已更改。其他设备已登出。', 'Use My profile to change your own password.': '请在“我的资料”更改您自己的密码。',
    'Your password': '您的密码', 'Password is wrong. Nothing was deleted.': '密码不正确。没有删除任何资料。',
    'Before you can see the roster, an admin needs to approve you. Ask them to open': '您要先获得管理员批准才能查看排班表。请他们打开',
    'I have been approved': '我已获批准', 'Not approved yet. Please ask an admin.': '尚未获批准。请联络管理员。',
    'Your account is turned off. Ask an admin to turn it back on.': '您的账户已停用。请管理员重新启用。', 'This account is turned off. Ask an admin.': '这个账户已停用。请联络管理员。',
    'That account no longer exists.': '这个账户已不存在。', 'You have been logged out. Please log in again.': '您已登出。请重新登录。',
    'You are logged out.': '您已登出。', 'Please sign in again.': '请重新登录。', 'Log in or create an account to plan the roster.': '登录或创建账户以安排排班。',
    'Cannot reach the app': '无法连接', 'Check your internet connection, then try again.': '请检查网络连接，然后再试。',
    'Could not reach the app. Check your internet connection.': '无法连接。请检查网络连接。', 'That did not work. Please try again.': '没有成功。请再试一次。',
    'Too many tries. Wait 15 minutes, then try again.': '尝试次数太多。请等 15 分钟再试。', 'Too many tries. Please wait 15 minutes, or ask your coordinator.': '尝试次数太多。请等 15 分钟，或联络协调员。',
    'Too many requests. Please wait an hour and try again.': '请求太多。请等一小时再试。', 'Too many changes in a short time. Please wait a while and try again.': '短时间内更改太多。请稍等再试。',
    'Something went wrong on the server. Please try again.': '服务器出了问题。请再试一次。',
    // volunteer
    'Tell us the days you are away. No password needed.': '告诉我们您不在的日子。不需要密码。',
    'Type it the way your coordinator saved it.': '请按协调员保存的写法输入。', 'e.g. Mary Tan': '例如：Mary Tan', '‹ Back': '‹ 返回',
    'No member matches that name.': '没有成员叫这个名字。', 'Not you?': '不是您？',
    'We could not find that name. Type it the way the coordinator saved it, or ask your coordinator.': '找不到这个名字。请按协调员保存的写法输入，或联络协调员。',
    'More than one person has that name. Please type your full name.': '有多于一人叫这个名字。请输入全名。',
    'You are no longer on the member list. Ask your coordinator.': '您已不在成员名单上。请联络协调员。',
    'This link does not work. Ask your coordinator for a new one.': '这个链接无效。请向协调员索取新的链接。',
    'This link no longer works. Ask your coordinator for a new one.': '这个链接已失效。请向协调员索取新的链接。',
    'Could not open your page.': '无法打开您的页面。', 'Could not open your roster.': '无法打开您的排班表。', 'Could not load your roster. Try again.': '无法载入您的排班表。请再试一次。',
    'Tap a date you are': '点选您', 'not available': '不能服事', '. Tap it again to undo. It saves straight away.': '的日期。再点一次可取消，会立即保存。',
    'Recorded by the coordinator': '由协调员记录', 'Recorded by a coordinator': '由协调员记录', 'Passed': '已过',
    'For example a holiday. Choose the first and last day.': '例如假期。请选择第一天和最后一天。',
    'Or type a reason (optional)': '或输入原因（可选）', 'Quick reason': '快速选择原因', "I'm available every day this month": '我这个月每天都可以服事',
    'None. You are available every day this month.': '没有。您这个月每天都可以服事。', 'Enter the days you are not available.': '请输入您不能服事的日子。',
    'Choose the first day you are away.': '请选择您不在的第一天。', 'Choose a start and an end date.': '请选择开始和结束日期。', 'Choose up to 3 months at a time.': '每次最多选择 3 个月。',
    'You can update this month and the next 2 months only.': '您只能更新这个月和之后 2 个月。', 'That day has already passed.': '那一天已经过了。',
    'The month has changed. Reload the page.': '月份已改变。请重新载入页面。',
    'Not saved. Check your internet connection and try again.': '未保存。请检查网络连接后再试。', 'Not saved. Please try again.': '未保存。请再试一次。',
    'Saved. You are on the roster that day, so the coordinator will be told.': '已保存。您那天已在排班表上，我们会通知协调员。',
    'Your coordinator recorded this date. Ask them if it needs to change.': '这个日期由协调员记录。如需更改，请联络协调员。',
    'Okay, we told the coordinator. The slot is open for others to take.': '好的，我们已通知协调员。这个岗位开放给其他人接。',
    "I'll be there": '我会到', "I can't make it": '我不能来', "I'll take it": '我来接', 'Find someone else': '找其他人',
    'Confirmed': '已确认', 'All confirmed. Thank you for serving!': '全部已确认。谢谢您的服事！', 'Thank you for serving!': '谢谢您的服事！',
    'No open slots that fit you right now.': '目前没有适合您的空缺。', 'Nothing that fits you right now.': '目前没有适合您的。',
    'You are not on the roster this month. Want to help? See the open slots.': '您这个月不在排班表上。想帮忙吗？请看空缺岗位。',
    'See open slots': '查看空缺', 'Change my away dates': '更改我不在的日子', 'Tell us your away dates': '告诉我们您不在的日子',
    'You can still change them until the roster is out.': '排班表公布前您仍可更改。',
    'The coordinator is planning it now. Which days are you away? It takes 10 seconds.': '协调员正在安排。您哪些日子不在？只需 10 秒。',
    'The roster is not out yet.': '排班表尚未公布。', 'The church has not set up a roster yet.': '教会尚未设置排班表。',
    'Serving days are shown once the roster is published.': '排班表发布后会显示服事日子。',
    'Your name is highlighted. This page always shows the latest version.': '您的名字已标示。此页面一直显示最新版本。',
    'These need someone with a different role. Know someone? Tell them.': '这些需要不同岗位的人。认识合适的人吗？请告诉他们。',
    'Someone else may have taken it, or it no longer fits you. Reload the page.': '可能已有人接了，或已不适合您。请重新载入页面。',
    'That slot is no longer yours. Reload the page.': '这个岗位已不是您的。请重新载入页面。',
    'Open the personal link from your coordinator to confirm or swap dates.': '请打开协调员给您的个人链接来确认或调换日期。',
    'No password needed. Please keep it to yourself.': '不需要密码。请不要转发给别人。',
    'Someone': '有人', 'Someone else': '其他人', 'TBC': '待定', 'Needs someone': '需要人手', 'Still needed:': '仍需要：', 'Date': '日期', 'Duty': '岗位',
    'Who is serving': '谁在服事', 'On the roster:': '在排班表上：', 'You serve:': '您服事：',
    // admin roster
    'Generate': '生成排班', 'Roster settings': '排班设置', 'Share with volunteers': '与义工分享',
    'Generate the roster to fill every Sunday service fairly. Absence dates and monthly limits are respected.': '生成排班会公平地安排每个主日崇拜，并遵守不在日期和每月上限。',
    'Generate the roster to fill this day.': '请生成排班来安排这一天。',
    'Tap a day to see its duties. Tap any other day to add a service or a special event.': '点选一天查看岗位。点选其他日子可添加崇拜或特别活动。',
    'A one-page PDF of the whole month. Print it for the notice board or send it to volunteers on WhatsApp.': '整个月的一页 PDF。可打印贴在布告板，或用 WhatsApp 发给义工。',
    'A service has the same 5 duties as Sunday: Liturgist, Praise team, Scripture reader, Usher and AV booth.': '崇拜有和主日一样的 5 个岗位：主礼、敬拜团、读经、招待和影音控制。',
    'Added on this day': '这天添加的', 'Add event': '添加活动', 'Event name': '活动名称', 'Christmas carol night': '圣诞报佳音之夜',
    'How many people for each role?': '每个岗位需要几人？', 'Save anyway': '仍然保存', 'Remove': '移除', 'Choose a time': '选择时间',
    'AM': '上午', 'PM': '下午', 'Enter a name for the event.': '请输入活动名称。', 'Choose at least one duty (for example 1 usher).': '请至少选择一个岗位（例如 1 位招待）。',
    'This slot needs someone. Choose a volunteer below.': '这个岗位需要人。请在下面选择义工。', 'Currently assigned': '目前安排', 'Clear this slot': '清空这个岗位',
    'Mark absent this Sunday': '标记这个主日不在', 'Marked absent on roster': '已在排班表标记不在', 'Best choice': '最佳人选',
    'Best matches are at the top. Amber names are absent, paused or already serving this Sunday.': '最合适的排在最上面。橙色名字表示不在、暂停或这个主日已在服事。',
    'Absent': '不在', 'Absent on this date': '这天不在', 'Already serving this Sunday': '这个主日已在服事', 'Paused from serving': '暂停服事',
    'Swap with': '对调', 'Every slot is filled.': '每个岗位都已安排。', 'Roster clash': '排班冲突', 'Look for "! Check": the person may be away or already serving that Sunday.': '留意“! 检查”：此人可能不在或那个主日已在服事。',
    '! Check': '! 检查', 'Deleted member': '已删除的成员', 'Member was deleted': '成员已被删除', 'Removed member': '已移除的成员',
    'Published just now. Volunteers see changes straight away.': '刚刚发布。义工会立即看到更改。',
    'Updated by someone else': '由其他人更新', 'Updated by them': '由他们更新', 'Recent activity': '最近动态', 'Latest updates': '最新更新',
    'The PDF maker is still loading. Check your internet connection and try again.': 'PDF 工具仍在载入。请检查网络连接后再试。',
    'This view cannot save files. Open the page in a web browser to download the PDF.': '这个画面无法保存文件。请在浏览器打开此页面下载 PDF。',
    'Download cancelled.': '已取消下载。', 'Copied as text. Paste it into WhatsApp.': '已复制为文字。请贴到 WhatsApp。', 'Copied. Paste it in WhatsApp.': '已复制。请贴到 WhatsApp。',
    'Select the text above and copy it.': '请选取上面的文字并复制。', 'Press Ctrl+C or long-press to copy': '按 Ctrl+C 或长按来复制',
    'Swap some of their roles to someone else.': '把他们的部分岗位换给其他人。', 'Please confirm': '请确认', 'Not available.': '不能服事。',
    // members
    'Church volunteers': '教会义工', 'Tap Edit to change a member\'s details.': '点“编辑”更改成员资料。', 'e.g. Joseph Wong': '例如：Joseph Wong',
    'e.g. Wants to learn AV, likes welcoming newcomers': '例如：想学影音，喜欢接待新朋友', 'Type a name': '输入名字',
    'Morning only': '只限早堂', 'Evening only': '只限晚堂', 'Active': '服事中', 'Paused': '暂停', 'Paused, not scheduled': '暂停，不安排',
    'Serving status': '服事状态', 'Serving interests': '服事兴趣', 'Changes save automatically.': '更改会自动保存。',
    'Pause a member who has asked for a rest. They are not scheduled until you set them back to Active.': '成员要求休息时可暂停。在改回“服事中”之前不会被安排。',
    'Delete this member': '删除这位成员', 'Removes them from the list and every roster.': '从名单和所有排班表中移除。', 'They will be removed from every roster.': '会从所有排班表中移除。',
    'No members yet.': '还没有成员。', 'No members yet. Use Add Member above to get started.': '还没有成员。请用上面的“添加成员”开始。',
    'No roles ticked yet': '尚未选择岗位', 'No roles': '没有岗位',
    'Keep at least one serving role. Choose another role first.': '请保留至少一个服事岗位。请先选择另一个岗位。',
    'Keep at least one service. Choose the other one first.': '请保留至少一堂崇拜。请先选择另一堂。',
    'Link two members who should serve on the same Sunday, such as married couples.': '连结应在同一个主日服事的两位成员，例如夫妇。',
    'No special arrangements. Add one only if two members must serve together or apart.': '没有特别安排。只有两位成员必须一起或分开服事时才添加。',
    'And member': '和成员', 'Choose a member': '选择成员', 'Keep apart': '分开服事', 'Add at least two members first.': '请先添加至少两位成员。',
    'Choose two members.': '请选择两位成员。', 'Choose two different members.': '请选择两位不同的成员。',
    'These two members already have an arrangement. Remove it first to change it.': '这两位成员已有安排。要更改请先移除。',
    'That member was not found. Save your changes and try again.': '找不到这位成员。请保存更改后再试。',
    // availability (admin)
    'Volunteer replies': '义工回复', 'Replies': '回复', 'Reminder message': '提醒信息', 'Everyone has replied.': '大家都已回复。', 'No replies yet.': '还没有回复。',
    'Send one reminder in the WhatsApp group instead of messaging each person.': '在 WhatsApp 群组发一次提醒就好，不用逐个发信息。',
    'Dates people are not available count straight away, so': '大家标记的不能服事日期会立即生效，所以',
    'never puts them on those days.': '不会把他们排在那些日子。', 'available every day': '每天都可以',
    'Members are not scheduled on their absence dates.': '成员在不在日期不会被安排。', 'Record absence dates': '记录不在日期',
    'No absence dates yet. When a member tells you they can\'t serve, add the dates above.': '还没有不在日期。成员告诉您不能服事时，请在上面添加。',
    'e.g. Work trip': '例如：公干', 'Please pick a member and both dates.': '请选择成员和两个日期。', 'Methodist Church Sibu · Worship Roster': 'Methodist Church Sibu · 崇拜排班表',
    'No members yet. Add members on the': '还没有成员。请先在', 'page, then send each one their link.': '页面添加成员，然后发链接给每一位。',
    'page first, then record their absence dates here.': '页面添加成员，然后在这里记录他们的不在日期。',
    // profile, coordinators
    'Profile saved.': '资料已保存。', 'Could not save your profile.': '无法保存资料。',
    'People who can log in and change the roster.': '可以登录并更改排班表的人。', 'Only admins can see this page.': '只有管理员可以查看此页。',
    'Only approve people you know are helping plan the roster.': '只批准您知道在帮忙安排排班的人。', 'Approve': '批准', 'Reject': '拒绝',
    'No one is waiting. New sign-ups will show here.': '没有人在等候。新注册会显示在这里。', 'Turn off account': '停用账户', 'Turn on account': '启用账户', 'Turned off': '已停用',
    'Could not load the coordinator list. Check your internet connection.': '无法载入协调员名单。请检查网络连接。',
    'You are the only admin. Make someone else admin first.': '您是唯一的管理员。请先让其他人成为管理员。',
    'Send it to them on WhatsApp. They will choose their own password when they log in. This is shown only once.': '请用 WhatsApp 发给他们。他们登录时会设定自己的密码。这只会显示一次。',
    'Start fresh': '重新开始', 'Delete church data': '删除教会资料', 'Delete all church data': '删除所有教会资料', 'Delete everything': '删除全部',
    'Deletes all members, rosters and away dates. Coordinator accounts stay. This cannot be undone.': '删除所有成员、排班表和不在日期。协调员账户会保留。此操作无法复原。',
    'Deletes every coordinator account (yours too), all members, rosters and away dates. The app goes back to empty. This cannot be undone.': '删除所有协调员账户（包括您的）、所有成员、排班表和不在日期。系统会回到空白。此操作无法复原。',
    'Could not delete. Try again.': '无法删除。请再试一次。', 'Tap again to confirm': '再点一次确认', 'Tap again to reject': '再点一次拒绝', 'Tap again to remove': '再点一次移除',
    'Tap again to reset': '再点一次重设', 'Tap again to turn off': '再点一次停用', 'Tap again: this deletes it for everyone': '再点一次：这会为所有人删除',
    'Could not load the church data. Check your internet connection and': '无法载入教会资料。请检查网络连接并',
    'Could not load the roster. Check your internet connection, then reload the page.': '无法载入排班表。请检查网络连接，然后重新载入页面。',
    'Could not save. Please try again.': '无法保存。请再试一次。', 'Could not send. Please try again.': '无法发送。请再试一次。', 'Could not make the link. Try again.': '无法生成链接。请再试一次。',
    'Add any special events on the calendar first, then tap': '请先在日历上添加特别活动，然后点上面的', 'above.': '。',
    'Not available. Find someone else': '不能服事。请找其他人', 'On roster': '已在排班表', 'Plan the roster, members and absence dates.': '安排排班表、成员和不在日期。',
    'See all updates on': '所有更新请看', 'Thanks,': '谢谢，', 'Hi': '您好，', 'reload the page': '重新载入页面',
    'The link sent earlier no longer works. Ask them to use this one.': '之前发的链接已失效。请他们用这个。',
    '. It lets them sign in without a password, so send it only to them.': '。他们不用密码就能登录，所以只发给本人。',
    'volunteers, thank you for serving!': '的义工们，谢谢您们的服事！', '✓ All duties filled': '✓ 所有岗位已安排', '✓ Confirmed': '✓ 已确认',
    '✓ Passwords match': '✓ 两个密码一样', 'page, then generate the roster.': '页面添加成员，然后生成排班。',
    'and tap': '然后点', 'Check your email': '请查看您的电邮', 'Didn\'t get it? Send again': '没收到？再发一次', 'Back to log in': '返回登录', 'Password changed': '密码已更改', 'Continue': '继续',
    'The link works for 30 minutes and only once. If you can\'t find it, check your spam folder.': '链接 30 分钟内有效，而且只能用一次。如果找不到，请查看垃圾邮件。',
    'Your new password is saved and you are now logged in. Any other devices were logged out.': '新密码已保存，您现在已登录。其他设备已登出。',
    'Type your new password twice. After saving, you will be logged in.': '请输入新密码两次。保存后会自动登录。',
    'If': '如果', 'has an account, we have sent it a link to choose a new password.': '有账户，我们已寄出设定新密码的链接。', 'Changes not published yet': '更改尚未发布', 'Publish changes': '发布更改',
    'Volunteers can see this roster.': '义工可以看到这份排班表。', 'My serving days': '我的服事日子',
    'No duties this month yet.': '这个月还没有服事。', 'No duties this month yet. The roster is not out yet.': '这个月还没有服事。排班表尚未公布。', 'Send': '发送', 'Absence dates': '不在日期', 'Waiting for approval': '等候批准', 'Signed in as': '登录身份：', 'Nothing to show yet.': '暂时没有内容。', 'Nothing yet.': '暂时没有。', 'Downloaded': '已下载', 'Printed': '已打印', 'Done': '完成'
  };
  Object.keys(ZH2).forEach(function (k) { if (!ZH[k]) ZH[k] = ZH2[k]; });

  // Text with changing parts (counts, dates, names). Each part is translated too, so dates come out in Chinese.
  var ZH_RULES = [
    [/^Signed in as (.+)$/, function (n) { return '登录身份：' + n; }],
    [/^Hi (.+)$/, function (n) { return '您好，' + n; }],
    [/^(\d+) of (\d+)$/, function (a, b) { return a + ' / ' + b; }],
    [/^(\d+) of (\d+) roles filled(, .*)?$/, function (a, b, c) { return '已安排 ' + a + ' / ' + b + ' 个岗位' + (c ? '，' + zhOf(c.slice(2)) : ''); }],
    [/^(\d+) away$/, function (n) { return n + ' 人不在'; }],
    [/^(\d+) not available(, roster clash)?$/, function (n, c) { return n + ' 人不能服事' + (c ? '，排班冲突' : ''); }],
    [/^(\d+) slots?$/, function (n) { return n + ' 个岗位'; }],
    [/^(\d+) dut(?:y|ies)$/, function (n) { return n + ' 个岗位'; }],
    [/^(\d+) confirmed$/, function (n) { return n + ' 人已确认'; }],
    [/^(\d+) not confirmed yet$/, function (n) { return n + ' 人尚未确认'; }],
    [/^(\d+) (liturgist|praise team|scripture reader|usher|av booth)$/i, function (n, r) { return n + ' 位' + zhRole(r); }],
    [/^(\d+ (?:liturgist|praise team|scripture reader|usher|av booth)(?:, \d+ (?:liturgist|praise team|scripture reader|usher|av booth))+)$/i, function (all) { return all.split(', ').map(function (x) { var m = /^(\d+) (.+)$/.exec(x); return m ? m[1] + ' 位' + zhRole(m[2]) : x; }).join('、'); }],
    [/^Being planned · (\d+) duties$/, function (n) { return '安排中 · ' + n + ' 个岗位'; }],
    [/^Published · (\d+) of (\d+) filled$/, function (a, b) { return '已发布 · 已安排 ' + a + ' / ' + b; }],
    [/^(.+) · (\d+) of (\d+) filled$/, function (s, a, b) { return s + ' · 已安排 ' + a + ' / ' + b; }],
    [/^(Absence dates|Church volunteers|Coordinators|Not replied yet|Replied|Waiting for approval|Needs your attention|Not available in [^(]+) \((\d+)\)$/, function (w, n) { return zhOf(w) + '（' + n + '）'; }],
    [/^Not available in (.+)$/, function (m) { return m + '不能服事的日子'; }],
    [/^volunteers updated their availability for (.+)$/, function (m) { return '位义工已更新' + m + '的可服事时间'; }],
    [/^Updates by itself every 30 seconds\.(?: Last checked (.+?)\.)? Tap a date to see who and why\.$/, function (t) { return '每 30 秒自动更新。' + (t ? '上次检查：' + t + '。' : '') + '点选日期查看是谁和原因。'; }],
    [/^All changes saved\. Last saved by (.+), (.+)$/, function (n, w) { return '所有更改已保存。最后由 ' + n + ' 于 ' + w + ' 保存'; }],
    [/^(.+) changed the data at the same time\. You are now seeing the latest version; please redo your last change\.$/, function (n) { return n + ' 同时更改了资料。您现在看到的是最新版本，请重做您上一个更改。'; }],
    [/^Saved: not available on (.+)\.$/, function (d) { return '已保存：' + d + ' 不能服事。'; }],
    [/^Saved: you can serve on (.+)\.$/, function (d) { return '已保存：' + d + ' 可以服事。'; }],
    [/^Saved: available every day in (.+)\.$/, function (m) { return '已保存：' + m + '每天都可以服事。'; }],
    [/^Saved: (\d+) days? not available\.( You were on the roster in that time, so the coordinator will be told\.)?$/, function (n, x) { return '已保存：' + n + ' 天不能服事。' + (x ? '您在那段时间已在排班表上，我们会通知协调员。' : ''); }],
    [/^✓ Saved at (.+)$/, function (t) { return '✓ 已于 ' + t + ' 保存'; }],
    [/^Last updated (.+)$/, function (t) { return '最后更新：' + t; }],
    [/^Confirmed\. See you on (.+)!$/, function (d) { return '已确认。' + d + ' 见！'; }],
    [/^Thank you! You are now (.+) on (.+)\.$/, function (r, d) { return '谢谢！您现在是 ' + d + ' 的' + r + '。'; }],
    [/^You are on the roster: (.+)\. The coordinator has been told\.$/, function (x) { return '您已在排班表上：' + x + '。我们已通知协调员。'; }],
    [/^You serve: (.+)$/, function (x) { return '您服事：' + x; }],
    [/^Not available for the (.+) service$/, function (s) { return '不能参加' + s + '崇拜'; }],
    [/^Should be kept apart from (.+)$/, function (n) { return '应与 ' + n + ' 分开'; }],
    [/^Should serve with (.+)$/, function (n) { return '应与 ' + n + ' 一起服事'; }],
    [/^Kept apart from (.+)$/, function (n) { return '与 ' + n + ' 分开'; }],
    [/^Serves with (.+)$/, function (n) { return '与 ' + n + ' 一起服事'; }],
    [/^Will have (\d+) duties this month$/, function (n) { return '这个月会有 ' + n + ' 次服事'; }],
    [/^Monthly limit is set to (\d+) duties\.$/, function (n) { return '每月上限为 ' + n + ' 次服事。'; }],
    [/^Over the monthly limit \((\d+)\)$/, function (n) { return '超过每月上限（' + n + '）'; }],
    [/^Serving interests: (.+)$/, function (x) { return '服事兴趣：' + x; }],
    [/^Tap again to delete (.+)$/, function (n) { return '再点一次删除 ' + n; }],
    [/^(.+) is already in the member list\.$/, function (n) { return n + ' 已在成员名单上。'; }],
    [/^Add a service on (.+)$/, function (d) { return '在 ' + d + ' 添加崇拜'; }],
    [/^Edit (.+)$/, function (n) { return '编辑 ' + n; }],
    [/^Usher (\d+)$/, function (n) { return '招待 ' + n; }],
    [/^(.+) \(you\)$/, function (n) { return n + '（您）'; }],
    [/^Volunteers still see the roster you published (.+)\. Publish to share your changes\.$/, function (w) { return '义工看到的仍是您' + w + '发布的排班表。发布后才会看到您的更改。'; }],
    [/^Full roster · (.+)$/, function (m) { return '完整排班表 · ' + m; }],
    [/^No free (.+) this day\. Everyone below has a clash, so pick carefully or ask someone new\.$/, function (r) { return '这天没有空的' + zhRole(r) + '。下面每个人都有冲突，请小心选择或找新的人。'; }],
    [/^No other volunteers have (.+) ticked yet\.$/, function (r) { return '还没有其他义工选了' + zhRole(r) + '。'; }],
    [/^Only roles you serve in, on Sundays you are free, and within the monthly limit of (\d+)\.$/, function (n) { return '只显示您服事的岗位、您有空的主日，并在每月上限 ' + n + ' 次之内。'; }],
    [/^(.+) is not available on (.+) \((.+), (.+)\)\. Tap that day and choose someone else\.$/, function (n, d, r, sv) { return n + ' ' + d + '（' + r + '，' + sv + '）不能服事。请点那一天另选他人。'; }],
    [/^(\d+) (?:person is|people are) not available\.$/, function (n) { return n + ' 人不能服事。'; }],
    [/^(\d+) roles? to check\.$/, function (n) { return '有 ' + n + ' 个岗位要检查。'; }],
    [/^The (.+) roster is not out yet$/, function (m) { return m + '的排班表尚未公布'; }],
    [/^(\d+) slots? needs? someone, and you can do (?:it|them)\.$/, function (n) { return '有 ' + n + ' 个岗位需要人，而您可以服事。'; }],
    [/^Send (.+) their sign-in link$/, function (n) { return '把登录链接发给 ' + n; }],
    [/^(\d+) to confirm\. Tap "I'll be there" so the coordinator knows\.$/, function (n) { return '有 ' + n + ' 个要确认。请点“我会到”让协调员知道。'; }],
    [/^Still needed: (.+)$/, function (x) { return '仍需要：' + x.split(', ').map(function (y) { return zhOf(y); }).join('、'); }],
    [/^You told us your away dates \((.+)\)\. Thank you!$/, function (t) { return '您已告诉我们不在的日子（' + t + '）。谢谢！'; }],
    [/^(.+), Not available, you are on the roster$/, function (d) { return d + '，不能服事，您已在排班表上'; }],
    [/^\. Your account is (.+)$/, function (x) { return '。您的账户' + (x.indexOf('made') === 0 ? '已创建。' : x); }],
    [/^(Liturgist|Praise team|Scripture reader|Usher|AV booth)( \d+)? \((.+)\)$/, function (r, i, x) { return zhOf(r) + (i || '') + '（' + x + '）'; }],
    [/^(Liturgist|Praise team|Scripture reader|Usher|AV booth)( \d+)?, (.+), (.+): (.+)$/, function (r, i, s, d, w) { return zhOf(r) + (i || '') + '，' + s + '，' + d + '：' + w; }],
    [/^(.+), Services?$/, function (d) { return d + '，崇拜'; }],
    [/^(.+), (\d+) of (\d+) roles filled(?:, (.+))?$/, function (d, a, b, x) { return d + '，已安排 ' + a + ' / ' + b + ' 个岗位' + (x ? '，' + x : ''); }],
    [/^(.+), You serve: (.+)$/, function (d, x) { return d + '，您服事：' + x; }],
    [/^Published (.+)\. Volunteers see changes straight away\.$/, function (w) { return '已于' + w + '发布。义工会立即看到更改。'; }],
    [/^(.+), (Everyone available|Not available|Service|Today)$/, function (d, x) { return d + '，' + zhOf(x); }],
    [/^This removes (.+)\. Tap Save anyway to confirm\.$/, function (x) { return '这会移除' + x.replace(/ from /g, '（') .replace(/, /g, '）、') + '）。点“仍然保存”确认。'; }],
    [/^Saved as "(.*)"\. Choose the time again, with am or pm\.$/, function (t) { return '保存为“' + t + '”。请重新选择时间，包括上午或下午。'; }],
    [/^(\d+|--) o'clock$/, function (h) { return h + ' 点'; }],
    [/^(\d+) minutes$/, function (m) { return m + ' 分'; }],
    [/^Advent wreath with (\d) of 4 candles lit$/, function (n) { return '将临期花圈，已点燃 ' + n + ' / 4 支蜡烛'; }],
    [/^Joined (.+)$/, function (d) { return '加入于 ' + d; }],
    [/^Last login (.+)$/, function (d) { return '最后登录：' + d; }],
    [/^(.+) · Not set$/, function (r) { return r + ' · 未设定'; }],
    [/^not available (.+)$/, function (d) { return '不能服事：' + d; }],
    [/^\(Not replied yet: (.+)\)$/, function (n) { return '（尚未回复：' + n + '）'; }],
    [/^Worship Roster - (.+)$/, function (m) { return '崇拜排班表 - ' + m; }],
    [/^Downloaded (.+)\.$/, function (f) { return '已下载 ' + f + '。'; }],
    [/^We sent a reset link to (.+)\. Check your inbox and spam folder\.$/, function (e) { return '我们已寄重设链接到 ' + e + '。请查看收件箱和垃圾邮件。'; }],
    [/^Choose dates from today until the end of (.+)\.$/, function (m) { return '请选择从今天到' + m + '底的日期。'; }],
    [/^Approve (.+)\?$/, function (n) { return '批准 ' + n + '？'; }],
    [/^Temporary password for (.+)$/, function (n) { return n + ' 的临时密码'; }],
    [/^(\d+) (person has|people have) more than (\d+) duties this month\.$/, function (n, x, c) { return n + ' 人这个月超过 ' + c + ' 次服事。'; }],
    [/^(\d+) roles? still needs? a person\.$/, function (n) { return '还有 ' + n + ' 个岗位需要人。'; }],
    [/^Tap a box that says "Not assigned" to choose one\.$/, function () { return '点选写着“未安排”的格子来选人。'; }],
    [/^Your serving for (.+)$/, function (m) { return '您' + m + '的服事'; }],
    [/^No roster for (.+)$/, function (m) { return m + '没有排班表'; }],
    [/^The roster for (.+) is not out yet\.$/, function (m) { return m + '的排班表尚未公布。'; }],
    [/^You told us your away dates \((.+)\)$/, function (x) { return '您已告诉我们不在的日子（' + x + '）'; }],
    [/^(\d+) days?$/, function (n) { return n + ' 天'; }],
    [/^Hi! A reminder from the English congregation roster team\. We are planning the (.+) roster\. Please open the church roster website, tap "Sign in", choose "Volunteer" and type your name\. Then tap the days you are not available\. It takes 30 seconds\. ([\s\S]*?)(?:\n\n\(Not replied yet: (.+)\))?$/, function (m, rest, nr) {
      return '您好！英文堂排班团队提醒：我们正在安排' + m + '的排班表。请打开教会排班网站，点“义工”并输入您的名字，然后点选您不能服事的日子。只需 30 秒。' + (rest ? ' ' + zhOf(rest.trim()) : '') + (nr ? '\n\n（尚未回复：' + nr + '）' : ''); }],
    [/^Hi ([^!]+)! This is your sign-in link for the church roster\. Tap it to see when you serve and to mark the days you are not available\. ([\s\S]+)$/, function (n, rest) {
      return '您好 ' + n + '！这是您的教会排班登录链接。点它可查看您的服事日子，并标记您不能服事的日子。 ' + rest.replace('No password needed. Please keep it to yourself.', '不需要密码。请不要转发给别人。'); }]
  ];
  function zhRole(r) {
    var map = { 'liturgist': '主礼', 'praise team': '敬拜团', 'scripture reader': '读经', 'usher': '招待', 'av booth': '影音控制' };
    return map[String(r).toLowerCase()] || r;
  }
  // Times inside any text: "7:30 am" -> "上午7:30"
  function zhTimes(t) {
    return t.replace(/\b(\d{1,2}):(\d{2})\s?(am|pm)\b/gi, function (x, h, m, ap) { return (ap.toLowerCase() === 'am' ? '上午' : '下午') + h + ':' + m; })
      .replace(/ service\b/gi, ' 崇拜');
  }
  function zhOf(t) {
    if (t == null) return '';
    var s = String(t), core = s.trim();
    if (!core) return s;
    var out = null;
    if (ZH[core]) out = ZH[core];
    else {
      for (var i = 0; i < ZH_RULES.length && out == null; i++) {
        var m = ZH_RULES[i][0].exec(core);
        if (m) out = ZH_RULES[i][1].apply(null, m.slice(1).map(function (x) { return x == null || x.trim() === core ? x : zhPart(x); }));
      }
    }
    if (out == null) out = zhTimes(core);
    return s.replace(core, function () { return out; });
  }
  function zhPart(x) { return zhOf(x); }
  // Dates and times come out in Chinese
  var ZH_WD = ['日', '一', '二', '三', '四', '五', '六'];
  function zhClock(d) { var h = d.getHours(); return (h < 12 ? '上午' : '下午') + ((h % 12) || 12) + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function zhMD(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  // Chinese dates and times. The PDF and the WhatsApp roster text stay in English (the PDF font has no Chinese letters).
  var englishOnly = 0;
  function zhDates() { return curLang === 'zh' && !englishOnly; }
  function inEnglish(fn, self, args) {
    englishOnly++;
    try { return fn.apply(self, args); } finally { englishOnly--; }
  }
  var ZH_FMT = {
    formatMonthTitle: function (monthStr) { var p = monthStr.split('-').map(Number); return p[0] + '年' + p[1] + '月'; },
    formatShortSun: function (iso) { var d = parseIso(iso); return zhMD(d) + '（周' + ZH_WD[d.getDay()] + '）'; },
    formatLongDate: function (iso) { var d = parseIso(iso); return d.getFullYear() + '年' + zhMD(d); },
    formatLongDay: function (iso) { var d = parseIso(iso); return zhMD(d) + ' 星期' + ZH_WD[d.getDay()]; },
    shortDate: function (iso) { return zhMD(parseIso(iso)); },
    fmtWhen: function (iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : zhMD(d) + ' ' + zhClock(d); },
    fmtDay: function (iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : d.getFullYear() + '年' + zhMD(d); },
    clockTime: function (d) { return zhClock(new Date(d)); },
    timeAgo: function (iso) {
      if (!iso) return '';
      var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
      if (s < 60) return '刚刚';
      if (s < 3600) return Math.round(s / 60) + ' 分钟前';
      if (s < 86400) return Math.round(s / 3600) + ' 小时前';
      return zhMD(new Date(iso));
    }
  };
  function zhReminderText(missing) {
    return '您好！英文堂排班团队提醒：我们正在安排' + formatMonthTitle(state.month) + '的排班表。请打开教会排班网站，点“义工”并输入您的名字，然后点选您不能服事的日子。只需 30 秒。' +
      '\n\n谢谢您的服事！' +
      (missing.length ? '\n\n（尚未回复：' + missing.map(function (m) { return m.name; }).join('、') + '）' : '') +
      '\n\n' + window.location.origin + '/';
  }
  if (curLang === 'zh') {
    var ZH_ACTIONS = { signup: '创建了账户', login: '登录了', roster_save: '更改了排班表', approve: '批准了', disable: '停用了', enable: '启用了', make_admin: '设为管理员：', remove_admin: '取消管理员：', reset_pw: '重设了密码：', password_change: '更改了自己的密码', profile_edit: '更新了资料', clear_data: '删除了所有教会资料' };
    Object.keys(ZH_ACTIONS).forEach(function (k) { ACTION_WORDS[k] = ZH_ACTIONS[k]; });
  }
  var ZH_ATTRS = ['placeholder', 'aria-label', 'title'];
  function translateEl(el) {
    ZH_ATTRS.forEach(function (a) {
      var v = el.getAttribute && el.getAttribute(a);
      if (v && /[A-Za-z]{2,}/.test(v)) { var z = zhOf(v); if (z !== v) el.setAttribute(a, z); }
    });
  }
  function translateText(n) {
    var p = n.parentNode;
    if (!p || /^(SCRIPT|STYLE)$/.test(p.nodeName)) return;
    var v = n.nodeValue;
    if (!/[A-Za-z]{2,}/.test(v)) return;
    var z = zhOf(v);
    if (z !== v) n.nodeValue = z;
  }
  function translateNode(root) {
    if (curLang !== 'zh' || !root) return;
    if (root.nodeType === 3) { translateText(root); return; }
    if (root.nodeType !== 1) return;
    translateEl(root);
    if (root.querySelectorAll) root.querySelectorAll('[placeholder],[aria-label],[title]').forEach(translateEl);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var n, list = [];
    while ((n = w.nextNode())) list.push(n);
    list.forEach(translateText);
    if (root === document.body && /[A-Za-z]{3,}/.test(document.title)) document.title = zhOf(document.title);
  }
  function setLangButtons() {
    document.querySelectorAll('.lang-btn').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === curLang)); });
    document.documentElement.lang = curLang === 'zh' ? 'zh-Hans' : 'en';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-lang]');
    if (!b) return;
    var l = b.getAttribute('data-lang');
    if (l === curLang) return;
    try { localStorage.setItem(LANG_KEY, l); } catch (err) {}
    window.location.reload();
  });
  setLangButtons();
  if (curLang === 'zh') {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === 'childList') m.addedNodes.forEach(translateNode);
        else if (m.type === 'characterData') translateText(m.target);
        else if (m.type === 'attributes') translateEl(m.target);
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ZH_ATTRS });
  }

  startApp();
  if (curLang === 'zh') translateNode(document.body);
})();
