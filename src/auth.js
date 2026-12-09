import { mailReady, sendMail } from './mail.js';

// Church Scheduling System - coordinator accounts
// Sign up, log in, log out, profile, admin approval and an activity log.
// Uses only Workers built-ins: Web Crypto (PBKDF2, SHA-256, random bytes) and D1.

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS coordinators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    church_role TEXT NOT NULL,
    services TEXT NOT NULL DEFAULT '[]',
    pw_hash TEXT NOT NULL,
    pw_salt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    is_admin INTEGER NOT NULL DEFAULT 0,
    must_change_pw INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    coordinator_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    coordinator_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    email TEXT NOT NULL,
    attempted_at TEXT NOT NULL
  )`,
  // Forgot password: one-time links sent by email (only the hash is kept)
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    coordinator_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS reset_requests (
    ip TEXT NOT NULL,
    at TEXT NOT NULL
  )`
];
const RESET_MINUTES = 30;
const RESET_REQUESTS_PER_HOUR = 5;

const SESSION_DAYS = 14;
const PBKDF2_ITERATIONS = 100000;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

let schemaReady = false;

export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map(function (sql) { return db.prepare(sql); }));
  // New coordinators no longer wait for approval: let in anyone who was still waiting
  await db.prepare("UPDATE coordinators SET status = 'active' WHERE status = 'pending'").run();
  schemaReady = true;
}

export function json(body, status = 200, extraHeaders) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  if (extraHeaders) for (const [k, v] of Object.entries(extraHeaders)) headers.append(k, v);
  return new Response(JSON.stringify(body), { status, headers });
}

function nowIso() { return new Date().toISOString(); }

// ---------- crypto helpers ----------
function toB64(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s);
}
function fromB64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function randomBytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }
function toHex(bytes) { return [...new Uint8Array(bytes)].map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }

async function hashPassword(password, saltBytes) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PBKDF2_ITERATIONS }, key, 256);
  return toB64(bits);
}

function sameString(a, b) {
  // constant-time compare for equal-length strings
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256Hex(text) {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

function tempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(10);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += chars.charAt(bytes[i] % chars.length);
  return out;
}

// ---------- request helpers ----------
function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

function sessionCookie(token, maxAge, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return 'session=' + token + '; HttpOnly' + secure + '; SameSite=Lax; Path=/; Max-Age=' + maxAge;
}

// Reject cross-site form posts: a write must come from this app's own page.
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true; // same-origin fetch from some browsers omits it on same-site requests
  return origin === new URL(request.url).origin;
}

async function readJson(request) {
  try { return await request.json(); } catch (err) { return null; }
}

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cleanServices(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  if (value.includes(0)) out.push(0);
  if (value.includes(1)) out.push(1);
  return out;
}

function publicProfile(row) {
  if (!row) return null;
  let services = [];
  try { services = JSON.parse(row.services || '[]'); } catch (err) { services = []; }
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    churchRole: row.church_role,
    services: services,
    status: row.status,
    isAdmin: row.status === 'active',
    mustChangePassword: !!row.must_change_pw,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at || null
  };
}

async function log(db, coordinatorId, action, detail) {
  await db.prepare('INSERT INTO activity_log (coordinator_id, action, detail, created_at) VALUES (?, ?, ?, ?)')
    .bind(coordinatorId || null, action, detail || null, nowIso()).run();
}

