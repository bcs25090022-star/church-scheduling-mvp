import { toIsoDate } from './format.js';
import { getMemberById, getPartners, getRosterDates, getRosterSlotKeys, getServicesForDate, isMemberAwayOnDate, isSundayIso, makeSlotKey, parseSlotKey, servesAt } from './rules.js';
import { state } from './state.js';
import { placeTeams } from './teams.js';

// Core roster generation rules (Section 5)
export function generateRosterForMonth(monthStr) {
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

  // Whole teams first, then everyone else around them
  var canServe = function (id, date) {
    var m = getMemberById(id);
    var here = daySoFar(cells, date);
    return !!m && !m.onBreak && !here[id] && (dutyCounts[id] || 0) < state.cap && !isMemberAwayOnDate(id, date) &&
      !getPartners(id, 'apart').some(function (pid) { return here[pid]; });
  };
  var openKeys = Object.keys(cells).filter(function (k) { return order.indexOf(parseSlotKey(k).date) !== -1; });
  var active = state.members.filter(function (m) { return !m.onBreak; }).length || 1;
  var share = Math.max(1, Math.min(state.cap, Math.round(openKeys.length / active)));
  placeTeams(state.teams || [], order, share, canServe,
    function (id, key) { var info = parseSlotKey(key); var m = getMemberById(id); return m.roles.indexOf(info.roleId) !== -1 && servesAt(m, info.serviceIndex); },
    function (date) { return openKeys.filter(function (k) { return !cells[k] && k.indexOf(date + '|') === 0; }).sort(function () { return Math.random() - 0.5; }); },
    function (id, key) { cells[key] = id; dutyCounts[id] = (dutyCounts[id] || 0) + 1; });

  order.forEach(function (date) {
    var assignedThisSunday = daySoFar(cells, date);
    // On weekdays, an event the coordinator added is filled before the regular services
    var svcs = getServicesForDate(date);
    if (!isSundayIso(date)) svcs = svcs.filter(function (x) { return x.isEvent; }).concat(svcs.filter(function (x) { return !x.isEvent; }));
    svcs.forEach(function (svc) {
      var sIdx = svc.sid;
      svc.roles.forEach(function (rc) {
        var role = rc.role;
        for (var slotIdx = 0; slotIdx < rc.count; slotIdx++) {
          var key = makeSlotKey(date, sIdx, role.id, slotIdx);
          if (cells[key]) continue; // a team member is on it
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
          // Members whose team is already on this Sunday come first
          var partnerHere = function (m) {
            var partners = getPartners(m.id, 'together');
            var svcMates = Object.keys(cells).some(function (k) { return cells[k] && partners.indexOf(cells[k]) !== -1 && k.indexOf(date + '|' + sIdx + '|') === 0; });
            if (svcMates) return 0;
            if (partners.some(function (pid) { return assignedThisSunday[pid]; })) return 1;
            // Nobody from their team is on: pick them only if nobody else fits
            return partners.length ? 2 : 1;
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
  bringTeamsTogether(order, cells, dutyCounts);

  return {
    month: monthStr,
    cells: cells
  };
}

// Who is on a day so far: { memberId: true }
function daySoFar(cells, date) {
  var here = {};
  Object.keys(cells).forEach(function (k) { if (cells[k] && k.indexOf(date + '|') === 0) here[cells[k]] = true; });
  return here;
}

// After filling, if some of a team are on a day, try to add the rest
// by giving them an empty slot, or one held by someone who is in no team.
function bringTeamsTogether(days, cells, dutyCounts) {
  var linked = function (id) { return getPartners(id, 'together').length > 0 || getPartners(id, 'apart').length > 0; };
  (state.teams || []).forEach(function (team) {
    days.forEach(function (date) {
      var here = daySoFar(cells, date);
      if (!team.members.some(function (id) { return here[id]; })) return;
      team.members.filter(function (id) { return !here[id]; }).forEach(function (id) {
        var mm = getMemberById(id);
        if (!mm || mm.onBreak || isMemberAwayOnDate(id, date) || (dutyCounts[id] || 0) >= state.cap) return;
        if (getPartners(id, 'apart').some(function (pid) { return here[pid]; })) return;
        var can = Object.keys(cells).filter(function (k) {
          var info = parseSlotKey(k);
          return info.date === date && mm.roles.indexOf(info.roleId) !== -1 && servesAt(mm, info.serviceIndex) && (!cells[k] || !linked(cells[k]));
        });
        // Best: an empty slot in the service their team is in, then a taken one there, then the other service
        var teamAt = {};
        Object.keys(cells).forEach(function (k) { if (cells[k] && k.indexOf(date + '|') === 0 && team.members.indexOf(cells[k]) !== -1) { var v = k.split('|')[1]; teamAt[v] = (teamAt[v] || 0) + 1; } });
        var main = Object.keys(teamAt).sort(function (a, b) { return teamAt[b] - teamAt[a]; })[0];
        var score = function (k) { return (k.split('|')[1] === main ? 0 : 2) + (cells[k] ? 1 : 0); };
        var slot = can.sort(function (a, b) { return score(a) - score(b); })[0];
        if (!slot) return;
        if (cells[slot]) dutyCounts[cells[slot]] = (dutyCounts[cells[slot]] || 1) - 1;
        cells[slot] = id;
        here[id] = true;
        dutyCounts[id] = (dutyCounts[id] || 0) + 1;
      });
    });
  });
}
