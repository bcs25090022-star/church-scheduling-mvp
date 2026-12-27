// Church Scheduling System - coordinator accounts
// Sign up, log in, log out, profile, admin approval and an activity log.
// Uses only Workers built-ins: Web Crypto (PBKDF2, SHA-256, random bytes) and D1.

import { json, nowIso, getCookie, sameOrigin, readJson } from '../lib/http.js';
import { mailReady, sendMail } from '../mail.js';
import { toB64, fromB64, randomBytes, toHex, sameString, sha256Hex } from '../lib/crypto.js';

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
  // Forgot password with a recovery code: failed tries, for the rate limit (key = 'ip:..' or 'email:..')
  `CREATE TABLE IF NOT EXISTS recovery_attempts (
    k TEXT NOT NULL,
    at TEXT NOT NULL
  )`,
  // Forgot password by email: one-time links (only the hash is kept)
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    coordinator_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  )`
];
const RESET_MINUTES = 30;
const RESET_MAILS_PER_EMAIL = 5;     // per hour
const RESET_MAILS_PER_IP = 10;       // per hour
// Recovery codes: 8 letters/digits (no 0/O, 1/I/L), shown as K7QM-2XPA. Only a hash is kept.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const RECOVERY_FAILS_PER_EMAIL = 5;  // per 15 minutes
const RECOVERY_FAILS_PER_IP = 10;    // per hour

const SESSION_DAYS = 14;
const PBKDF2_ITERATIONS = 100000;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

let schemaReady = false;

export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map(function (sql) { return db.prepare(sql); }));
  // Recovery code columns (added Dec 2026). ALTER fails harmlessly once they exist.
  for (const col of ['recovery_hash TEXT', 'recovery_salt TEXT']) {
    try { await db.prepare('ALTER TABLE coordinators ADD COLUMN ' + col).run(); } catch (e) { /* already there */ }
  }
  schemaReady = true;
}

async function hashPassword(password, saltBytes) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: PBKDF2_ITERATIONS }, key, 256);
  return toB64(bits);
}

function sessionCookie(token, maxAge, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return 'session=' + token + '; HttpOnly' + secure + '; SameSite=Lax; Path=/; Max-Age=' + maxAge;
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
    hasRecoveryCode: !!row.recovery_hash,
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
  // The first account is active straight away. Later sign-ups wait until an active
  // coordinator approves them. The check and insert happen in one statement.
  const result = await env.DB.prepare(
    `INSERT INTO coordinators (email, full_name, phone, church_role, services, pw_hash, pw_salt, status, is_admin, created_at, last_login_at)
     SELECT ?, ?, ?, ?, ?, ?, ?,
       CASE WHEN (SELECT COUNT(*) FROM coordinators WHERE status = 'active') = 0 THEN 'active' ELSE 'pending' END,
       CASE WHEN (SELECT COUNT(*) FROM coordinators) = 0 THEN 1 ELSE 0 END,
       ?, ?`
  ).bind(email, fullName, phone, churchRole, JSON.stringify(cleanServices(body.services)), hash, toB64(salt), now, now).run();

  const id = result.meta.last_row_id;
  // With email reset on, nobody has to save a code (My profile can still make one)
  const recoveryCode = mailReady(env) ? undefined : await setRecoveryCode(env.DB, id);
  const row = await env.DB.prepare('SELECT * FROM coordinators WHERE id = ?').bind(id).first();
  await log(env.DB, id, 'signup', row.is_admin ? 'First account, made Admin' : 'New coordinator');
  const cookie = await startSession(env.DB, id, request);
  return json({ user: publicProfile(row), recoveryCode: recoveryCode }, 201, { 'set-cookie': cookie });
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
    return json({ error: 'disabled', message: 'Your account is turned off. Ask another coordinator to turn it back on.' }, 403);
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
  // emailReset: this server can send reset links
  if (!user) return json({ error: 'not_signed_in', emailReset: mailReady(env) }, 401);
  return json({ user: publicProfile(user), emailReset: mailReady(env) });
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
const LOCKED_MSG = 'Too many wrong tries. Wait 15 minutes, then try again.';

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

// ---------- forgot password: recovery codes ----------
function makeRecoveryCode() {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += CODE_LETTERS[bytes[i] % CODE_LETTERS.length];
  return out.slice(0, 4) + '-' + out.slice(4);
}

// What people type: any case, with or without the dash or spaces
function normalizeCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
}

// Makes a new code for this coordinator (the old one stops working) and returns it to show once.
async function setRecoveryCode(db, coordinatorId) {
  const code = makeRecoveryCode();
  const salt = randomBytes(16);
  await db.prepare('UPDATE coordinators SET recovery_hash = ?, recovery_salt = ? WHERE id = ?')
    .bind(await hashPassword(normalizeCode(code), salt), toB64(salt), coordinatorId).run();
  return code;
}

async function recoveryFails(db, key, minutes) {
  const since = new Date(Date.now() - minutes * 60000).toISOString();
  const r = await db.prepare('SELECT COUNT(*) AS n FROM recovery_attempts WHERE k = ? AND at > ?').bind(key, since).first();
  return r ? r.n : 0;
}

// Email + recovery code + new password. Same answer whether or not the email has an account.
async function recoverPassword(request, env) {
  await ensureSchema(env.DB);
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_json' }, 400);
  const email = cleanText(body.email, 120).toLowerCase();
  const code = normalizeCode(body.code);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || email.indexOf('@') < 1) return json({ error: 'invalid', message: 'Please type your email.' }, 400);
  if (!code) return json({ error: 'invalid', message: 'Please type your recovery code.' }, 400);
  if (password.length < 8) return json({ error: 'invalid', message: 'Password must be at least 8 characters.' }, 400);
  if (password.length > 200) return json({ error: 'invalid', message: 'Password is too long.' }, 400);

  const ipKey = 'ip:' + (request.headers.get('cf-connecting-ip') || 'local');
  const emailKey = 'email:' + email;
  if (await recoveryFails(env.DB, emailKey, 15) >= RECOVERY_FAILS_PER_EMAIL || await recoveryFails(env.DB, ipKey, 60) >= RECOVERY_FAILS_PER_IP) {
    return json({ error: 'locked', message: 'Too many tries. Wait 15 minutes, then try again.' }, 429);
  }

  const row = await env.DB.prepare('SELECT * FROM coordinators WHERE email = ?').bind(email).first();
  let ok = false;
  if (row && row.recovery_hash && row.status !== 'disabled') {
    ok = sameString(await hashPassword(code, fromB64(row.recovery_salt)), row.recovery_hash);
  } else {
    await hashPassword(code, randomBytes(16)); // same work either way, so emails cannot be guessed
  }
  if (!ok) {
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO recovery_attempts (k, at) VALUES (?, ?)').bind(emailKey, now),
      env.DB.prepare('INSERT INTO recovery_attempts (k, at) VALUES (?, ?)').bind(ipKey, now),
      env.DB.prepare('DELETE FROM recovery_attempts WHERE at < ?').bind(new Date(Date.now() - 86400000).toISOString())
    ]);
    return json({ error: 'wrong', message: 'That email and recovery code do not match. Check the code and try again.' }, 400);
  }

  const salt = randomBytes(16);
  await env.DB.batch([
    env.DB.prepare('UPDATE coordinators SET pw_hash = ?, pw_salt = ?, must_change_pw = 0, last_login_at = ? WHERE id = ?').bind(await hashPassword(password, salt), toB64(salt), nowIso(), row.id),
    env.DB.prepare('DELETE FROM sessions WHERE coordinator_id = ?').bind(row.id),
    env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM recovery_attempts WHERE k = ?').bind(emailKey)
  ]);
  // The code is used up: make a new one to show once
  const recoveryCode = await setRecoveryCode(env.DB, row.id);
  await log(env.DB, row.id, 'password_reset', 'with recovery code');
  const cookie = await startSession(env.DB, row.id, request);
  const fresh = await env.DB.prepare('SELECT * FROM coordinators WHERE id = ?').bind(row.id).first();
  return json({ user: publicProfile(fresh), recoveryCode: recoveryCode }, 200, { 'set-cookie': cookie });
}

// ---------- forgot password: link by email ----------
async function forgotPassword(request, env) {
  await ensureSchema(env.DB);
  if (!mailReady(env)) return json({ error: 'email_off', message: 'Email reset is not set up yet.' }, 503);
  const body = await readJson(request);
  const email = cleanText(body && body.email, 120).toLowerCase();
  if (!/^[^\s<>,;]+@[^\s<>,;]+$/.test(email)) return json({ error: 'invalid', message: 'Please type a valid email address.' }, 400);

  // Counted for every email, with or without an account
  const ipKey = 'mail-ip:' + (request.headers.get('cf-connecting-ip') || 'local');
  const emailKey = 'mail-to:' + email;
  if (await recoveryFails(env.DB, emailKey, 60) >= RESET_MAILS_PER_EMAIL || await recoveryFails(env.DB, ipKey, 60) >= RESET_MAILS_PER_IP) {
    return json({ error: 'slow_down', message: 'Too many requests. Please wait an hour and try again.' }, 429);
  }
  const now = new Date();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO recovery_attempts (k, at) VALUES (?, ?)').bind(emailKey, now.toISOString()),
    env.DB.prepare('INSERT INTO recovery_attempts (k, at) VALUES (?, ?)').bind(ipKey, now.toISOString()),
    env.DB.prepare('DELETE FROM recovery_attempts WHERE at < ?').bind(new Date(now.getTime() - 86400000).toISOString())
  ]);

  const row = await env.DB.prepare('SELECT id, email, status FROM coordinators WHERE email = ?').bind(email).first();
  // Said plainly: "check your email" left the customer waiting for an email that never came (27 Dec 2026).
  // Trying many emails is slowed down by the limits above.
  if (!row) return json({ error: 'no_account', message: 'There is no account with this email. Check the spelling, or create an account.' }, 404);
  if (row.status === 'disabled') return json({ error: 'disabled', message: 'This account is turned off. Ask another coordinator to turn it on.' }, 403);
  const token = toHex(randomBytes(32));
  // A new link replaces the older one
  await env.DB.batch([
    env.DB.prepare('DELETE FROM password_resets WHERE coordinator_id = ? OR expires_at < ?').bind(row.id, now.toISOString()),
    env.DB.prepare('INSERT INTO password_resets (token_hash, coordinator_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256Hex(token), row.id, now.toISOString(), new Date(now.getTime() + RESET_MINUTES * 60000).toISOString())
  ]);
  // After the # so the token is never sent to a server or kept in its logs
  const link = new URL(request.url).origin + '/#reset=' + token;
  try {
    await sendMail(env, row.email, 'Reset your password - Church Scheduling System',
      'Hello,\n\nTap this link to choose a new password:\n' + link + '\n\n' +
      'It works once, for ' + RESET_MINUTES + ' minutes. If you did not ask for this, ignore this email. Your password stays the same.\n\n' +
      '请点上面的链接设定新密码。链接只能用一次，' + RESET_MINUTES + ' 分钟内有效。如果不是您申请的，请不用理会这封电邮。\n\n' +
      'Church Scheduling System');
  } catch (err) {
    console.error('reset email failed', err);
    return json({ error: 'email_failed', message: 'We could not send the email right now. Please try again later.' }, 502);
  }
  await log(env.DB, row.id, 'reset_requested', null);
  return json({ ok: true });
}

async function resetPassword(request, env) {
  await ensureSchema(env.DB);
  const body = await readJson(request);
  const token = body && typeof body.token === 'string' ? body.token : '';
  const password = body && typeof body.password === 'string' ? body.password : '';
  const bad = json({ error: 'bad_link', message: 'This reset link has expired or was already used. Ask for a new one.' }, 400);
  if (!/^[0-9a-f]{64}$/.test(token)) return bad;
  if (password.length < 8) return json({ error: 'invalid', message: 'Password must be at least 8 characters.' }, 400);
  if (password.length > 200) return json({ error: 'invalid', message: 'Password is too long.' }, 400);
  const hash = await sha256Hex(token);
  const now = nowIso();
  // Marking it used is the check, so one link can never work twice
  const used = await env.DB.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').bind(now, hash, now).run();
  if (!used.meta || used.meta.changes !== 1) return bad;
  const user = await env.DB.prepare('SELECT c.* FROM password_resets r JOIN coordinators c ON c.id = r.coordinator_id WHERE r.token_hash = ?').bind(hash).first();
  if (!user || user.status === 'disabled') return bad;
  const salt = randomBytes(16);
  await env.DB.batch([
    env.DB.prepare('UPDATE coordinators SET pw_hash = ?, pw_salt = ?, must_change_pw = 0 WHERE id = ?').bind(await hashPassword(password, salt), toB64(salt), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE coordinator_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(user.email)
  ]);
  await log(env.DB, user.id, 'password_reset', 'by email link');
  // Not logged in here: they log in with the new password (every old log in has ended)
  return json({ ok: true, email: user.email }, 200, { 'set-cookie': sessionCookie('', 0, request) });
}

// My profile: make a new recovery code (needs the current password; the old code stops working)
async function newRecoveryCode(request, env) {
  const g = await requireActive(request, env);
  if (g.response) return g.response;
  const body = await readJson(request);
  const current = body && typeof body.currentPassword === 'string' ? body.currentPassword.slice(0, 200) : '';
  if (await currentPwLocked(env, g.user.email)) return json({ error: 'locked', message: LOCKED_MSG }, 429);
  const ok = !!current && sameString(await hashPassword(current, fromB64(g.user.pw_salt)), g.user.pw_hash);
  if (!ok) {
    await env.DB.prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)').bind(g.user.email, nowIso()).run();
    return json({ error: 'wrong', message: 'Current password is wrong.' }, 400);
  }
  const recoveryCode = await setRecoveryCode(env.DB, g.user.id);
  await log(env.DB, g.user.id, 'recovery_code', null);
  return json({ recoveryCode: recoveryCode });
}

// Router for /api/auth/*, /api/profile*, /api/coordinators*, /api/activity. Returns null if not matched.


export async function handleAuthRoutes(request, env, path) {
  const method = request.method;
  if (method !== 'GET' && !sameOrigin(request)) return json({ error: 'bad_origin' }, 403);

  if (path === '/api/auth/signup' && method === 'POST') return signup(request, env);
  if (path === '/api/auth/login' && method === 'POST') return login(request, env);
  if (path === '/api/auth/logout' && method === 'POST') return logout(request, env);
  if (path === '/api/auth/me' && method === 'GET') return me(request, env);
  if (path === '/api/auth/recover' && method === 'POST') return recoverPassword(request, env);
  if (path === '/api/auth/forgot' && method === 'POST') return forgotPassword(request, env);
  if (path === '/api/auth/reset' && method === 'POST') return resetPassword(request, env);
  if (path === '/api/profile' && method === 'PUT') return updateProfile(request, env);
  if (path === '/api/profile/password' && method === 'PUT') return changePassword(request, env);
  if (path === '/api/profile/check-password' && method === 'POST') return checkCurrentPassword(request, env);
  if (path === '/api/profile/recovery-code' && method === 'POST') return newRecoveryCode(request, env);
  if (path === '/api/coordinators' && method === 'GET') return listCoordinators(request, env);
  if (path === '/api/activity' && method === 'GET') return activity(request, env);

  const m = path.match(/^\/api\/coordinators\/(\d+)\/(approve|disable|enable|admin)$/);
  if (m && method === 'POST') return adminAction(request, env, parseInt(m[1], 10), m[2]);
  return null;
}

export { log, publicProfile };
