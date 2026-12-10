import { ROLES, SERVICES } from './config.js';
import { getSundaysOfMonth, parseIso } from './format.js';
import { state } from './state.js';
import { volAwayHas } from './volunteer-data.js';

export function getRoleById(roleId) {
  return ROLES.find(function (r) { return r.id === roleId; });
}

export function getMemberById(memberId) {
  return state.members.find(function (m) { return m.id === memberId; }) || null;
}

// Special arrangements (US8): partners linked as 'together' or 'apart'
export function getPartners(memberId, type) {
  return (state.pairs || []).filter(function (p) {
    return p.type === type && (p.a === memberId || p.b === memberId);
  }).map(function (p) {
    return p.a === memberId ? p.b : p.a;
  }).filter(function (id) { return !!getMemberById(id); });
}

// Which services a member can usually serve (0 = 7:30 am, 1 = 5:00 pm). Missing = both.
export function servesAt(member, sIdx) {
  if (typeof sIdx !== 'number') return true; // events: anyone with the role
  return !member.services || member.services.length === 0 || member.services.indexOf(sIdx) !== -1;
}

export function serviceLabel(member) {
  if (!member.services || member.services.length !== 1) return '';
  return member.services[0] === 0 ? 'Morning only' : 'Evening only';
}

export function isOnBreak(memberId) {
  var m = getMemberById(memberId);
  return !!(m && m.onBreak);
}

export function isMemberAwayOnDate(memberId, isoDate) {
  return state.away.some(function (a) {
    return a.memberId === memberId && a.from <= isoDate && isoDate <= a.to;
  }) || volAwayHas(memberId, isoDate);
}

export function makeSlotKey(date, serviceIndex, roleId, slotIndex) {
  return date + '|' + serviceIndex + '|' + roleId + '|' + slotIndex;
}

export function parseSlotKey(key) {
  var parts = key.split('|');
  return {
    date: parts[0],
    serviceIndex: /^\d+$/.test(parts[1]) ? Number(parts[1]) : parts[1],
    roleId: parts[2],
    slotIndex: Number(parts[3])
  };
}

// ---- Sundays plus special events (any day) ----
export function isSundayIso(iso) { return parseIso(iso).getDay() === 0; }

function eventsInMonth(monthStr) {
  return (state.events || []).filter(function (e) { return e.date.slice(0, 7) === monthStr; })
    .sort(function (a, b) { return (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')); });
}

export function allDaysOfMonth(monthStr) {
  var p = monthStr.split('-').map(Number);
  var n = new Date(p[0], p[1], 0).getDate();
  var out = [];
  for (var d = 1; d <= n; d++) out.push(monthStr + '-' + String(d).padStart(2, '0'));
  return out;
}

// The two regular services are on Sundays only. Other days have only the services and events an admin adds.
function servicesEveryDay() { return false; }

export function getRosterDates(monthStr) {
  var dates = (servicesEveryDay() ? allDaysOfMonth(monthStr) : getSundaysOfMonth(monthStr)).slice();
  eventsInMonth(monthStr).forEach(function (e) { if (dates.indexOf(e.date) === -1) dates.push(e.date); });
  return dates.sort();
}

// The services on a date: the two Sunday services, plus any events that day
export function getServicesForDate(date) {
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

export function serviceLabelFor(date, sid) {
  var svc = getServicesForDate(date).find(function (x) { return String(x.sid) === String(sid); });
  return svc ? (svc.isEvent ? svc.label : svc.label + ' service') : '';
}

export function getRosterSlotKeys(monthStr) {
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

export function computeDutyCounts(roster) {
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

export function computeSundayCounts(roster, isoDate) {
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

export function getSlotWarnings(slotKey, roster, dutyCounts, sundayCountsByDate) {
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
