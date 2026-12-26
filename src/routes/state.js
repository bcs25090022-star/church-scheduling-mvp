// Church Scheduling System - shared roster data (Cloudflare Worker + D1)
// GET  /api/state  -> the church's saved data, its version, and who saved it last
// PUT  /api/state  -> save new data; refused with 409 if someone else saved first
// Both need a signed-in, approved coordinator (see routes/auth.js).

import { requireActive, ensureSchema, log } from './auth.js';
import { json, sameOrigin } from '../lib/http.js';

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_by TEXT,
  updated_at TEXT
)`;

const MAX_BYTES = 1000000;

async function readRow(db) {
  await db.prepare(CREATE_TABLE).run();
  return db.prepare(
    `SELECT s.data, s.version, s.updated_at, COALESCE(c.full_name, s.updated_by) AS updated_by_name
     FROM app_state s LEFT JOIN coordinators c ON CAST(c.id AS TEXT) = s.updated_by
     WHERE s.id = 1`
  ).first();
}

async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: 'no_database' }, 500);
  await ensureSchema(env.DB);
  const g = await requireActive(request, env);
  if (g.response) return g.response;
  const row = await readRow(env.DB);
  return json({
    data: row ? JSON.parse(row.data) : null,
    version: row ? row.version : 0,
    updatedBy: row ? row.updated_by_name : null,
    updatedAt: row ? row.updated_at : null
  });
}

async function onRequestPut({ request, env }) {
  if (!env.DB) return json({ error: 'no_database' }, 500);
  if (!sameOrigin(request)) return json({ error: 'bad_origin' }, 403);
  await ensureSchema(env.DB);
  const g = await requireActive(request, env);
  if (g.response) return g.response;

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
  // A page left open since before these settings existed would wipe them. Refuse it until it is reloaded.
  if (current && (!Array.isArray(body.data.customRoles) || !body.data.roleCounts || !body.data.dayCounts || !Array.isArray(body.data.teams))) {
    const saved = JSON.parse(current.data);
    if ((!Array.isArray(body.data.customRoles) && (saved.customRoles || []).length) ||
        (!Array.isArray(body.data.teams) && (saved.teams || []).length) ||
        (!body.data.roleCounts && Object.keys(saved.roleCounts || {}).length) ||
        (!body.data.dayCounts && Object.keys(saved.dayCounts || {}).length)) return json({ error: 'reload_needed' }, 426);
  }
  const by = String(g.user.id);
  const now = new Date().toISOString();

  let result;
  if (!current && body.version === 0) {
    result = await env.DB
      .prepare('INSERT OR IGNORE INTO app_state (id, data, version, updated_by, updated_at) VALUES (1, ?, 1, ?, ?)')
      .bind(text, by, now)
      .run();
  } else {
    result = await env.DB
      .prepare('UPDATE app_state SET data = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = 1 AND version = ?')
      .bind(text, by, now, body.version)
      .run();
  }

  if (!result.meta || !result.meta.changes) {
    const latest = await readRow(env.DB);
    return json({
      error: 'conflict',
      data: latest ? JSON.parse(latest.data) : null,
      version: latest ? latest.version : 0,
      updatedBy: latest ? latest.updated_by_name : null
    }, 409);
  }

  // Keep the activity log short: one roster_save line per coordinator per 10 minutes.
  const recent = await env.DB.prepare(
    "SELECT id FROM activity_log WHERE coordinator_id = ? AND action = 'roster_save' AND created_at > ? LIMIT 1"
  ).bind(g.user.id, new Date(Date.now() - 600000).toISOString()).first();
  if (!recent) await log(env.DB, g.user.id, 'roster_save', null);

  return json({ version: body.version + 1, updatedAt: now, updatedBy: g.user.full_name });
}

export async function handleStateRoutes(request, env, path) {
  if (path !== '/api/state') return null;
  if (request.method === 'GET') return onRequestGet({ request, env });
  if (request.method === 'PUT') return onRequestPut({ request, env });
  return json({ error: 'method_not_allowed' }, 405);
}
