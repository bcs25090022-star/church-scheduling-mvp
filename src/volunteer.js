// Church Scheduling System - volunteers (Sprint 1)
//
// Volunteers sign in with a personal link a coordinator sends them (no password).
// Their actions are kept in their own tables, separate from the coordinator's roster
// record (app_state), so a volunteer tapping "I'll be there" never clashes with a
// coordinator who is editing the roster at the same time. The roster everyone sees is
// the coordinator's roster with the volunteer changes laid on top (see effectiveCells).
//
// Coordinator routes (need a signed-in, approved coordinator):
//   GET    /api/vol/summary            links, replies, away dates, slot changes, latest updates
//   POST   /api/vol/links              { memberId } -> creates or resets that member's link
//   DELETE /api/vol/links/:memberId    turns the link off
//   POST   /api/vol/reset              { month } -> clears confirmations etc. (after Generate)
//   POST   /api/vol/clear              { slotKey } -> coordinator changed that slot by hand
// Volunteer routes (need a volunteer session from a link, or from typing their name: away dates only):
//   POST /api/v/session { token }   POST /api/v/signin-name { name }   GET /api/v/me   POST /api/v/away { month, dates }
//   POST /api/v/day { date, away, reason }   POST /api/v/confirm | /api/v/cant | /api/v/take { slotKey }   POST /api/v/logout

