var STORAGE_KEY = 'church-scheduling-v3';

export var THEME_KEY = 'wmc-roster-theme';

export var ROLES = [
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
export function takeRoleMigrated() { var was = roleMigrated; roleMigrated = false; return was; }

export function linkRosters(st) {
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

export function migrateRoles(st) {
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

export var SERVICES = ['7:30 am', '5:00 pm'];

// WMC's own groups, from our Gate 1 interview (E06, 16:13–18:20)
export var STAGES = ['Sunday School', 'Youth', 'Young adults', 'Young parents', 'Adults', 'Senior adults'];

var OLD_STAGE = { '7–12': 'Sunday School', '13–17': 'Youth', '18–25': 'Young adults', '26–40': 'Young parents', '41–60': 'Adults', '61 and above': 'Senior adults' };

export function currentMonth() {
  var now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
}

export function createEmptyState() {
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
