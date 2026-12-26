// One-time clean start before real users (run on 11 Dec, 13 Dec and 24 Dec 2026).
// The first API request after this is deployed deletes every account and all church
// data from the main database (DB), then writes a marker so it never runs again.
// The prototype database (PROTO_DB) is not touched.
// On 27 Dec 2026 only the login accounts were cleared once more; the old ones are kept in
// the table coordinators_backup_20261227 (that one-time code has been removed again).

const MARKER = 'fresh-start-2026-12-24';
const TABLES = ['sessions', 'coordinators', 'login_attempts', 'recovery_attempts', 'activity_log',
  'app_state', 'volunteer_links', 'volunteer_sessions', 'vol_away', 'vol_slots', 'vol_log',
  'vol_writes', 'vol_name_sessions', 'vol_name_tries', 'vol_reasons',
  'password_resets', 'reset_requests', 'dev_outbox'];

let done = false;

export async function freshStartOnce(db, onServer) {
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
  if (onServer) await cleanForCustomerOnce(db); // not in the demo page
  done = true;
}

// One-time, 27 Dec 2026: a clean app for the customer, after the team tested password reset.
// Every table is copied to old27_<table> before it is emptied, so nothing is lost for good.
const CUSTOMER_MARKER = 'clean-for-customer-2026-12-27';

async function cleanForCustomerOnce(db) {
  const r = await db.prepare('INSERT OR IGNORE INTO app_meta (k, v) VALUES (?, ?)').bind(CUSTOMER_MARKER, new Date().toISOString()).run();
  if (!r.meta || r.meta.changes !== 1) return;
  for (const t of TABLES) {
    // One transaction per table: it is emptied only when its copy was made
    try {
      await db.batch([db.prepare('CREATE TABLE old27_' + t + ' AS SELECT * FROM ' + t), db.prepare('DELETE FROM ' + t)]);
    } catch (e) { /* table not made yet */ }
  }
  console.log('clean for the customer: accounts and church data moved to old27_ tables');
}