import {
  json, sameOrigin, requireActive, ensureSchema,
  getCookie, sha256Hex, randomBytes, toHex, readJson
} from './auth.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS volunteer_links (
    member_id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    created_by INTEGER,
    created_at TEXT NOT NULL,
    last_used_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS volunteer_sessions (
    token_hash TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vol_away (
    member_id TEXT NOT NULL,
    month TEXT NOT NULL,
    dates TEXT NOT NULL,
    replied_at TEXT NOT NULL,
    PRIMARY KEY (member_id, month)
  )`,
  `CREATE TABLE IF NOT EXISTS vol_slots (
    slot_key TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vol_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    text TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vol_writes (
    member_id TEXT NOT NULL,
    at TEXT NOT NULL
  )`,
  // Sprint 3: volunteers can sign in on the website by typing their name.
  // These sessions can only send away dates (no names of others, no slot changes).
  `CREATE TABLE IF NOT EXISTS vol_name_sessions (
    token_hash TEXT PRIMARY KEY,
    member_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS vol_name_tries (
    ip TEXT NOT NULL,
    at TEXT NOT NULL
  )`,
  // Sprint 4: an optional reason for each date a volunteer is not available
  `CREATE TABLE IF NOT EXISTS vol_reasons (
    member_id TEXT NOT NULL,
    date TEXT NOT NULL,
    reason TEXT NOT NULL,
    PRIMARY KEY (member_id, date)
  )`
];
const AHEAD_MONTHS = 3; // this month and the next 2
const NAME_TRIES_PER_15_MIN = 10;

const VOL_SESSION_DAYS = 60;
const WRITES_PER_HOUR = 120;

// Same roles and services as the page (public/index.html)
const ROLES = [
  // The 5 duty areas from our Gate 1 interview
  { id: 'lit', name: 'Liturgist', slots: 1 },
  { id: 'pt', name: 'Praise team', slots: 1 },
  { id: 'sr', name: 'Scripture reader', slots: 1 },
  { id: 'us', name: 'Usher', slots: 1 },
  { id: 'av', name: 'AV booth', slots: 1 }
];
// Older data used 7 roles
const OLD_ROLE = { wl: 'pt', pia: 'pt', pa: 'av', pc: 'av' };
function fixMemberRoles(state) {
  if (!state) return state;
  (state.members || []).forEach(function (m) {
    const out = [];
    (m.roles || []).forEach(function (r) { const n = OLD_ROLE[r] || r; if (out.indexOf(n) === -1) out.push(n); });
    m.roles = out;
  });
  (state.events || []).forEach(function (e) {
    (e.roles || []).forEach(function (x) { x.roleId = OLD_ROLE[x.roleId] || x.roleId; });
  });
  return state;
}
const SERVICES = ['7:30 am', '5:00 pm'];

let ready = false;
async function ensureVolSchema(db) {
  await ensureSchema(db);
  if (ready) return;
  await db.batch(SCHEMA.map(function (sql) { return db.prepare(sql); }));
  ready = true;
}

function nowIso() { return new Date().toISOString(); }

// ---------- roster helpers (kept in step with the page) ----------
function sundaysOf(month) {
  const [y, m] = month.split('-').map(Number);
  const out = [];
  const d = new Date(Date.UTC(y, m - 1, 1));
  while (d.getUTCMonth() === m - 1) {
    if (d.getUTCDay() === 0) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function parseKey(key) {
  const p = String(key).split('|');
  return { date: p[0], service: p[1], roleId: p[2], slot: Number(p[3]) };
}

function eventsOf(month, state) {
  return ((state && state.events) || []).filter(function (e) { return e && typeof e.date === 'string' && e.date.slice(0, 7) === month; });
}

// The two regular services are on Sundays only (Esther, 10 Dec 2026). Other days have only the services and events an admin adds.
function everyDay() { return false; }

// Service days (every day, or Sundays only) plus any event days, in date order
export function datesOf(month, state) {
  const out = everyDay(state) ? allDaysOf(month) : sundaysOf(month);
  eventsOf(month, state).forEach(function (e) { if (out.indexOf(e.date) === -1) out.push(e.date); });
  return out.sort();
}

function isSunday(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay() === 0; }

// The services held on a date: the two Sunday services, plus any events that day
export function servicesOf(date, state) {
  const out = [];
  if (isSunday(date) || everyDay(state)) {
    SERVICES.forEach(function (label, i) {
      out.push({ sid: String(i), label: label + ' service', roles: ROLES.map(function (r) { return { id: r.id, count: r.slots }; }) });
    });
  }
  ((state && state.events) || []).filter(function (e) { return e.date === date; }).forEach(function (e) {
    out.push({
      sid: 'e:' + e.id,
      label: e.name + (e.time ? ' (' + e.time + ')' : ''),
      roles: (e.roles || []).filter(function (x) { return ROLES.some(function (r) { return r.id === x.roleId; }) && x.count > 0; })
        .map(function (x) { return { id: x.roleId, count: Math.min(10, x.count) }; })
    });
  });
  return out;
}

function slotKeysOf(month, state) {
  const keys = [];
  datesOf(month, state).forEach(function (date) {
    servicesOf(date, state).forEach(function (svc) {
      svc.roles.forEach(function (r) {
        for (let i = 0; i < r.count; i++) keys.push(date + '|' + svc.sid + '|' + r.id + '|' + i);
      });
    });
  });
  return keys;
}

function roleName(roleId, slot, count) {
  const r = ROLES.find(function (x) { return x.id === roleId; });
  if (!r) return roleId;
  return (count || r.slots) > 1 ? r.name + ' ' + (slot + 1) : r.name;
}

function serviceLabel(date, service, state) {
  const svc = servicesOf(date, state).find(function (x) { return x.sid === String(service); });
  return svc ? svc.label : 'Service';
}

function prettyDate(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function slotInfo(key, state) {
  const p = parseKey(key);
  const svc = servicesOf(p.date, state).find(function (x) { return x.sid === p.service; });
  const rc = svc && svc.roles.find(function (r) { return r.id === p.roleId; });
  return { date: prettyDate(p.date), svc: svc ? svc.label : 'Service', role: roleName(p.roleId, p.slot, rc ? rc.count : 0), iso: p.date, sid: p.service };
}

function describeSlot(key, state) {
  const i = slotInfo(key, state);
  return i.role + ', ' + i.date + ' (' + i.svc + ')';
}

async function loadAll(db) {
  const row = await db.prepare('SELECT data FROM app_state WHERE id = 1').first().catch(function () { return null; });
  const state = row ? fixMemberRoles(JSON.parse(row.data)) : null;
  const slots = await db.prepare('SELECT slot_key, member_id, kind, at FROM vol_slots').all();
  const away = await db.prepare('SELECT member_id, month, dates, replied_at FROM vol_away').all();
  const reasons = await db.prepare('SELECT member_id, date, reason FROM vol_reasons').all();
  const why = {};
  (reasons.results || []).forEach(function (r) { (why[r.member_id] = why[r.member_id] || {})[r.date] = r.reason; });
  return {
    state: state,
    why: why,
    slots: (slots.results || []),
    away: (away.results || []).map(function (r) {
      const dates = JSON.parse(r.dates);
      const rs = {};
      dates.forEach(function (d) { if (why[r.member_id] && why[r.member_id][d]) rs[d] = why[r.member_id][d]; });
      return { memberId: r.member_id, month: r.month, dates: dates, reasons: rs, repliedAt: r.replied_at };
    })
  };
}

// The coordinator's roster with volunteer changes laid on top.
// "cant": the volunteer gave the slot back -> empty (only while they are still in it)
// "took": a volunteer took an empty slot -> them (only while it is still empty)
export function effectiveCells(cells, slots) {
  const out = Object.assign({}, cells || {});
  slots.forEach(function (s) {
    if (s.kind === 'cant' && out[s.slot_key] === s.member_id) out[s.slot_key] = null;
    if (s.kind === 'took' && !out[s.slot_key]) out[s.slot_key] = s.member_id;
  });
  return out;
}

function isAway(all, memberId, date) {
  const st = all.state;
  const fromCoord = (st.away || []).some(function (a) { return a.memberId === memberId && a.from <= date && date <= a.to; });
  if (fromCoord) return true;
  return all.away.some(function (a) { return a.memberId === memberId && a.dates.indexOf(date) !== -1; });
}

function servesAt(member, service) {
  if (!/^\d+$/.test(String(service))) return true; // events: anyone with the role
  const i = Number(service);
  return !member.services || member.services.length === 0 || member.services.indexOf(i) !== -1;
}

// The roster saved for a month (the shown month is in state.roster, others in state.rosters)
function rosterFor(st, month) {
  if (!st) return null;
  if (st.roster && st.roster.month === month) return st.roster;
  const r = st.rosters && st.rosters[month];
  return r && r.cells ? r : null;
}

// The coordinator's cells that volunteers see: the copy taken at the last Publish.
// Edits after publishing stay a draft until the coordinator taps Publish changes.
// (Months published before this copy existed fall back to the live cells.)
function sharedCells(st, month) {
  const snap = st && st.publishedCells && st.publishedCells[month];
  if (snap && typeof snap === 'object') return snap;
  const r = rosterFor(st, month);
  return r ? r.cells : null;
}

// Volunteer-facing cells of a month: only if that month's roster is published
function publishedCells(all, month) {
  const st = all.state;
  const r = rosterFor(st, month);
  if (!r || !(st.published && st.published[month])) return null;
  return effectiveCells(sharedCells(st, month), all.slots);
}

function activeMonth(all) {
  const st = all.state;
  if (!st || !st.month || !st.roster || st.roster.month !== st.month) return null;
  return st.month;
}

function isPublished(all) {
  const m = activeMonth(all);
  return !!(m && all.state.published && all.state.published[m]);
}

function fitsSlot(all, cells, member, key) {
  if (cells[key]) return false;
  const p = parseKey(key);
  if (member.onBreak) return false;
  if ((member.roles || []).indexOf(p.roleId) === -1) return false;
  if (!servesAt(member, p.service)) return false;
  if (isAway(all, member.id, p.date)) return false;
  // said "can't make it" for something that day
  if (all.slots.some(function (s) { return s.kind === 'cant' && s.member_id === member.id && s.slot_key.indexOf(p.date + '|') === 0; })) return false;
  const keys = Object.keys(cells);
  if (keys.some(function (k) { return k.indexOf(p.date + '|') === 0 && cells[k] === member.id; })) return false;
  const count = keys.filter(function (k) { return cells[k] === member.id; }).length;
  return count < (all.state.cap || 3);
}

async function addLog(db, text) {
  await db.prepare('INSERT INTO vol_log (at, text) VALUES (?, ?)').bind(nowIso(), text).run();
  await db.prepare('DELETE FROM vol_log WHERE id NOT IN (SELECT id FROM vol_log ORDER BY id DESC LIMIT 50)').run();
}

// ---------- sessions ----------
function volCookie(token, maxAge, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return 'vsession=' + token + '; HttpOnly' + secure + '; SameSite=Lax; Path=/; Max-Age=' + maxAge;
}

// Returns { memberId, limited } or null. limited = signed in by name (away dates only).
async function currentVolunteer(request, env) {
  const token = getCookie(request, 'vsession');
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT member_id, expires_at FROM volunteer_sessions WHERE token_hash = ?').bind(hash).first();
  if (row && row.expires_at >= nowIso()) {
    // the link must still be on (a reset link signs everyone out of that member)
    const link = await env.DB.prepare('SELECT member_id FROM volunteer_links WHERE member_id = ?').bind(row.member_id).first();
    if (link) return { memberId: row.member_id, limited: false };
    return null;
  }
  const byName = await env.DB.prepare('SELECT member_id, expires_at FROM vol_name_sessions WHERE token_hash = ?').bind(hash).first();
  if (byName && byName.expires_at >= nowIso()) return { memberId: byName.member_id, limited: true };
  return null;
}

function normName(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Volunteer types their name. Full name, or first name if only one member has it.
async function signInByName(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const since = new Date(Date.now() - 15 * 60000).toISOString();
  const tries = await env.DB.prepare('SELECT COUNT(*) AS n FROM vol_name_tries WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (tries && tries.n >= NAME_TRIES_PER_15_MIN) {
    return json({ error: 'slow_down', message: 'Too many tries. Please wait 15 minutes, or ask your coordinator.' }, 429);
  }
  await env.DB.prepare('INSERT INTO vol_name_tries (ip, at) VALUES (?, ?)').bind(ip, nowIso()).run();
  await env.DB.prepare('DELETE FROM vol_name_tries WHERE at < ?').bind(since).run();

  const body = await readJson(request);
  const typed = normName(body && typeof body.name === 'string' ? body.name.slice(0, 80) : '');
  if (typed.length < 2) return json({ error: 'bad_name', message: 'Please type your name.' }, 400);
  const all = await loadAll(env.DB);
  const members = (all.state && all.state.members) || [];
  let found = members.filter(function (m) { return normName(m.name) === typed; });
  if (found.length === 0 && typed.indexOf(' ') === -1) {
    found = members.filter(function (m) { return normName(m.name).split(' ')[0] === typed; });
  }
  if (found.length > 1) return json({ error: 'many', message: 'More than one person has that name. Please type your full name.' }, 409);
  if (found.length === 0) return json({ error: 'not_found', message: 'We could not find that name. Type it the way the coordinator saved it, or ask your coordinator.' }, 404);

  const session = toHex(randomBytes(32));
  const now = new Date();
  await env.DB.prepare('INSERT INTO vol_name_sessions (token_hash, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(session), found[0].id, now.toISOString(), new Date(now.getTime() + VOL_SESSION_DAYS * 86400000).toISOString()).run();
  await env.DB.prepare('DELETE FROM vol_name_sessions WHERE expires_at < ?').bind(now.toISOString()).run();
  return json({ ok: true }, 200, { 'set-cookie': volCookie(session, VOL_SESSION_DAYS * 86400, request) });
}

function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 7);
}

function todayMY() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
function monthNowMY() { return todayMY().slice(0, 7); }

// The months a volunteer can update: this month and the next 2
function aheadMonths() {
  const out = [monthNowMY()];
  while (out.length < AHEAD_MONTHS) out.push(nextMonth(out[out.length - 1]));
  return out;
}

function allDaysOf(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= n; d++) out.push(month + '-' + String(d).padStart(2, '0'));
  return out;
}

// What a volunteer sees on their own availability calendar. Only their own information.
function awayMonthsOf(all, memberId) {
  const st = all.state;
  return aheadMonths().map(function (month) {
    const cells = publishedCells(all, month) || {};
    const mine = Object.keys(cells).filter(function (k) { return cells[k] === memberId; });
    const row = all.away.find(function (a) { return a.memberId === memberId && a.month === month; });
    const services = {};
    datesOf(month, st).forEach(function (d) {
      const ev = servicesOf(d, st).filter(function (x) { return x.sid.indexOf('e:') === 0; });
      if (ev.length) services[d] = ev[0].label.replace(/ \(.*\)$/, '');
      else if (isSunday(d)) services[d] = 'Service';
    });
    const serving = {};
    const servingList = [];
    mine.filter(function (k) { return k.slice(0, 7) === month; }).sort().forEach(function (k) {
      const i = slotInfo(k, st);
      serving[i.iso] = (serving[i.iso] ? serving[i.iso] + ', ' : '') + i.role + ' (' + i.svc + ')';
      servingList.push({ date: i.iso, svc: i.svc, role: i.role });
    });
    return {
      month: month,
      away: row ? row.dates : [],
      reasons: row ? row.reasons : {},
      repliedAt: row ? row.repliedAt : null,
      coordAway: allDaysOf(month).filter(function (d) {
        return (st.away || []).some(function (a) { return a.memberId === memberId && a.from <= d && d <= a.to; });
      }),
      services: services,
      serving: serving,
      servingList: servingList,
      published: !!(st.published && st.published[month])
    };
  });
}

// Is this member on the published roster that day? Returns the duty words, or ''.
function rosteredOn(all, memberId, date) {
  const cells = publishedCells(all, date.slice(0, 7));
  if (!cells) return '';
  const keys = Object.keys(cells).filter(function (k) { return k.indexOf(date + '|') === 0 && cells[k] === memberId; });
  return keys.map(function (k) { const i = slotInfo(k, all.state); return i.role + ', ' + i.svc; }).join('; ');
}

// Volunteer taps one date: not available (with optional reason) or available again
async function volDay(request, env, memberId) {
  const body = await readJson(request);
  const all = await loadAll(env.DB);
  const st = all.state;
  const member = st && (st.members || []).find(function (m) { return m.id === memberId; });
  if (!member) return json({ error: 'no_member' }, 404);
  const date = body && typeof body.date === 'string' ? body.date : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00Z'))) return json({ error: 'bad_date' }, 400);
  const month = date.slice(0, 7);
  if (aheadMonths().indexOf(month) === -1) return json({ error: 'wrong_month', message: 'You can update this month and the next 2 months only.' }, 409);
  const away = !!body.away;
  const reason = typeof body.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (away && date < todayMY()) return json({ error: 'past', message: 'That day has already passed.' }, 409);

  const row = all.away.find(function (a) { return a.memberId === memberId && a.month === month; });
  const before = row ? row.dates.slice() : [];
  const wasAway = before.indexOf(date) !== -1;
  const dates = away ? (wasAway ? before : before.concat([date]).sort()) : before.filter(function (d) { return d !== date; });
  const now = nowIso();
  await env.DB.prepare(
    'INSERT INTO vol_away (member_id, month, dates, replied_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(member_id, month) DO UPDATE SET dates = excluded.dates, replied_at = excluded.replied_at'
  ).bind(memberId, month, JSON.stringify(dates), now).run();
  const oldReason = (all.why[memberId] && all.why[memberId][date]) || '';
  if (away && reason) {
    await env.DB.prepare('INSERT INTO vol_reasons (member_id, date, reason) VALUES (?, ?, ?) ON CONFLICT(member_id, date) DO UPDATE SET reason = excluded.reason')
      .bind(memberId, date, reason).run();
  } else {
    await env.DB.prepare('DELETE FROM vol_reasons WHERE member_id = ? AND date = ?').bind(memberId, date).run();
  }

  const day = prettyDate(date);
  const duty = away ? rosteredOn(all, memberId, date) : '';
  if (away && !wasAway) {
    await addLog(env.DB, (duty ? '⚠ ' : '') + member.name + ' is not available on ' + day + (reason ? ' (' + reason + ')' : '') + '.' +
      (duty ? ' They are on the roster that day: ' + duty + '. Please find someone else.' : ''));
  } else if (away && reason !== oldReason) {
    await addLog(env.DB, member.name + ' updated the reason for ' + day + ': ' + (reason || 'no reason') + '.');
  } else if (!away && wasAway) {
    await addLog(env.DB, member.name + ' is available again on ' + day + '.');
  }
  return json({ ok: true, savedAt: now, rostered: !!duty });
}

async function tooManyWrites(db, memberId) {
  const since = new Date(Date.now() - 3600000).toISOString();
  const r = await db.prepare('SELECT COUNT(*) AS n FROM vol_writes WHERE member_id = ? AND at > ?').bind(memberId, since).first();
  if (r && r.n >= WRITES_PER_HOUR) return true;
  await db.prepare('INSERT INTO vol_writes (member_id, at) VALUES (?, ?)').bind(memberId, nowIso()).run();
  await db.prepare('DELETE FROM vol_writes WHERE at < ?').bind(since).run();
  return false;
}

// ---------- coordinator routes ----------
async function coordSummary(env) {
  const all = await loadAll(env.DB);
  const links = await env.DB.prepare('SELECT member_id, created_at, last_used_at FROM volunteer_links').all();
  const log = await env.DB.prepare('SELECT at, text FROM vol_log ORDER BY id DESC LIMIT 15').all();
  return json({
    links: (links.results || []).map(function (r) { return { memberId: r.member_id, createdAt: r.created_at, lastUsedAt: r.last_used_at }; }),
    away: all.away,
    slots: all.slots.map(function (s) { return { slotKey: s.slot_key, memberId: s.member_id, kind: s.kind, at: s.at }; }),
    log: (log.results || [])
  });
}

async function makeLink(request, env, user) {
  const body = await readJson(request);
  const memberId = body && typeof body.memberId === 'string' ? body.memberId.slice(0, 40) : '';
  const all = await loadAll(env.DB);
  const member = all.state && (all.state.members || []).find(function (m) { return m.id === memberId; });
  if (!member) return json({ error: 'no_member', message: 'That member was not found. Save your changes and try again.' }, 404);
  const token = toHex(randomBytes(32));
  const hash = await sha256Hex(token);
  await env.DB.prepare(
    'INSERT INTO volunteer_links (member_id, token_hash, created_by, created_at, last_used_at) VALUES (?, ?, ?, ?, NULL) ' +
    'ON CONFLICT(member_id) DO UPDATE SET token_hash = excluded.token_hash, created_by = excluded.created_by, created_at = excluded.created_at, last_used_at = NULL'
  ).bind(memberId, hash, user.id, nowIso()).run();
  // a new link signs the old phone out
  await env.DB.prepare('DELETE FROM volunteer_sessions WHERE member_id = ?').bind(memberId).run();
  return json({ memberId: memberId, token: token });
}

async function dropLink(env, memberId) {
  await env.DB.prepare('DELETE FROM volunteer_links WHERE member_id = ?').bind(memberId).run();
  await env.DB.prepare('DELETE FROM volunteer_sessions WHERE member_id = ?').bind(memberId).run();
  return json({ ok: true });
}

async function resetMonth(request, env) {
  const body = await readJson(request);
  const month = body && /^\d{4}-\d{2}$/.test(body.month || '') ? body.month : null;
  if (!month) return json({ error: 'bad_request' }, 400);
  await env.DB.prepare('DELETE FROM vol_slots WHERE slot_key LIKE ?').bind(month + '-%').run();
  return json({ ok: true });
}

async function clearSlot(request, env) {
  const body = await readJson(request);
  const key = body && typeof body.slotKey === 'string' ? body.slotKey.slice(0, 80) : '';
  if (!key) return json({ error: 'bad_request' }, 400);
  await env.DB.prepare('DELETE FROM vol_slots WHERE slot_key = ?').bind(key).run();
  return json({ ok: true });
}

// ---------- volunteer routes ----------
async function startVolSession(request, env) {
  const body = await readJson(request);
  const token = body && typeof body.token === 'string' ? body.token.trim() : '';
  if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: 'bad_link', message: 'This link does not work. Ask your coordinator for a new one.' }, 400);
  const hash = await sha256Hex(token);
  const link = await env.DB.prepare('SELECT member_id FROM volunteer_links WHERE token_hash = ?').bind(hash).first();
  if (!link) return json({ error: 'bad_link', message: 'This link no longer works. Ask your coordinator for a new one.' }, 404);
  const session = toHex(randomBytes(32));
  const now = new Date();
  await env.DB.prepare('INSERT INTO volunteer_sessions (token_hash, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(session), link.member_id, now.toISOString(), new Date(now.getTime() + VOL_SESSION_DAYS * 86400000).toISOString()).run();
  await env.DB.prepare('UPDATE volunteer_links SET last_used_at = ? WHERE member_id = ?').bind(now.toISOString(), link.member_id).run();
  return json({ ok: true }, 200, { 'set-cookie': volCookie(session, VOL_SESSION_DAYS * 86400, request) });
}

async function volMe(env, memberId, limited) {
  const all = await loadAll(env.DB);
  const st = all.state;
  const member = st && (st.members || []).find(function (m) { return m.id === memberId; });
  if (!member) return json({ error: 'no_member', message: 'You are no longer on the member list. Ask your coordinator.' }, 404);

  const month = st.month;
  const published = isPublished(all);
  const awayRow = all.away.find(function (a) { return a.memberId === memberId && a.month === month; });
  const coordAway = datesOf(month, st).filter(function (d) {
    return (st.away || []).some(function (a) { return a.memberId === memberId && a.from <= d && d <= a.to; });
  });

  const out = {
    member: { id: member.id, name: member.name, roles: member.roles || [] },
    month: month,
    cap: st.cap || 3,
    dates: datesOf(month, st),
    info: {},
    published: published,
    reply: awayRow ? { dates: awayRow.dates, repliedAt: awayRow.repliedAt } : null,
    coordAway: coordAway,
    mine: [],
    open: [],
    otherOpen: [],
    roster: null,
    limited: !!limited,
    awayMonths: awayMonthsOf(all, memberId)
  };

  if (published && !limited) {
    const cells = effectiveCells(sharedCells(st, month), all.slots);
    const names = {};
    (st.members || []).forEach(function (m) { names[m.id] = m.name; });
    const keys = slotKeysOf(month, st);
    out.mine = keys.filter(function (k) { return cells[k] === memberId; }).map(function (k) {
      const s = all.slots.find(function (x) { return x.slot_key === k && x.member_id === memberId; });
      return { slotKey: k, confirmed: !!(s && (s.kind === 'ok' || s.kind === 'took')) };
    });
    keys.filter(function (k) { return !cells[k]; }).forEach(function (k) {
      (fitsSlot(all, cells, member, k) ? out.open : out.otherOpen).push(k);
    });
    out.roster = keys.map(function (k) { return { slotKey: k, name: cells[k] ? (names[cells[k]] || '') : null, me: cells[k] === memberId }; });
    keys.forEach(function (k) { out.info[k] = slotInfo(k, st); });
  }
  return json(out);
}

async function volAway(request, env, memberId, limited) {
  const body = await readJson(request);
  const all = await loadAll(env.DB);
  const st = all.state;
  const member = st && (st.members || []).find(function (m) { return m.id === memberId; });
  if (!member) return json({ error: 'no_member' }, 404);
  const month = body && body.month;
  if (aheadMonths().indexOf(month) === -1 && month !== st.month) return json({ error: 'wrong_month', message: 'The month has changed. Reload the page.' }, 409);
  const rosterOut = month === st.month && isPublished(all);
  const allowed = allDaysOf(month);
  const dates = Array.isArray(body.dates) ? body.dates.filter(function (d, i, a) { return allowed.indexOf(d) !== -1 && a.indexOf(d) === i; }) : [];
  await env.DB.prepare(
    'INSERT INTO vol_away (member_id, month, dates, replied_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(member_id, month) DO UPDATE SET dates = excluded.dates, replied_at = excluded.replied_at'
  ).bind(memberId, month, JSON.stringify(dates), nowIso()).run();
  await addLog(env.DB, member.name + ' replied: ' + (dates.length ? 'away ' + dates.map(prettyDate).join(', ') : 'free on every date in ' + new Date(month + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })) + '.' +
    (rosterOut && dates.length ? ' The roster is already out, so please check it.' : ''));
  return json({ ok: true });
}

async function volSlotAction(request, env, memberId, action) {
  const body = await readJson(request);
  const key = body && typeof body.slotKey === 'string' ? body.slotKey.slice(0, 80) : '';
  const all = await loadAll(env.DB);
  const st = all.state;
  const member = st && (st.members || []).find(function (m) { return m.id === memberId; });
  if (!member) return json({ error: 'no_member' }, 404);
  if (!isPublished(all)) return json({ error: 'not_published', message: 'The roster is not out yet.' }, 409);
  if (slotKeysOf(st.month, st).indexOf(key) === -1) return json({ error: 'bad_slot' }, 400);
  const cells = effectiveCells(sharedCells(st, st.month), all.slots);
  const now = nowIso();
  const put = function (kind) {
    return env.DB.prepare(
      'INSERT INTO vol_slots (slot_key, member_id, kind, at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(slot_key) DO UPDATE SET member_id = excluded.member_id, kind = excluded.kind, at = excluded.at'
    ).bind(key, memberId, kind, now).run();
  };

  if (action === 'confirm') {
    if (cells[key] !== memberId) return json({ error: 'not_yours', message: 'That slot is no longer yours. Reload the page.' }, 409);
    const existing = all.slots.find(function (s) { return s.slot_key === key; });
    if (!(existing && existing.kind === 'took' && existing.member_id === memberId)) await put('ok');
    await addLog(env.DB, member.name + ' confirmed ' + describeSlot(key, st) + '.');
    return json({ ok: true });
  }
  if (action === 'cant') {
    if (cells[key] !== memberId) return json({ error: 'not_yours', message: 'That slot is no longer yours. Reload the page.' }, 409);
    const existing = all.slots.find(function (s) { return s.slot_key === key; });
    if (existing && existing.kind === 'took' && existing.member_id === memberId && sharedCells(st, st.month)[key] !== memberId) {
      await env.DB.prepare('DELETE FROM vol_slots WHERE slot_key = ?').bind(key).run(); // give back a slot they took
    } else {
      await put('cant');
    }
    await addLog(env.DB, member.name + ' can\'t make ' + describeSlot(key, st) + '. The slot is now open.');
    return json({ ok: true });
  }
  if (action === 'take') {
    if (!fitsSlot(all, cells, member, key)) return json({ error: 'cannot_take', message: 'Someone else may have taken it, or it no longer fits you. Reload the page.' }, 409);
    const before = all.slots.find(function (s) { return s.slot_key === key && s.kind === 'cant'; });
    await put('took');
    let who = '';
    if (before) {
      const prev = (st.members || []).find(function (m) { return m.id === before.member_id; });
      if (prev) who = ' for ' + prev.name.split(' ')[0];
    }
    await addLog(env.DB, member.name + ' took ' + describeSlot(key, st) + who + '.');
    return json({ ok: true });
  }
  return json({ error: 'not_found' }, 404);
}

// Public calendar: anyone can see which days have services and how full they are. No names.
async function publicCalendar(env, url) {
  const all = await loadAll(env.DB);
  let st = all.state;
  // No roster set up yet: still show the calendar (this month in Malaysia time, Sundays only)
  const thisMonth = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7);
  const want = url.searchParams.get('month');
  const month = want && /^\d{4}-\d{2}$/.test(want) ? want : ((st && st.month) || thisMonth);
  if (!st) st = { events: [] };
  const pc = publishedCells(all, month);
  const published = !!pc;
  const cells = pc || {};
  const days = datesOf(month, st).map(function (date) {
    const services = servicesOf(date, st).map(function (svc) {
      let total = 0; let filled = 0;
      const roles = svc.roles.map(function (r) {
        let f = 0;
        for (let i = 0; i < r.count; i++) { total++; if (cells[date + '|' + svc.sid + '|' + r.id + '|' + i]) { filled++; f++; } }
        const def = ROLES.find(function (x) { return x.id === r.id; });
        return { name: def ? def.name : r.id, total: r.count, filled: published ? f : null };
      });
      return { label: svc.label, total: total, filled: published ? filled : null, roles: roles };
    });
    return { date: date, sunday: isSunday(date), services: services };
  });
  return json({ month: month, planningMonth: st.month || month, published: published, days: days });
}

// Volunteer marks several days at once, e.g. a holiday from 20 to 27 Dec
async function volRange(request, env, memberId) {
  const body = await readJson(request);
  const all = await loadAll(env.DB);
  const st = all.state;
  const member = st && (st.members || []).find(function (m) { return m.id === memberId; });
  if (!member) return json({ error: 'no_member' }, 404);
  const ok = function (d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d + 'T00:00:00Z')); };
  if (!body || !ok(body.from) || !ok(body.to)) return json({ error: 'bad_date', message: 'Choose a start and an end date.' }, 400);
  let from = body.from; let to = body.to;
  if (to < from) { const t = from; from = to; to = t; }
  const today = todayMY();
  if (from < today) from = today;
  const months = aheadMonths();
  const last = allDaysOf(months[months.length - 1]).pop();
  if (to > last) to = last;
  if (from > to) return json({ error: 'bad_date', message: 'Choose dates from today until the end of ' + months[months.length - 1] + '.' }, 400);
  const reason = typeof body.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  const days = [];
  const d = new Date(from + 'T00:00:00Z');
  while (d.toISOString().slice(0, 10) <= to) { days.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  if (days.length > 93) return json({ error: 'bad_date', message: 'Choose up to 3 months at a time.' }, 400);
  const now = nowIso();
  const byMonth = {};
  days.forEach(function (x) { (byMonth[x.slice(0, 7)] = byMonth[x.slice(0, 7)] || []).push(x); });
  const stmts = [];
  Object.keys(byMonth).forEach(function (month) {
    const row = all.away.find(function (a) { return a.memberId === memberId && a.month === month; });
    const set = (row ? row.dates : []).slice();
    byMonth[month].forEach(function (x) { if (set.indexOf(x) === -1) set.push(x); });
    set.sort();
    stmts.push(env.DB.prepare(
      'INSERT INTO vol_away (member_id, month, dates, replied_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(member_id, month) DO UPDATE SET dates = excluded.dates, replied_at = excluded.replied_at'
    ).bind(memberId, month, JSON.stringify(set), now));
  });
  days.forEach(function (x) {
    if (reason) stmts.push(env.DB.prepare('INSERT INTO vol_reasons (member_id, date, reason) VALUES (?, ?, ?) ON CONFLICT(member_id, date) DO UPDATE SET reason = excluded.reason').bind(memberId, x, reason));
  });
  await env.DB.batch(stmts);
  const duties = days.map(function (x) { const w = rosteredOn(all, memberId, x); return w ? prettyDate(x) + ' (' + w + ')' : ''; }).filter(Boolean);
  await addLog(env.DB, (duties.length ? '⚠ ' : '') + member.name + ' is not available from ' + prettyDate(days[0]) + ' to ' + prettyDate(days[days.length - 1]) +
    (reason ? ' (' + reason + ')' : '') + '.' + (duties.length ? ' They are on the roster: ' + duties.join('; ') + '. Please find someone else.' : ''));
  return json({ ok: true, savedAt: now, days: days.length, rostered: duties.length > 0 });
}

export async function handleVolunteerRoutes(request, env, path) {
  if (path === '/api/public/calendar' && request.method === 'GET') {
    await ensureVolSchema(env.DB);
    return publicCalendar(env, new URL(request.url));
  }
  if (!path.startsWith('/api/vol/') && !path.startsWith('/api/v/')) return null;
  await ensureVolSchema(env.DB);
  const write = request.method !== 'GET';
  if (write && !sameOrigin(request)) return json({ error: 'bad_origin' }, 403);

  if (path.startsWith('/api/vol/')) {
    const g = await requireActive(request, env);
    if (g.response) return g.response;
    if (path === '/api/vol/summary' && request.method === 'GET') return coordSummary(env);
    if (path === '/api/vol/links' && request.method === 'POST') return makeLink(request, env, g.user);
    const m = path.match(/^\/api\/vol\/links\/([A-Za-z0-9_-]{1,40})$/);
    if (m && request.method === 'DELETE') return dropLink(env, m[1]);
    if (path === '/api/vol/reset' && request.method === 'POST') return resetMonth(request, env);
    if (path === '/api/vol/clear' && request.method === 'POST') return clearSlot(request, env);
    return json({ error: 'not_found' }, 404);
  }

  if (path === '/api/v/session' && request.method === 'POST') return startVolSession(request, env);
  if (path === '/api/v/signin-name' && request.method === 'POST') return signInByName(request, env);
  if (path === '/api/v/logout' && request.method === 'POST') {
    const token = getCookie(request, 'vsession');
    if (token) {
      const h = await sha256Hex(token);
      await env.DB.prepare('DELETE FROM volunteer_sessions WHERE token_hash = ?').bind(h).run();
      await env.DB.prepare('DELETE FROM vol_name_sessions WHERE token_hash = ?').bind(h).run();
    }
    return json({ ok: true }, 200, { 'set-cookie': volCookie('', 0, request) });
  }

  const who = await currentVolunteer(request, env);
  if (!who) return json({ error: 'not_signed_in', message: 'Please sign in again.' }, 401);
  const memberId = who.memberId;
  if (path === '/api/v/me' && request.method === 'GET') return volMe(env, memberId, who.limited);
  if (write && await tooManyWrites(env.DB, memberId)) {
    return json({ error: 'slow_down', message: 'Too many changes in a short time. Please wait a while and try again.' }, 429);
  }
  if (path === '/api/v/away' && request.method === 'POST') return volAway(request, env, memberId, who.limited);
  if (path === '/api/v/day' && request.method === 'POST') return volDay(request, env, memberId);
  if (path === '/api/v/range' && request.method === 'POST') return volRange(request, env, memberId);
  if (who.limited) return json({ error: 'limited', message: 'Open the personal link from your coordinator to confirm or swap dates.' }, 403);
  if (path === '/api/v/confirm' && request.method === 'POST') return volSlotAction(request, env, memberId, 'confirm');
  if (path === '/api/v/cant' && request.method === 'POST') return volSlotAction(request, env, memberId, 'cant');
  if (path === '/api/v/take' && request.method === 'POST') return volSlotAction(request, env, memberId, 'take');
  return json({ error: 'not_found' }, 404);
}
