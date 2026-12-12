import { test, expect, ADMIN, ADMIN_STATE, ORIGIN } from './helpers.js';

test('admin logs in and out', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.fill('#login-email', ADMIN.email);
  await page.fill('#login-password', ADMIN.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('#sync-bar')).toContainText('Signed in as ' + ADMIN.name);
  await page.click('#logout-btn');
  await expect(page.getByText('Choose your role', { exact: false })).toBeVisible();
});

test('a new coordinator creates an account and is shown a recovery code once', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.fill('#su-name', 'Ruth Coordinator');
  await page.fill('#su-email', 'ruth@test.local');
  await page.fill('#su-phone', '013-111 2222');
  await page.fill('#su-role', 'Worship coordinator');
  await page.locator('input[name=su-svc]').first().check();
  await page.fill('#su-password', 'password456');
  await page.fill('#su-password2', 'password456');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Save your recovery code' })).toBeVisible();
  await expect(page.locator('#recovery-code')).toHaveText(CODE);
  await page.getByRole('button', { name: 'I have saved it' }).click();
  // Not the first account, so Ruth waits for approval
  await expect(page.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
});

test('wrong password is refused, and too many tries locks the account', async ({ page }) => {
  // Its own account, so the lock does not affect other tests
  await page.request.post('/api/auth/signup', {
    headers: { origin: ORIGIN },
    data: { fullName: 'Lock Test', email: 'lock@test.local', phone: '1', churchRole: 'x', password: 'rightpassword' }
  });
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  for (let i = 0; i < 5; i++) {
    await page.fill('#login-email', 'lock@test.local');
    await page.fill('#login-password', 'wrongpassword' + i);
    await Promise.all([page.waitForResponse('**/api/auth/login'), page.getByRole('button', { name: 'Log in' }).click()]);
    await expect(page.getByText(/Email or password is wrong|Too many tries/)).toBeVisible();
  }
  await page.fill('#login-email', 'lock@test.local');
  await page.fill('#login-password', 'rightpassword');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Too many tries. Wait 15 minutes, then try again.')).toBeVisible();
});

const CODE = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;

