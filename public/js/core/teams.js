// Teams: volunteers who serve on the same Sunday (a coordinator asked for grouping, 23 Dec 2026).
// Saved with the church data as teams: [{ id, name, members: [memberId, …] }]
export var MAX_TEAM_NAME = 40;

// Read saved teams. Older data linked two people at a time ("Serve together"): each link becomes a team of two.
export function teamsFrom(parsed) {
  var ids = {};
  var names = {};
  (parsed.members || []).forEach(function (m) { ids[m.id] = true; names[m.id] = m.name; });
  var known = function (list) { return (Array.isArray(list) ? list : []).filter(function (id, i, all) { return ids[id] && all.indexOf(id) === i; }); };
  var teams = (Array.isArray(parsed.teams) ? parsed.teams : []).filter(function (t) { return t && typeof t.id === 'string' && typeof t.name === 'string'; })
    .map(function (t) { return { id: t.id, name: t.name.slice(0, 90), members: known(t.members) }; });
  (Array.isArray(parsed.pairs) ? parsed.pairs : []).filter(function (p) { return p && p.type === 'together' && ids[p.a] && ids[p.b]; }).forEach(function (p) {
    teams.push({ id: 't' + p.id, name: names[p.a] + ' and ' + names[p.b], members: known([p.a, p.b]) });
  });
  return teams.filter(function (t) { return t.members.length > 1; });
}

// Put whole teams on days first, in one service if there is room, and the rest of them in another service that day. Each team gets about as many duties as everyone else, spread over the month.
// days: the dates to fill. free(memberId, date): can this person serve that day? fits(memberId, slot): right role and service?
// slotsOf(date): the day's empty slots. place(memberId, slot, date): put them on.
export function placeTeams(teams, days, share, free, fits, slotsOf, place) {
  var done = {};
  days.forEach(function (date, i) {
    teams.map(function (t, n) { return { t: t, n: n }; })
      .sort(function (a, b) { return ((done[a.t.id] || 0) - (done[b.t.id] || 0)) || (a.n - b.n); })
      .forEach(function (x) {
        var team = x.t;
        if ((done[team.id] || 0) >= Math.ceil((i + 1) * share / days.length)) return; // not yet: leave days for the others
        var people = team.members.filter(function (id) { return free(id, date); });
        if (people.length < 2) return;
        var all = slotsOf(date);
        var services = all.map(function (k) { return k.split('|')[1]; }).filter(function (x, i, list) { return list.indexOf(x) === i; });
        // The service that can take the most of the team, then anyone left over in the other services
        var holder = {};
        services.map(function (sid) { return seatIn(people, all.filter(function (k) { return k.split('|')[1] === sid; }), fits); })
          .sort(function (a, b) { return Object.keys(b).length - Object.keys(a).length; })
          .slice(0, 1).forEach(function (best) { holder = best; });
        var seatedIds = Object.keys(holder).map(function (k) { return holder[k]; });
        var rest = seatIn(people.filter(function (id) { return seatedIds.indexOf(id) === -1; }), all.filter(function (k) { return !holder[k]; }), fits);
        Object.keys(rest).forEach(function (k) { holder[k] = rest[k]; });
        var seated = Object.keys(holder);
        if (seated.length < 2) return;
        seated.forEach(function (k) { place(holder[k], k, date); });
        done[team.id] = (done[team.id] || 0) + 1;
      });
  });
}

// Give as many of these people as possible a slot they can do: { slot: memberId }
function seatIn(people, slots, fits) {
  var holder = {};
  var seat = function (id, tried) {
    return slots.some(function (k) {
      if (tried[k] || !fits(id, k)) return false;
      tried[k] = true;
      if (holder[k] && !seat(holder[k], tried)) return false;
      holder[k] = id;
      return true;
    });
  };
  people.forEach(function (id) { seat(id, {}); });
  return holder;
}
