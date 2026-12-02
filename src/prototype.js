// Shared coordinator list for the PROTOTYPE (GitHub Pages).
// The prototype keeps its roster in the browser, but testers want to see
// everyone who has logged in or signed up, from any device.
//
// Stored in the separate test database (binding PROTO_DB), never the real church data.
// Only name, church role, services and last login are kept. No passwords, no phone numbers.
// Emails are kept only as a SHA-256 fingerprint so the same person updates their own row.
//
// GET  /api/prototype/coordinators  -> { coordinators: [{ id, fullName, churchRole, services, lastLoginAt, joinedAt }] }
// POST /api/prototype/coordinators  { email, fullName, churchRole, services } -> { id }

const ALLOWED_ORIGINS = [
  'https://bcs25090022-star.github.io',
  'http://localhost:8000',
  'http://127.0.0.1:8000'
];
const MAX_ROWS = 300;

const CREATE = `CREATE TABLE IF NOT EXISTS prototype_coordinators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email_hash TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  church_role TEXT NOT NULL,
  services TEXT NOT NULL DEFAULT '[]',
  joined_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
)`;

function corsHeaders(request) {
  const origin = request.headers.get('origin');
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'vary': 'Origin'
  };
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers['access-control-allow-headers'] = 'content-type';
    headers['access-control-max-age'] = '86400';
  }
  return headers;
}

function reply(request, body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: corsHeaders(request) });
}

function clean(value, max) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

export async function handlePrototypeRoutes(request, env, path) {
  if (path !== '/api/prototype/coordinators') return null;
  if (request.method === 'OPTIONS') return reply(request, null, 204);

  const db = env.PROTO_DB;
  if (!db) return reply(request, { error: 'no_database' }, 500);
  await db.prepare(CREATE).run();

  if (request.method === 'GET') {
    const rows = await db.prepare(
      'SELECT id, full_name, church_role, services, joined_at, last_login_at FROM prototype_coordinators ORDER BY last_login_at DESC LIMIT ?'
    ).bind(MAX_ROWS).all();
    return reply(request, {
      coordinators: rows.results.map(function (r) {
        let services = [];
        try { services = JSON.parse(r.services); } catch (err) { services = []; }
        return { id: r.id, fullName: r.full_name, churchRole: r.church_role, services: services, joinedAt: r.joined_at, lastLoginAt: r.last_login_at };
      })
    });
  }

  if (request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return reply(request, { error: 'bad_origin' }, 403);
    let body;
    try { body = await request.json(); } catch (err) { return reply(request, { error: 'bad_json' }, 400); }
    const email = clean(body && body.email, 120).toLowerCase();
    const fullName = clean(body && body.fullName, 80);
    const churchRole = clean(body && body.churchRole, 40) || 'Coordinator';
    const services = Array.isArray(body && body.services) ? [0, 1].filter(function (i) { return body.services.includes(i); }) : [];
    if (!fullName || email.indexOf('@') < 1) return reply(request, { error: 'invalid' }, 400);

    const count = await db.prepare('SELECT COUNT(*) AS n FROM prototype_coordinators').first();
    const hash = await sha256Hex(email);
    const now = new Date().toISOString();
    const existing = await db.prepare('SELECT id FROM prototype_coordinators WHERE email_hash = ?').bind(hash).first();
    if (!existing && count && count.n >= MAX_ROWS) return reply(request, { error: 'full' }, 507);

    await db.prepare(
      `INSERT INTO prototype_coordinators (email_hash, full_name, church_role, services, joined_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(email_hash) DO UPDATE SET full_name = excluded.full_name, church_role = excluded.church_role,
         services = excluded.services, last_login_at = excluded.last_login_at`
    ).bind(hash, fullName, churchRole, JSON.stringify(services), now, now).run();
    const row = await db.prepare('SELECT id FROM prototype_coordinators WHERE email_hash = ?').bind(hash).first();
    return reply(request, { id: row.id });
  }

  return reply(request, { error: 'method_not_allowed' }, 405);
}