async function signUp(page, email, password) {
  const res = await page.request.post('/api/auth/signup', {
    headers: { origin: ORIGIN },
    data: { fullName: 'Test ' + email.split('@')[0], email, phone: '1', churchRole: 'x', password }
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  await page.context().clearCookies();
  // Later sign-ups wait for approval: the test admin approves this one
  const admin = await page.context().browser().newContext({ storageState: ADMIN_STATE, baseURL: ORIGIN });
  const ok = await admin.request.post('/api/coordinators/' + body.user.id + '/approve', { headers: { origin: ORIGIN } });
  expect(ok.status()).toBe(200);
  await admin.close();
  return body.recoveryCode;
}

async function openForgot(page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/admin|email you|reset link/i);
}

async function fillForgot(page, email, code, password) {
  await page.fill('#fg-email', email);
  await page.fill('#fg-code', code);
  await page.fill('#fg-new', password);
  await page.fill('#fg-new2', password);
  // Wait for the answer, so the next try does not type into a page that is about to redraw
  await Promise.all([page.waitForResponse('**/api/auth/recover'), page.getByRole('button', { name: 'Save new password' }).click()]);
}

test('forgot password: email + recovery code sets a new password, logs in, and gives a new code', async ({ page }) => {
  const code = await signUp(page, 'reset@test.local', 'oldpassword');
  expect(code).toMatch(CODE);

  await openForgot(page);
  // A wrong code and an unknown email get the same answer
  await fillForgot(page, 'reset@test.local', 'AAAA-AAAA', 'newpassword1');
  await expect(page.getByText('That email and recovery code do not match.', { exact: false })).toBeVisible();
  await fillForgot(page, 'nobody@test.local', code, 'newpassword1');
  await expect(page.getByText('That email and recovery code do not match.', { exact: false })).toBeVisible();

  // The right code, typed in lower case without the dash, works
  await fillForgot(page, 'reset@test.local', code.replace('-', '').toLowerCase(), 'newpassword1');
  await expect(page.getByRole('heading', { name: 'Save your recovery code' })).toBeVisible();
  const newCode = (await page.locator('#recovery-code').textContent()).trim();
  expect(newCode).toMatch(CODE);
  expect(newCode).not.toBe(code);
  await page.getByRole('button', { name: 'I have saved it' }).click();
  await expect(page.locator('#sync-bar')).toContainText('Signed in as Test reset');

  // The new password works; the old code is used up
  const login = await page.request.post('/api/auth/login', { headers: { origin: ORIGIN }, data: { email: 'reset@test.local', password: 'newpassword1' } });
  expect(login.status()).toBe(200);
  const reuse = await page.request.post('/api/auth/recover', { headers: { origin: ORIGIN }, data: { email: 'reset@test.local', code, password: 'another123' } });
  expect(reuse.status()).toBe(400);
});

test('recovery code tries are limited', async ({ page }) => {
  const code = await signUp(page, 'limit@test.local', 'password123');
  for (let i = 0; i < 5; i++) {
    const r = await page.request.post('/api/auth/recover', { headers: { origin: ORIGIN }, data: { email: 'limit@test.local', code: 'WRONG-' + i, password: 'password999' } });
    expect(r.status()).toBe(400);
  }
  // Even the right code waits now
  const r = await page.request.post('/api/auth/recover', { headers: { origin: ORIGIN }, data: { email: 'limit@test.local', code, password: 'password999' } });
  expect(r.status()).toBe(429);
});

test('My profile makes a new recovery code (needs the current password); the old one stops working', async ({ page }) => {
  const oldCode = await signUp(page, 'profile@test.local', 'password123');
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.fill('#login-email', 'profile@test.local');
  await page.fill('#login-password', 'password123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('#sync-bar')).toContainText('Signed in as');
  await page.goto('/#profile');
  await page.getByRole('button', { name: 'Make a new recovery code' }).click();
  await expect(page.getByText('Please type your current password.')).toBeVisible();
  await page.fill('#code-current', 'wrongpassword');
  await page.getByRole('button', { name: 'Make a new recovery code' }).click();
  await expect(page.getByText('Current password is wrong.')).toBeVisible();
  await page.fill('#code-current', 'password123');
  await page.getByRole('button', { name: 'Make a new recovery code' }).click();
  const newCode = (await page.locator('#profile-recovery-code').textContent()).trim();
  expect(newCode).toMatch(CODE);
  await page.getByRole('button', { name: 'I have saved it' }).click();
  await expect(page.locator('#profile-recovery-code')).toHaveCount(0);

  const old = await page.request.post('/api/auth/recover', { headers: { origin: ORIGIN }, data: { email: 'profile@test.local', code: oldCode, password: 'password999' } });
  expect(old.status()).toBe(400);
});

test('an account made before recovery codes is given one right after log in', async ({ page }) => {
  await signUp(page, 'old@test.local', 'password123');
  // Make it look like an older account with no code
  const { execSync } = await import('node:child_process');
  execSync('npx wrangler d1 execute church-scheduling-db --local --persist-to .wrangler/e2e --command "UPDATE coordinators SET recovery_hash = NULL, recovery_salt = NULL WHERE email = \'old@test.local\'"', { stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.fill('#login-email', 'old@test.local');
  await page.fill('#login-password', 'password123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Save your recovery code' })).toBeVisible();
  await expect(page.locator('#recovery-code')).toHaveText(CODE);
  await page.getByRole('button', { name: 'I have saved it' }).click();
  await expect(page.locator('#sync-bar')).toContainText('Signed in as Test old');

  // Only once: the next log in goes straight in
  await page.click('#logout-btn');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.fill('#login-email', 'old@test.local');
  await page.fill('#login-password', 'password123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.locator('#sync-bar')).toContainText('Signed in as Test old');
});

test('coordinators page has no admin password reset any more', async ({ page }) => {
  await page.context().addCookies((await import('node:fs')).existsSync(ADMIN_STATE) ? JSON.parse((await import('node:fs')).readFileSync(ADMIN_STATE, 'utf8')).cookies : []);
  await page.goto('/#coordinators');
  await expect(page.locator('#app-view')).toContainText(/Ruth Coordinator|Test /);
  await expect(page.getByRole('button', { name: 'Reset password' })).toHaveCount(0);
  const r = await page.request.post('/api/coordinators/2/reset-password', { headers: { origin: ORIGIN } });
  expect(r.status()).toBe(404);
});

test('wrong log in suggests signing up, and the link opens Create account', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.fill('#login-email', 'nobody@test.local');
  await page.fill('#login-password', 'wrongpassword');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Email or password is wrong.')).toBeVisible();
  const hint = page.getByRole('button', { name: 'Sign up first' });
  await expect(hint).toBeVisible();
  await hint.click();
  await expect(page.locator('#signup-form')).toBeVisible();
});

test('a later sign-up waits until another coordinator approves them', async ({ browser }) => {
  const newbie = await (await browser.newContext()).newPage();
  await newbie.request.post('/api/auth/signup', {
    headers: { origin: ORIGIN },
    data: { fullName: 'Volunteer Vince', email: 'vince@test.local', phone: '1', churchRole: 'x', password: 'password789' }
  });
  // Waiting: no roster data
  expect((await newbie.request.get('/api/state')).status()).toBe(403);
  await newbie.goto('/');
  await expect(newbie.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();

  // An active coordinator sees and approves them
  const admin = await (await browser.newContext({ storageState: ADMIN_STATE })).newPage();
  await admin.goto('/#coordinators');
  const card = admin.locator('.coord-card', { hasText: 'Volunteer Vince' });
  await expect(card).toContainText('Waiting for approval');
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card).toContainText('Active');

  await newbie.getByRole('button', { name: 'I have been approved' }).click();
  await expect(newbie.locator('#sync-bar')).toContainText('Signed in as Volunteer Vince');
  expect((await newbie.request.get('/api/state')).status()).toBe(200);
});
