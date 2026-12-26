// Shared test data and helpers for the flow tests.


export const ADMIN = { name: 'Tian Admin', email: 'admin@test.local', password: 'password123' };
export const ADMIN_STATE = '.wrangler/e2e-admin.json';
export const ORIGIN = 'http://localhost:8799'; // same port as playwright.config.js

// Made-up volunteers. Each can do two duties and both services.
export const MEMBERS = [
  { id: 'm-joseph', name: 'Joseph Wong', roles: ['lit', 'us'], services: [0, 1], stage: 'Adults', interests: '' },
  { id: 'm-mary', name: 'Mary Tan', roles: ['pt', 'sr'], services: [0, 1], stage: 'Young adults', interests: '' },
  { id: 'm-peter', name: 'Peter Lau', roles: ['av', 'us'], services: [0, 1], stage: 'Youth', interests: '' },
  { id: 'm-grace', name: 'Grace Ling', roles: ['sr', 'lit'], services: [0, 1], stage: 'Adults', interests: '' },
  { id: 'm-david', name: 'David Ngu', roles: ['pt', 'av'], services: [0, 1], stage: 'Young parents', interests: '' }
];

export function monthOf(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}
export function thisMonth() { return monthOf(new Date()); }
export function nextMonth() { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return monthOf(d); }

// Sundays of a month as YYYY-MM-DD
export function sundaysOf(month) {
  const [y, m] = month.split('-').map(Number);
  const out = [];
  for (let d = 1; d <= 31; d++) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) break;
    if (dt.getUTCDay() === 0) out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

// Replace the church data on the server (as the signed-in admin).
// Call it BEFORE opening the app, or the open page saves its older copy on top.
// Pass only the parts you want; the rest starts empty.
export async function seedState(page, data) {
  const req = page.request;
  const cur = await req.get('/api/state');
  expect(cur.ok()).toBeTruthy();
  const { version } = await cur.json();
  const month = data.month || thisMonth();
  const state = Object.assign({
    members: [], away: [], pairs: [], cap: 3, month,
    rosters: {}, serviceDays: 'sun', published: {}, publishedCells: {}, events: [], customRoles: [], roleCounts: {}, dayCounts: {}, publishedDayCounts: {}, teams: []
  }, data);
  const res = await req.put('/api/state', {
    data: { data: state, version },
    headers: { origin: ORIGIN }
  });
  expect(res.ok(), 'seed state: ' + res.status()).toBeTruthy();
  // Volunteer replies from earlier tests are kept in their own tables; clear them for this month.
  await req.post('/api/vol/reset', { data: { month }, headers: { origin: ORIGIN } });
}

// Open the app as the admin and wait until the data has loaded.
export async function openAsAdmin(page, hash = '#roster') {
  await page.context().route(/cdnjs\.cloudflare\.com/, (r) => r.abort());
  await page.goto('/' + hash);
  await expect(page.locator('#logout-btn')).toBeVisible();
  await saved(page);
}

// Wait for the app to finish saving to the server.
export async function saved(page) {
  await expect(page.locator('#sync-bar')).toContainText('All changes saved', { timeout: 10000 });
}

// Every test uses this `test`: outside script hosts (the PDF library) are skipped,
// and any JavaScript error on the page fails the test.
import { test as base, expect } from '@playwright/test';
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/cdnjs\.cloudflare\.com/, (r) => r.abort());
    await use(page);
    expect(errors, 'JavaScript errors on the page').toEqual([]);
  }
});
export { expect };