async function startSession(db, coordinatorId, request) {
  const token = toHex(randomBytes(32));
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
  await db.prepare('INSERT INTO sessions (token_hash, coordinator_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), coordinatorId, now.toISOString(), expires.toISOString()).run();
  return sessionCookie(token, SESSION_DAYS * 86400, request);
}

// Returns the signed-in coordinator row, or null.
export async function currentCoordinator(request, env) {
  const token = getCookie(request, 'session');
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  await ensureSchema(env.DB);
  const row = await env.DB.prepare(
    'SELECT c.* FROM sessions s JOIN coordinators c ON c.id = s.coordinator_id WHERE s.token_hash = ? AND s.expires_at > ?'
  ).bind(await sha256Hex(token), nowIso()).first();
  return row || null;
}

// Guard for routes that need an approved coordinator. Returns {user} or {response}.
export async function requireActive(request, env, opts) {
  const user = await currentCoordinator(request, env);
  if (!user) return { response: json({ error: 'not_signed_in' }, 401) };
  if (user.status === 'pending') return { response: json({ error: 'pending' }, 403) };
  if (user.status !== 'active') return { response: json({ error: 'disabled' }, 403) };
  if (user.must_change_pw && !(opts && opts.allowMustChange)) return { response: json({ error: 'must_change_password' }, 403) };
  // Every active coordinator has the same rights (no Admin-only pages).
  return { user };
}

// ---------- endpoints ----------
async function signup(request, env) {
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_json' }, 400);
  const email = cleanText(body.email, 120).toLowerCase();
  const fullName = cleanText(body.fullName, 80);
  const phone = cleanText(body.phone, 20);
  const churchRole = cleanText(body.churchRole, 40);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!fullName) return json({ error: 'invalid', message: 'Please type your full name.' }, 400);
  if (!email || email.indexOf('@') < 1) return json({ error: 'invalid', message: 'Please type a valid email address.' }, 400);
  if (!phone) return json({ error: 'invalid', message: 'Please type your phone number.' }, 400);
  if (!churchRole) return json({ error: 'invalid', message: 'Please type your role in church.' }, 400);
  if (password.length < 8) return json({ error: 'invalid', message: 'Password must be at least 8 characters.' }, 400);
  if (password.length > 200) return json({ error: 'invalid', message: 'Password is too long.' }, 400);

  await ensureSchema(env.DB);
  const exists = await env.DB.prepare('SELECT id FROM coordinators WHERE email = ?').bind(email).first();
  if (exists) return json({ error: 'email_taken', message: 'An account with this email already exists. Log in instead.' }, 409);

  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  const now = nowIso();
  // The very first account becomes an active Admin. The check and insert happen in one statement.
  const result = await env.DB.prepare(
    `INSERT INTO coordinators (email, full_name, phone, church_role, services, pw_hash, pw_salt, status, is_admin, created_at, last_login_at)
     SELECT ?, ?, ?, ?, ?, ?, ?,
       'active',
       CASE WHEN (SELECT COUNT(*) FROM coordinators) = 0 THEN 1 ELSE 0 END,
       ?, ?`
  ).bind(email, fullName, phone, churchRole, JSON.stringify(cleanServices(body.services)), hash, toB64(salt), now, now).run();

  const id = result.meta.last_row_id;
  const row = await env.DB.prepare('SELECT * FROM coordinators WHERE id = ?').bind(id).first();
  await log(env.DB, id, 'signup', row.is_admin ? 'First account, made Admin' : 'New coordinator');
  const cookie = await startSession(env.DB, id, request);
  return json({ user: publicProfile(row) }, 201, { 'set-cookie': cookie });
}

async function login(request, env) {
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_json' }, 400);
  const email = cleanText(body.email, 120).toLowerCase();
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  await ensureSchema(env.DB);

  const since = new Date(Date.now() - LOCK_MINUTES * 60000).toISOString();
  const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND attempted_at > ?').bind(email, since).first();
  if (fails && fails.n >= MAX_FAILS) {
    return json({ error: 'locked', message: 'Too many tries. Wait 15 minutes, then try again.' }, 429);
  }

  const row = email ? await env.DB.prepare('SELECT * FROM coordinators WHERE email = ?').bind(email).first() : null;
  let ok = false;
  if (row) {
    ok = sameString(await hashPassword(password, fromB64(row.pw_salt)), row.pw_hash);
  } else {
    await hashPassword(password, randomBytes(16)); // same work either way
  }
  if (!ok) {
    await env.DB.prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)').bind(email, nowIso()).run();
    return json({ error: 'wrong', message: 'Email or password is wrong.' }, 401);
  }
  if (row.status === 'disabled') {
    return json({ error: 'disabled', message: 'Your account is turned off. Ask an admin to turn it back on.' }, 403);
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email),
    env.DB.prepare('UPDATE coordinators SET last_login_at = ? WHERE id = ?').bind(nowIso(), row.id),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso())
  ]);
  await log(env.DB, row.id, 'login', null);
  const cookie = await startSession(env.DB, row.id, request);
  return json({ user: publicProfile(row) }, 200, { 'set-cookie': cookie });
}

async function logout(request, env) {
  const token = getCookie(request, 'session');
  if (token && /^[0-9a-f]{64}$/.test(token)) {
    await ensureSchema(env.DB);
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0, request) });
}

