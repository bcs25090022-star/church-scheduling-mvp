// Chinese mode: every screen should have no leftover English.
// Typed-in data (names, emails, event names) stays as typed, so it is ignored.
import { test, expect, ADMIN, ADMIN_STATE, MEMBERS, seedState, nextMonth } from './helpers.js';

const month = nextMonth();

// Words that are meant to stay in English (brand names, typed data)
const ALLOWED = [
  ADMIN.name, ADMIN.email, ...MEMBERS.map((m) => m.name), ...MEMBERS.map((m) => m.name.split(' ')[0]),
  'Wesley', 'Methodist Church Sibu', 'WhatsApp', 'PDF', 'AV', 'English', 'Email'
];

// Known gaps on the live site (10 Dec 2026), to be fixed in their own pull request.
// Remove a line here once it is fixed; the test then makes sure it stays fixed.
const KNOWN_GAPS = [];

async function leftoverEnglish(page) {
  const found = await page.evaluate((allowed) => {
    const out = new Set();
    const keep = (t) => {
      let s = t.replace(/https?:\/\/\S+/g, ' ').replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, ' '); // links, recovery codes
      allowed.forEach((a) => { s = s.split(a).join(' '); });
      if (/[A-Za-z]{2,}/.test(s)) out.add(t.trim());
    };
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE)$/.test(el.nodeName) || !el.checkVisibility()) continue;
      if (n.nodeValue.trim()) keep(n.nodeValue);
    }
    document.querySelectorAll('[placeholder],[aria-label],[title]').forEach((el) => {
      if (!el.checkVisibility()) return;
      ['placeholder', 'aria-label', 'title'].forEach((a) => { const v = el.getAttribute(a); if (v) keep(v); });
    });
    return [...out].sort();
  }, ALLOWED);
  return found.filter((t) => !KNOWN_GAPS.some((re) => re.test(t)));
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('wmc-lang', 'zh'));
});

test.describe('signed out', () => {
  test('start page, log in, sign up, public roster', async ({ page }) => {
    const found = {};
    await page.goto('/');
    await expect(page.locator('body')).toContainText('教会');
    found.start = await leftoverEnglish(page);
    await page.locator('button').filter({ hasText: '管理员' }).first().click();
    await expect(page.locator('#login-email')).toBeVisible();
    found.login = await leftoverEnglish(page);
    await page.locator('#login-email').locator('xpath=ancestor::main').getByRole('button').filter({ hasText: /创建|注册/ }).first().click();
    await expect(page.locator('#su-name')).toBeVisible();
    found.signup = await leftoverEnglish(page);
    // Forgot password (recovery code)
    await page.goto('/');
    await page.locator('button').filter({ hasText: '管理员' }).first().click();
    await page.locator('#login-email').locator('xpath=ancestor::main').getByRole('button').filter({ hasText: '忘记密码' }).first().click();
    await expect(page.locator('#fg-code')).toBeVisible();
    found.forgot = await leftoverEnglish(page);
    // Sign up, then the recovery code page
    await page.goto('/');
    await page.locator('button').filter({ hasText: '管理员' }).first().click();
    await page.locator('#login-email').locator('xpath=ancestor::main').getByRole('button').filter({ hasText: /创建|注册/ }).first().click();
    await page.fill('#su-name', 'Chen Zh');
    await page.fill('#su-email', 'zh@test.local');
    await page.fill('#su-phone', '1');
    await page.fill('#su-role', 'x');
    await page.fill('#su-password', 'password123');
    await page.fill('#su-password2', 'password123');
    await page.locator('#signup-form button[type=submit]').click();
    await expect(page.locator('#recovery-code')).toBeVisible();
    found.recoveryCode = (await leftoverEnglish(page)).filter((t) => t !== 'Chen Zh');
    await page.context().clearCookies();
    await page.goto('/');
    await page.locator('button').filter({ hasText: '排班表' }).last().click();
    await expect(page.getByRole('button', { name: /下个月|Next month/ })).toBeVisible();
    found.publicRoster = await leftoverEnglish(page);
    expect(found).toEqual({ start: [], login: [], signup: [], forgot: [], recoveryCode: [], publicRoster: [] });
  });
});

test.describe('admin', () => {
  test.use({ storageState: ADMIN_STATE });
  test('roster, members, availability', async ({ page, browser }) => {
    await seedState(page, { members: MEMBERS, month, roleCounts: { us: 2 } });
    // A volunteer reply, so the Availability page has its calendar counts and feed
    const v = await browser.newContext({ storageState: { cookies: [], origins: [] } }); // signed out
    const vp = await v.newPage();
    await vp.goto('/');
    await vp.getByRole('button', { name: /^Volunteer/ }).click();
    await vp.fill('#vol-name', 'Grace Ling');
    await vp.keyboard.press('Enter');
    await expect(vp.locator('#app-view')).toContainText('My availability');
    await vp.locator('[data-v-month="' + month + '"]').first().click();
    await vp.locator('[data-v-cal]:not([disabled])').first().click();
    await expect(vp.getByText(/^Saved/)).toBeVisible();
    await v.close();
    const found = {};
    await page.goto('/#roster');
    await expect(page.locator('#sync-bar')).toContainText('已保存');
    await page.click('#publish-btn');
    found.empty = await leftoverEnglish(page);
    await page.click('#generate-btn');
    await page.locator('[data-cal-date]').filter({ has: page.locator('.cal-num') }).nth(0).click();
    found.roster = await leftoverEnglish(page);
    // The popup that ticks several people, then People needed with "Add a role"
    await page.locator('[data-cal-date]').filter({ hasText: '/' }).first().click();
    await page.locator('[data-slot-key*="|us|0"]').first().click();
    await expect(page.locator('#save-pick-btn')).toBeVisible();
    found.popup = await leftoverEnglish(page);
    await page.click('#cancel-pick-btn');
    await page.click('#open-needs-btn');
    await page.fill('#need-us', '0');
    await page.click('#save-day-btn');
    found.dayWarn = await leftoverEnglish(page); // it asks before taking people off
    await page.click('#save-day-btn');
    await page.click('#open-needs-btn');
    await page.fill('#need-us', '31');
    await page.click('#save-day-btn'); // too many: refused
    found.day = await leftoverEnglish(page);
    await page.fill('#need-us', '2');
    await page.click('#needs-add-role-btn');
    await page.click('#needs-save-role-btn');
    found.needs = await leftoverEnglish(page);
    await page.click('#needs-close-role-btn');
    await page.click('a[data-route=members]');
    await expect(page.locator('#member-name-input')).toBeVisible();
    await page.locator('#app-view button').filter({ hasText: '编辑' }).first().click();
    found.members = await leftoverEnglish(page);
    await page.click('a[data-route=availability]');
    await expect(page.locator('#app-view')).toContainText('Mary Tan');
    found.availability = await leftoverEnglish(page);
    expect(found).toEqual({ empty: [], roster: [], popup: [], dayWarn: [], day: [], needs: [], members: [], availability: [] });
  });
});

test.describe('volunteer', () => {
  test('my serving days and availability', async ({ page, browser }) => {
    const admin = await browser.newContext({ storageState: ADMIN_STATE });
    await seedState(await admin.newPage(), { members: MEMBERS, month });
    await admin.close();
    await page.goto('/');
    await page.locator('button').filter({ hasText: '义工' }).first().click();
    await page.fill('#vol-name', 'Mary Tan');
    await page.keyboard.press('Enter');
    await expect(page.locator('#app-view')).toContainText('我的服事日子');
    const found = await leftoverEnglish(page);
    expect(found).toEqual([]);
  });
});
