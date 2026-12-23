import { allDaysOf, datesOf, isSunday, makeSlotKey, roleById, rolesOf, servicesOf, slotKeysOf } from '../shared/roster-rules.js';
import { SERVICES } from './config.js';
import { state } from './state.js';
import { volAwayHas } from './volunteer-data.js';

// The church's roles now: the 5 built-in ones and any it added
export function getRoles() { return rolesOf(state); }

export function getRoleById(roleId) { return roleById(roleId, state); }

export function getMemberById(memberId) {
  return state.members.find(function (m) { return m.id === memberId; }) || null;
}

// People linked to a member: 'together' = everyone in their teams; 'apart' = older "keep apart" links
export function getPartners(memberId, type) {
  var ids = [];
  if (type === 'together') {
    (state.teams || []).forEach(function (t) { if (t.members.indexOf(memberId) !== -1) ids = ids.concat(t.members); });
  } else {
    (state.pairs || []).forEach(function (p) {
      if (p.type === type && (p.a === memberId || p.b === memberId)) ids.push(p.a === memberId ? p.b : p.a);
    });
  }
  return ids.filter(function (id, i) { return id !== memberId && ids.indexOf(id) === i && !!getMemberById(id); });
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

export { makeSlotKey };

export function parseSlotKey(key) {
  var parts = key.split('|');
  return {
    date: parts[0],
    serviceIndex: /^\d+$/.test(parts[1]) ? Number(parts[1]) : parts[1],
    roleId: parts[2],
    slotIndex: Number(parts[3])
  };
}

// ---- Sundays plus special events (any day): rules in shared/roster-rules.js ----
export function isSundayIso(iso) { return isSunday(iso); }

export function allDaysOfMonth(monthStr) { return allDaysOf(monthStr); }

export function getRosterDates(monthStr) { return datesOf(monthStr, state); }

// The services on a date, with the role objects and labels the screens use
export function getServicesForDate(date) {
  return servicesOf(date, state).map(function (svc) {
    var roles = svc.roles.map(function (r) { return { role: getRoleById(r.id), count: r.count }; });
    if (!svc.event) return { sid: Number(svc.sid), label: svc.time, roles: roles };
    var e = svc.event;
    return { sid: svc.sid, label: e.name + (e.time ? ' · ' + e.time : ''), isEvent: true, event: e, roles: roles };
  });
}

export function serviceLabelFor(date, sid) {
  var svc = getServicesForDate(date).find(function (x) { return String(x.sid) === String(sid); });
  return svc ? (svc.isEvent ? svc.label : svc.label + ' service') : '';
}

export function getRosterSlotKeys(monthStr) { return slotKeysOf(monthStr, state); }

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
  (state.teams || []).forEach(function (t) {
    if (t.members.indexOf(member.id) === -1) return;
    if (!t.members.some(function (id) { return id !== member.id && (sunMap[id] || 0); })) warnings.push('Nobody else from ' + t.name + ' this Sunday');
  });
  return warnings;
}