async function me(request, env) {
  const user = await currentCoordinator(request, env);
  if (!user) return json({ error: 'not_signed_in' }, 401);
  return json({ user: publicProfile(user) });
}

async function updateProfile(request, env) {
  const g = await requireActive(request, env);
  if (g.response) return g.response;
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_json' }, 400);
  const fullName = cleanText(body.fullName, 80);
  const phone = cleanText(body.phone, 20);
  const churchRole = cleanText(body.churchRole, 40);
  if (!fullName || !phone || !churchRole) return json({ error: 'invalid', message: 'Name, phone and church role are needed.' }, 400);
  await env.DB.prepare('UPDATE coordinators SET full_name = ?, phone = ?, church_role = ?, services = ? WHERE id = ?')
    .bind(fullName, phone, churchRole, JSON.stringify(cleanServices(body.services)), g.user.id).run();
  await log(env.DB, g.user.id, 'profile_edit', null);
  const row = await env.DB.prepare('SELECT * FROM coordinators WHERE id = ?').bind(g.user.id).first();
  return json({ user: publicProfile(row) });
}

// Wrong current-password tries count toward the same lock as log in (5 tries, then 15 minutes)
async function currentPwLocked(env, email) {
  const since = new Date(Date.now() - LOCK_MINUTES * 60000).toISOString();
  const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND attempted_at > ?').bind(email, since).first();
  return !!(fails && fails.n >= MAX_FAILS);
}
const LOCKED_MSG = 'Too many wrong tries. Wait 15 minutes, or tap Email me a reset link.';

// Check the current password as soon as it is typed (My profile > Change password)
async function checkCurrentPassword(request, env) {
  const g = await requireActive(request, env, { allowMustChange: true });
  if (g.response) return g.response;
  if (await currentPwLocked(env, g.user.email)) return json({ ok: false, error: 'locked', message: LOCKED_MSG }, 429);
  const body = await readJson(request);
  const current = body && typeof body.currentPassword === 'string' ? body.currentPassword.slice(0, 200) : '';
  const ok = !!current && sameString(await hashPassword(current, fromB64(g.user.pw_salt)), g.user.pw_hash);
  if (!ok) {
    await env.DB.prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)').bind(g.user.email, nowIso()).run();
    return json({ ok: false, error: 'wrong', message: 'Current password is wrong.' });
  }
  return json({ ok: true });
}

async function changePassword(request, env) {
  const g = await requireActive(request, env, { allowMustChange: true });
  if (g.response) return g.response;
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_json' }, 400);
  const current = typeof body.currentPassword === 'string' ? body.currentPassword.slice(0, 200) : '';
  const next = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (await currentPwLocked(env, g.user.email)) return json({ error: 'locked', message: LOCKED_MSG }, 429);
  const okCurrent = sameString(await hashPassword(current, fromB64(g.user.pw_salt)), g.user.pw_hash);
  if (!okCurrent) {
    await env.DB.prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)').bind(g.user.email, nowIso()).run();
    return json({ error: 'wrong', message: 'Current password is wrong.' }, 400);
  }
  if (next.length < 8 || next.length > 200) return json({ error: 'invalid', message: 'New password must be at least 8 characters.' }, 400);
  if (next === current) return json({ error: 'invalid', message: 'Choose a password different from the old one.' }, 400);
  const salt = randomBytes(16);
  await env.DB.prepare('UPDATE coordinators SET pw_hash = ?, pw_salt = ?, must_change_pw = 0 WHERE id = ?')
    .bind(await hashPassword(next, salt), toB64(salt), g.user.id).run();
  // sign out every other device that was logged in as this coordinator
  const mine = getCookie(request, 'session');
  await env.DB.prepare('DELETE FROM sessions WHERE coordinator_id = ? AND token_hash != ?')
    .bind(g.user.id, mine ? await sha256Hex(mine) : '').run();
  await log(env.DB, g.user.id, 'password_change', null);
  return json({ ok: true });
}

async function listCoordinators(request, env) {
  const g = await requireActive(request, env, { admin: true });
  if (g.response) return g.response;
  const rows = await env.DB.prepare('SELECT * FROM coordinators ORDER BY CASE status WHEN \'pending\' THEN 0 WHEN \'active\' THEN 1 ELSE 2 END, full_name').all();
  return json({ coordinators: rows.results.map(publicProfile) });
}

