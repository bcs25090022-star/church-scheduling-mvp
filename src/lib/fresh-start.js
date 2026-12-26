// One-time clean start before real users (run on 11 Dec, 13 Dec and 24 Dec 2026).
// The first API request after this is deployed deletes every account and all church
// data from the main database (DB), then writes a marker so it never runs again.
// The prototype database (PROTO_DB) is not touched.

const MARKER = 'fresh-start-2026-12-24';
const TABLES = ['sessions', 'coordinators', 'login_attempts', 'recovery_attempts', 'activity_log',
  'app_state', 'volunteer_links', 'volunteer_sessions', 'vol_away', 'vol_slots', 'vol_log',
  'vol_writes', 'vol_name_sessions', 'vol_name_tries', 'vol_reasons',
  'password_resets', 'reset_requests', 'dev_outbox'];

let done = false;

export async function freshStartOnce(db) {
  if (done) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS app_meta (k TEXT PRIMARY KEY, v TEXT)').run();
  // Only the request that writes the marker does the wipe
  const r = await db.prepare('INSERT OR IGNORE INTO app_meta (k, v) VALUES (?, ?)').bind(MARKER, new Date().toISOString()).run();
  if (r.meta && r.meta.changes === 1) {
    for (const t of TABLES) {
      try { await db.prepare('DELETE FROM ' + t).run(); } catch (e) { /* table not made yet */ }
    }
    console.log('fresh start: all accounts and church data deleted');
  }
  await clearAccountsOnce(db);
  done = true;
}

// One-time, 27 Dec 2026 (asked for by the team): clear the login accounts only, so the
// next sign-up is the first coordinator. Members, rosters and volunteer data stay.
// The old accounts are kept in coordinators_backup_20261227.
const ACCOUNTS_MARKER = 'accounts-cleared-2026-12-27';

async function clearAccountsOnce(db) {
  const r = await db.prepare('INSERT OR IGNORE INTO app_meta (k, v) VALUES (?, ?)').bind(ACCOUNTS_MARKER, new Date().toISOString()).run();
  if (!r.meta || r.meta.changes !== 1) return;
  try {
    // One transaction: nothing is deleted unless the backup worked
    await db.batch([
      db.prepare('CREATE TABLE coordinators_backup_20261227 AS SELECT * FROM coordinators'),
      db.prepare('DELETE FROM sessions'),
      db.prepare('DELETE FROM coordinators')
    ]);
    console.log('login accounts cleared (backup kept)');
  } catch (e) { return; /* new database: no accounts yet */ }
  for (const t of ['login_attempts', 'recovery_attempts', 'password_resets']) {
    try { await db.prepare('DELETE FROM ' + t).run(); } catch (e) { /* table not made yet */ }
  }
}
