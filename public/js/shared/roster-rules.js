// Roster rules shared by the website (public/js) and the server (src/volunteer.js).
// Plain functions with no browser or Cloudflare code, so both sides import this one file.
// Change a rule here and it changes in both places.

// The 5 duty areas from our Gate 1 interview (E06, E07)
export var ROLES = [
  { id: 'lit', name: 'Liturgist', slotsPerService: 1, icon: 'lit' },
  { id: 'pt', name: 'Praise team', slotsPerService: 1, icon: 'wl' },
  { id: 'sr', name: 'Scripture reader', slotsPerService: 1, icon: 'sr' },
  { id: 'us', name: 'Usher', slotsPerService: 1, icon: 'us' },
  { id: 'av', name: 'AV booth', slotsPerService: 1, icon: 'pa' }
];

// Older data used 7 roles. Map them to the 5 duty areas.
export var OLD_ROLE = { wl: 'pt', pia: 'pt', pa: 'av', pc: 'av' };

// The two regular services, held on Sundays
export var SERVICES = ['7:30 am', '5:00 pm'];

// Most people one event role can need
export var MAX_EVENT_SLOTS = 30;

// Roles a church adds for itself (Ms Tian's feedback, 23 Dec 2026).
// Saved with the church data as customRoles: [{ id: 'c_…', name, slotsPerService }]
export var MAX_ROLE_NAME = 30;
export var MAX_ROLE_SLOTS = 30;
export var MAX_CUSTOM_ROLES = 15;

export function customRolesOf(state) {
  var list = state && Array.isArray(state.customRoles) ? state.customRoles : [];
  var seen = {};
  return list.filter(function (r) {
    if (!r || typeof r.id !== 'string' || !/^c_[a-z0-9]+$/.test(r.id) || typeof r.name !== 'string' || !r.name.trim() || seen[r.id]) return false;
    seen[r.id] = true;
    return true;
  }).slice(0, MAX_CUSTOM_ROLES).map(function (r) {
    return {
      id: r.id,
      name: r.name.trim().slice(0, MAX_ROLE_NAME),
      slotsPerService: Math.max(1, Math.min(MAX_ROLE_SLOTS, Math.floor(Number(r.slotsPerService)) || 1)),
      icon: 'custom'
    };
  });
}

// Every role this church uses: the 5 built-in ones, then its own
// (roleCounts holds the built-in roles that need more than one person: { pt: 5 })
export function rolesOf(state) {
  var counts = (state && state.roleCounts) || {};
  return ROLES.map(function (r) {
    var n = Math.floor(Number(counts[r.id])) || r.slotsPerService;
    return Object.assign({}, r, { slotsPerService: Math.max(1, Math.min(MAX_ROLE_SLOTS, n)) });
  }).concat(customRolesOf(state));
}

export function roleById(roleId, state) {
  return rolesOf(state).find(function (r) { return r.id === roleId; }) || null;
}

// One day can need a different number from the usual one (team check, 26 Dec 2026).
// Saved as dayCounts: { "2027-01-03|0": { us: 5 } }. 0 means the role is not needed in that service.
export function dayCountOf(state, date, sid, roleId) {
  var day = state && state.dayCounts && state.dayCounts[date + '|' + sid];
  var n = day ? day[roleId] : undefined;
  return typeof n === 'number' && n >= 0 && n <= MAX_ROLE_SLOTS && Math.floor(n) === n ? n : null;
}

// How many people a role needs in a regular service on a date
export function neededOn(state, date, sid, roleId) {
  var own = dayCountOf(state, date, sid, roleId);
  if (own !== null) return own;
  var r = roleById(roleId, state);
  return r ? r.slotsPerService : 0;
}

// The dayCounts of one month
export function dayCountsIn(state, month) {
  var out = {};
  var all = (state && state.dayCounts) || {};
  Object.keys(all).sort().forEach(function (k) { 
    if (k.slice(0, 7) !== month) return;
    out[k] = {};
    Object.keys(all[k]).sort().forEach(function (r) { out[k][r] = all[k][r]; });
  });
  return out;
}

// Slot key: "date|service|role|slot", e.g. "2026-12-06|0|lit|0" or "2026-12-24|e:abc|pt|1"
export function makeSlotKey(date, serviceId, roleId, slotIndex) {
  return date + '|' + serviceId + '|' + roleId + '|' + slotIndex;
}

export function isSunday(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay() === 0; }

export function sundaysOf(month) {
  var p = month.split('-').map(Number);
  var out = [];
  var d = new Date(Date.UTC(p[0], p[1] - 1, 1));
  while (d.getUTCMonth() === p[1] - 1) {
    if (d.getUTCDay() === 0) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function allDaysOf(month) {
  var p = month.split('-').map(Number);
  var n = new Date(Date.UTC(p[0], p[1], 0)).getUTCDate();
  var out = [];
  for (var d = 1; d <= n; d++) out.push(month + '-' + String(d).padStart(2, '0'));
  return out;
}

// The two regular services are on Sundays only (Esther, 10 Dec 2026).
// Other days have only the services and events a coordinator adds.
export function servicesEveryDay() { return false; }

export function eventsOf(month, state) {
  return ((state && state.events) || []).filter(function (e) { return e && typeof e.date === 'string' && e.date.slice(0, 7) === month; });
}

// Service days plus any event days, in date order
export function datesOf(month, state) {
  var out = (servicesEveryDay() ? allDaysOf(month) : sundaysOf(month)).slice();
  eventsOf(month, state).forEach(function (e) { if (out.indexOf(e.date) === -1) out.push(e.date); });
  return out.sort();
}

// The services held on a date: the regular services on Sundays, plus any events that day.
// Each is { sid, event, roles: [{ id, count }] }. sid is '0', '1' or 'e:<event id>'.
export function servicesOf(date, state) {
  var out = [];
  if (isSunday(date) || servicesEveryDay()) {
    SERVICES.forEach(function (label, i) {
      out.push({ sid: String(i), event: null, time: label, roles: rolesOf(state).map(function (r) {
        return { id: r.id, count: neededOn(state, date, i, r.id) };
      }).filter(function (r) { return r.count > 0; }) });
    });
  }
  ((state && state.events) || []).filter(function (e) { return e && e.date === date; }).forEach(function (e) {
    out.push({
      sid: 'e:' + e.id,
      event: e,
      time: e.time || '',
      roles: (e.roles || []).filter(function (x) { return roleById(x.roleId, state) && x.count > 0; })
        .map(function (x) { return { id: x.roleId, count: Math.min(MAX_EVENT_SLOTS, x.count) }; })
    });
  });
  return out;
}

// Every slot key in a month's roster, in order
export function slotKeysOf(month, state) {
  var keys = [];
  datesOf(month, state).forEach(function (date) {
    servicesOf(date, state).forEach(function (svc) {
      svc.roles.forEach(function (r) {
        for (var i = 0; i < r.count; i++) keys.push(makeSlotKey(date, svc.sid, r.id, i));
      });
    });
  });
  return keys;
}