async function adminAction(request, env, id, action) {
  const g = await requireActive(request, env, { admin: true });
  if (g.response) return g.response;
  const target = await env.DB.prepare('SELECT * FROM coordinators WHERE id = ?').bind(id).first();
  if (!target) return json({ error: 'not_found', message: 'That account no longer exists.' }, 404);
  const admins = await env.DB.prepare("SELECT COUNT(*) AS n FROM coordinators WHERE is_admin = 1 AND status = 'active'").first();
  const lastAdmin = target.is_admin && target.status === 'active' && admins.n <= 1;
  const name = target.full_name;

  if (action === 'approve') {
    if (target.status !== 'pending') return json({ error: 'invalid', message: name + ' is not waiting for approval.' }, 400);
    await env.DB.prepare("UPDATE coordinators SET status = 'active' WHERE id = ?").bind(id).run();
    await log(env.DB, g.user.id, 'approve', name);
  } else if (action === 'disable') {
    if (target.id === g.user.id) return json({ error: 'invalid', message: 'You can\'t turn off your own account.' }, 400);
    await env.DB.batch([
      env.DB.prepare("UPDATE coordinators SET status = 'disabled' WHERE id = ?").bind(id),
      env.DB.prepare('DELETE FROM sessions WHERE coordinator_id = ?').bind(id)
    ]);
    await log(env.DB, g.user.id, 'disable', name);
  } else if (action === 'enable') {
    if (target.status !== 'disabled') return json({ error: 'invalid', message: name + ' is not turned off.' }, 400);
    await env.DB.prepare("UPDATE coordinators SET status = 'active' WHERE id = ?").bind(id).run();
    await log(env.DB, g.user.id, 'enable', name);
  } else if (action === 'admin') {
    const body = await readJson(request);
    const makeAdmin = !!(body && body.isAdmin);
    if (makeAdmin && target.status !== 'active') return json({ error: 'invalid', message: 'Approve ' + name + ' first.' }, 400);
    if (!makeAdmin && lastAdmin) return json({ error: 'last_admin', message: 'You are the only admin. Make someone else admin first.' }, 400);
    await env.DB.prepare('UPDATE coordinators SET is_admin = ? WHERE id = ?').bind(makeAdmin ? 1 : 0, id).run();
    await log(env.DB, g.user.id, makeAdmin ? 'make_admin' : 'remove_admin', name);
  } else if (action === 'reset-password') {
    if (target.id === g.user.id) return json({ error: 'invalid', message: 'Use My profile to change your own password.' }, 400);
    const temp = tempPassword();
    const salt = randomBytes(16);
    await env.DB.batch([
      env.DB.prepare('UPDATE coordinators SET pw_hash = ?, pw_salt = ?, must_change_pw = 1 WHERE id = ?').bind(await hashPassword(temp, salt), toB64(salt), id),
      env.DB.prepare('DELETE FROM sessions WHERE coordinator_id = ?').bind(id),
      env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(target.email)
    ]);
    await log(env.DB, g.user.id, 'reset_pw', name);
    return json({ ok: true, temporaryPassword: temp });
  } else {
    return json({ error: 'not_found' }, 404);
  }
  return json({ ok: true });
}

async function activity(request, env) {
  const g = await requireActive(request, env, { admin: true });
  if (g.response) return g.response;
  const rows = await env.DB.prepare(
    'SELECT a.id, a.action, a.detail, a.created_at, c.full_name FROM activity_log a LEFT JOIN coordinators c ON c.id = a.coordinator_id ORDER BY a.id DESC LIMIT 100'
  ).all();
  return json({ activity: rows.results.map(function (r) { return { id: r.id, action: r.action, detail: r.detail, at: r.created_at, by: r.full_name || null }; }) });
}

