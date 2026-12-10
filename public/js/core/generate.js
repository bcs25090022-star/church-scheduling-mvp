import { toIsoDate } from './format.js';
import { getMemberById, getPartners, getRosterDates, getRosterSlotKeys, getServicesForDate, isMemberAwayOnDate, isOnBreak, isSundayIso, makeSlotKey, parseSlotKey, servesAt } from './rules.js';
import { state } from './state.js';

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
