// Church Scheduling System - shared data API (Cloudflare Pages Function + D1)
// GET  /api/state  -> the church's saved data, its version, and who is signed in
// PUT  /api/state  -> save new data; refused with 409 if someone else saved first

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_by TEXT,
  updated_at TEXT
)`;

const MAX_BYTES = 1000000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

// Cloudflare Access adds this header after a user signs in with their email code.
function signedInEmail(request) {
  return request.headers.get('Cf-Access-Authenticated-User-Email') || null;
}

async function readRow(db) {
  await db.prepare(CREATE_TABLE).run();
  return db.prepare('SELECT data, version, updated_by, updated_at FROM app_state WHERE id = 1').first();
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: 'no_database' }, 500);
  const row = await readRow(env.DB);
  const user = signedInEmail(request);
  return json({
    data: row ? JSON.parse(row.data) : null,
    version: row ? row.version : 0,
    updatedBy: row ? row.updated_by : null,
    updatedAt: row ? row.updated_at : null,
    user: user,
    protected: !!user
  });
}

export async function onRequestPut({ request, env }) {
  if (!env.DB) return json({ error: 'no_database' }, 500);

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ error: 'bad_json' }, 400);
  }
  if (!body || typeof body.data !== 'object' || body.data === null || !Array.isArray(body.data.members) || !Number.isInteger(body.version)) {
    return json({ error: 'bad_request' }, 400);
  }

  const text = JSON.stringify(body.data);
  if (text.length > MAX_BYTES) return json({ error: 'too_large' }, 413);

  const current = await readRow(env.DB);
  const user = signedInEmail(request) || 'not signed in';
  const now = new Date().toISOString();

  let result;
  if (!current && body.version === 0) {
    result = await env.DB
      .prepare('INSERT OR IGNORE INTO app_state (id, data, version, updated_by, updated_at) VALUES (1, ?, 1, ?, ?)')
      .bind(text, user, now)
      .run();
  } else {
    result = await env.DB
      .prepare('UPDATE app_state SET data = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = 1 AND version = ?')
      .bind(text, user, now, body.version)
      .run();
  }

  if (!result.meta || !result.meta.changes) {
    const latest = await readRow(env.DB);
    return json({
      error: 'conflict',
      data: latest ? JSON.parse(latest.data) : null,
      version: latest ? latest.version : 0,
      updatedBy: latest ? latest.updated_by : null
    }, 409);
  }

  return json({ version: body.version + 1, updatedAt: now });
}