// ---------- forgot password (email link) ----------
async function forgotPassword(request, env) {
  await ensureSchema(env.DB);
  if (!mailReady(env)) {
    return json({ error: 'email_off', message: 'Email reset is not set up yet. Ask an admin to reset your password in Coordinators.' }, 503);
  }
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const since = new Date(Date.now() - 3600000).toISOString();
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM reset_requests WHERE ip = ? AND at > ?').bind(ip, since).first();
  if (n && n.n >= RESET_REQUESTS_PER_HOUR) return json({ error: 'slow_down', message: 'Too many requests. Please wait an hour and try again.' }, 429);
  await env.DB.prepare('INSERT INTO reset_requests (ip, at) VALUES (?, ?)').bind(ip, nowIso()).run();
  await env.DB.prepare('DELETE FROM reset_requests WHERE at < ?').bind(since).run();

  const body = await readJson(request);
  const email = cleanText(body && body.email, 120).toLowerCase();
  const done = json({ ok: true, message: 'If that email has an account, we have sent a reset link. Check your inbox and spam folder.' });
  if (!email || email.indexOf('@') < 1) return done;
  const row = await env.DB.prepare('SELECT id, full_name, status FROM coordinators WHERE email = ?').bind(email).first();
  if (!row || row.status === 'disabled') return done; // same answer either way, so emails cannot be guessed

  const token = toHex(randomBytes(32));
  const now = new Date();
  await env.DB.prepare('DELETE FROM password_resets WHERE coordinator_id = ? OR expires_at < ?').bind(row.id, now.toISOString()).run();
  await env.DB.prepare('INSERT INTO password_resets (token_hash, coordinator_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), row.id, now.toISOString(), new Date(now.getTime() + RESET_MINUTES * 60000).toISOString()).run();
  const link = new URL(request.url).origin + '/#reset=' + token;
  try {
    await sendMail(env, email, 'Reset your password - Church Scheduling System',
      'Hi ' + row.full_name.split(' ')[0] + ',\n\n' +
      'Someone asked to reset the password for your Church Scheduling System account.\n\n' +
      'Tap this link to choose a new password. It works for ' + RESET_MINUTES + ' minutes and only once:\n' + link + '\n\n' +
      'If you did not ask for this, you can ignore this email. Your password stays the same.\n\n' +
      'Wesley Methodist Church Sibu · Worship Roster');
  } catch (err) {
    console.error('reset email failed', err);
    return json({ error: 'email_failed', message: 'We could not send the email right now. Please try again later, or ask an admin to reset your password.' }, 502);
  }
  await log(env.DB, row.id, 'reset_requested', null);
  return done;
}

async function resetPassword(request, env) {
  await ensureSchema(env.DB);
  const body = await readJson(request);
  const token = body && typeof body.token === 'string' ? body.token : '';
  const password = body && typeof body.password === 'string' ? body.password : '';
  if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: 'bad_link', message: 'This reset link does not work. Ask for a new one.' }, 400);
  if (password.length < 8) return json({ error: 'invalid', message: 'Password must be at least 8 characters.' }, 400);
  if (password.length > 200) return json({ error: 'invalid', message: 'Password is too long.' }, 400);
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT coordinator_id, expires_at, used_at FROM password_resets WHERE token_hash = ?').bind(hash).first();
  if (!row || row.used_at || row.expires_at < nowIso()) return json({ error: 'bad_link', message: 'This reset link has expired or was already used. Ask for a new one.' }, 400);
  const user = await env.DB.prepare('SELECT id, status FROM coordinators WHERE id = ?').bind(row.coordinator_id).first();
  if (!user || user.status === 'disabled') return json({ error: 'bad_link', message: 'This account is turned off. Ask an admin.' }, 400);
  const salt = randomBytes(16);
  await env.DB.batch([
    env.DB.prepare('UPDATE coordinators SET pw_hash = ?, pw_salt = ?, must_change_pw = 0 WHERE id = ?').bind(await hashPassword(password, salt), toB64(salt), user.id),
    env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').bind(nowIso(), hash),
    env.DB.prepare('DELETE FROM sessions WHERE coordinator_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM login_attempts WHERE email = (SELECT email FROM coordinators WHERE id = ?)').bind(user.id)
  ]);
  await log(env.DB, user.id, 'password_reset', 'by email link');
  const cookie = await startSession(env.DB, user.id, request);
  const fresh = await env.DB.prepare('SELECT * FROM coordinators WHERE id = ?').bind(user.id).first();
  return json({ user: publicProfile(fresh) }, 200, { 'set-cookie': cookie });
}

// Local testing only (DEV_MAIL=1): read the captured emails
async function devOutbox(env) {
  if (env.DEV_MAIL !== '1') return json({ error: 'not_found' }, 404);
  const rows = await env.DB.prepare('SELECT * FROM dev_outbox ORDER BY id DESC LIMIT 5').all().catch(function () { return { results: [] }; });
  return json({ emails: rows.results || [] });
}

