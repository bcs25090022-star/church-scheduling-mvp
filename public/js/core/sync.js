import { render } from '../app/render.js';
import { auth, authLost, checkAuth } from '../auth/session.js';
import { createEmptyState, currentMonth, linkRosters, migrateRoles, takeRoleMigrated } from './config.js';
import { teamsFrom } from './teams.js';
import { customRolesOf } from '../shared/roster-rules.js';
import { clampCap, escapeHtml, fmtWhen } from './format.js';
import { setState, state } from './state.js';
import { applyVolOverlay, refreshVolData, startVolPolling } from './volunteer-data.js';

// ---- Shared data (MVP): saved online in Cloudflare D1 via /api/state ----
export var sync = {
  loaded: false,
  version: 0,
  updatedBy: null,
  updatedAt: null,
  status: 'loading',   // loading | saved | saving | error | conflict
  message: '',
  timer: null,
  inFlight: false,
  pending: false,
  change: 0,        // counts every change made here
  savedChange: 0    // the latest one the server has
};

function normalizeState(parsed) {
  if (!parsed || !Array.isArray(parsed.members) || !Array.isArray(parsed.away)) {
    return createEmptyState();
  }
  return linkRosters(migrateRoles({
    members: parsed.members,
    away: parsed.away,
    pairs: Array.isArray(parsed.pairs) ? parsed.pairs.filter(function (p) { return p && p.type === 'apart'; }) : [],
    cap: clampCap(parsed.cap),
    month: typeof parsed.month === 'string' && /^\d{4}-\d{2}$/.test(parsed.month) ? parsed.month : currentMonth(),
    roster: parsed.roster && typeof parsed.roster === 'object' ? parsed.roster : null,
    rosters: parsed.rosters && typeof parsed.rosters === 'object' ? parsed.rosters : {},
    serviceDays: 'sun',
    published: parsed.published && typeof parsed.published === 'object' ? parsed.published : {},
    publishedCells: parsed.publishedCells && typeof parsed.publishedCells === 'object' ? parsed.publishedCells : {},
    events: Array.isArray(parsed.events) ? parsed.events : [],
    customRoles: customRolesOf(parsed),
    teams: teamsFrom(parsed),
    roleCounts: parsed.roleCounts && typeof parsed.roleCounts === 'object' ? parsed.roleCounts : {},
    dayCounts: parsed.dayCounts && typeof parsed.dayCounts === 'object' ? parsed.dayCounts : {},
    publishedDayCounts: parsed.publishedDayCounts && typeof parsed.publishedDayCounts === 'object' ? parsed.publishedDayCounts : {}
  }));
}

export function loadState() {
  return createEmptyState();
}

export function loadFromServer() {
  sync.status = 'loading';
  renderSyncBar();
  return fetch('/api/state', { headers: { 'accept': 'application/json' }, cache: 'no-store' })
    .then(function (res) {
      if (res.status === 401) { authLost(); return null; }
      if (res.status === 403) { checkAuth(); return null; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (body) {
      if (!body) return;
      setState(body.data ? normalizeState(body.data) : createEmptyState());
      sync.version = body.version || 0;
      sync.updatedBy = body.updatedBy || null;
      sync.updatedAt = body.updatedAt || null;
      sync.loaded = true;
      sync.status = 'saved';
      sync.message = '';
      applyVolOverlay();
      render();
      refreshVolData();
      startVolPolling();
      if (takeRoleMigrated()) saveState();
    })
    .catch(function () {
      sync.status = 'error';
      sync.message = 'Could not load the roster. Check your internet connection, then reload the page.';
      renderSyncBar();
      var view = document.getElementById('app-view');
      if (view && !sync.loaded) {
        view.innerHTML = '<div class="empty-note">Could not load the church data. Check your internet connection and <a href="">reload the page</a>.</div>';
      }
    });
}

export function saveState() {
  if (!sync.loaded) return;
  sync.change += 1;
  sync.status = 'saving';
  renderSyncBar();
  clearTimeout(sync.timer);
  sync.timer = setTimeout(pushToServer, 600);
}

export function pushToServer() {
  if (sync.inFlight) { sync.pending = true; return; }
  sync.inFlight = true;
  var sent = sync.change;
  fetch('/api/state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: state, version: sync.version })
  })
    .then(function (res) {
      return res.json().then(function (body) { return { res: res, body: body }; });
    })
    .then(function (r) {
      if (r.res.ok) {
        sync.version = r.body.version;
        sync.updatedBy = r.body.updatedBy || null;
        sync.updatedAt = r.body.updatedAt || null;
        sync.savedChange = sent;
        sync.status = sent === sync.change ? 'saved' : 'saving'; // a newer change is still waiting
        sync.message = '';
      } else if (r.res.status === 401) {
        sync.pending = false;
        authLost();
      } else if (r.res.status === 403) {
        sync.pending = false;
        checkAuth();
      } else if (r.res.status === 409) {
        setState(r.body.data ? normalizeState(r.body.data) : createEmptyState());
        applyVolOverlay();
        sync.version = r.body.version || 0;
        sync.updatedBy = r.body.updatedBy || null;
        sync.status = 'conflict';
        sync.message = (r.body.updatedBy ? r.body.updatedBy : 'Someone else') + ' changed the data at the same time. You are now seeing the latest version; please redo your last change.';
        sync.pending = false;
        render();
      } else {
        throw new Error('HTTP ' + r.res.status);
      }
    })
    .catch(function () {
      sync.status = 'error';
      sync.message = 'Your last change was not saved. Check your internet connection.';
    })
    .then(function () {
      sync.inFlight = false;
      renderSyncBar();
      if (sync.pending) { sync.pending = false; pushToServer(); }
    });
}

export function renderSyncBar() {
  var bar = document.getElementById('sync-bar');
  if (!bar) return;
  var label = {
    loading: 'Loading church data…',
    saved: 'All changes saved',
    saving: 'Saving…',
    error: 'Not saved',
    conflict: 'Updated by someone else'
  }[sync.status] || '';
  if (sync.status === 'saved' && sync.updatedBy && sync.updatedAt) {
    label += '. Last saved by ' + escapeHtml(sync.updatedBy) + ', ' + escapeHtml(fmtWhen(sync.updatedAt));
  }
  var who = auth.user
    ? 'Signed in as <strong>' + escapeHtml(auth.user.fullName) + '</strong> <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">Log out</button>'
    : '';
  bar.className = 'sync-bar sync-' + sync.status;
  bar.innerHTML =
    '<div class="sync-row"><span class="sync-dot" aria-hidden="true"></span><span>' + label + '</span>' +
    (sync.status === 'error' && sync.loaded ? ' <button type="button" class="btn btn-secondary btn-sm" id="sync-retry-btn">Try again</button>' : '') +
    '<span class="sync-who">' + who + '</span></div>' +
    (sync.message ? '<div class="sync-msg">' + escapeHtml(sync.message) + '</div>' : '');
}