// Router for /api/auth/*, /api/profile*, /api/coordinators*, /api/activity. Returns null if not matched.

// Any coordinator: delete members, rosters and away dates (accounts stay). Needs their own password.
const DATA_TABLES = ['app_state', 'volunteer_links', 'volunteer_sessions', 'vol_away', 'vol_slots', 'vol_log',
  'vol_writes', 'vol_name_sessions', 'vol_name_tries', 'vol_reasons'];

async function checkOwnPassword(request, env, g) {
  if (await currentPwLocked(env, g.user.email)) return json({ error: 'locked', message: LOCKED_MSG }, 429);
  const body = await readJson(request);
  const pw = body && typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  const ok = !!pw && sameString(await hashPassword(pw, fromB64(g.user.pw_salt)), g.user.pw_hash);
  if (!ok) {
    await env.DB.prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)').bind(g.user.email, nowIso()).run();
    return json({ error: 'wrong', message: 'Password is wrong. Nothing was deleted.' }, 400);
  }
  return null;
}

async function clearData(request, env) {
  const g = await requireActive(request, env);
  if (g.response) return g.response;
  const bad = await checkOwnPassword(request, env, g);
  if (bad) return bad;
  for (const t of DATA_TABLES) {
    try { await env.DB.prepare('DELETE FROM ' + t).run(); } catch (e) { /* table not created yet */ }
  }
  await log(env.DB, g.user.id, 'clear_data', null);
  return json({ ok: true });
}

// Any coordinator: delete every account and all church data, so the app starts empty.
// Needs their own password. Does not touch the prototype database (PROTO_DB).
const FRESH_TABLES = ['app_state', 'activity_log', 'login_attempts', 'password_resets', 'reset_requests',
  'volunteer_links', 'volunteer_sessions', 'vol_away', 'vol_slots', 'vol_log', 'vol_writes',
  'vol_name_sessions', 'vol_name_tries', 'vol_reasons', 'dev_outbox', 'sessions', 'coordinators'];

async function startFresh(request, env) {
  const g = await requireActive(request, env);
  if (g.response) return g.response;
  const bad = await checkOwnPassword(request, env, g);
  if (bad) return bad;
  for (const t of FRESH_TABLES) {
    try { await env.DB.prepare('DELETE FROM ' + t).run(); } catch (e) { /* table not created yet */ }
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0, request) });
}

export async function handleAuthRoutes(request, env, path) {
  const method = request.method;
  if (method !== 'GET' && !sameOrigin(request)) return json({ error: 'bad_origin' }, 403);

  if (path === '/api/auth/signup' && method === 'POST') return signup(request, env);
  if (path === '/api/auth/login' && method === 'POST') return login(request, env);
  if (path === '/api/auth/logout' && method === 'POST') return logout(request, env);
  if (path === '/api/auth/me' && method === 'GET') return me(request, env);
  if (path === '/api/auth/forgot' && method === 'POST') return forgotPassword(request, env);
  if (path === '/api/auth/reset' && method === 'POST') return resetPassword(request, env);
  if (path === '/api/auth/email-reset' && method === 'GET') return json({ on: mailReady(env) });
  if (path === '/api/dev/outbox' && method === 'GET') return devOutbox(env);
  if (path === '/api/profile' && method === 'PUT') return updateProfile(request, env);
  if (path === '/api/profile/password' && method === 'PUT') return changePassword(request, env);
  if (path === '/api/profile/check-password' && method === 'POST') return checkCurrentPassword(request, env);
  if (path === '/api/coordinators' && method === 'GET') return listCoordinators(request, env);
  if (path === '/api/admin/start-fresh' && method === 'POST') return startFresh(request, env);
  if (path === '/api/admin/clear-data' && method === 'POST') return clearData(request, env);
  if (path === '/api/activity' && method === 'GET') return activity(request, env);

  const m = path.match(/^\/api\/coordinators\/(\d+)\/(approve|disable|enable|admin|reset-password)$/);
  if (m && method === 'POST') return adminAction(request, env, parseInt(m[1], 10), m[2]);
  return null;
}

export { log, publicProfile, getCookie, sha256Hex, randomBytes, toHex, readJson };
