import { test, expect, ADMIN, ORIGIN } from './helpers.js';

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

test('a new coordinator creates an account', async ({ page }) => {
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
  await expect(page.locator('#sync-bar')).toContainText('Signed in as Ruth Coordinator');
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
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByText(/Email or password is wrong|Too many tries/)).toBeVisible();
  }
  await page.fill('#login-email', 'lock@test.local');
  await page.fill('#login-password', 'rightpassword');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Too many tries. Wait 15 minutes, then try again.')).toBeVisible();
});

test('forgot password sends a reset link that sets a new password', async ({ page }) => {
  await page.request.post('/api/auth/signup', {
    headers: { origin: ORIGIN },
    data: { fullName: 'Reset Test', email: 'reset@test.local', phone: '1', churchRole: 'x', password: 'oldpassword' }
  });
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: /^Admin/ }).click();
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.locator('input[type=email]:visible').fill('reset@test.local');
  await page.locator('button:visible', { hasText: /send|email/i }).first().click();
  await expect(page.getByText('If that email has an account, we have sent a reset link.', { exact: false })).toBeVisible();

  const outbox = await (await page.request.get('/api/dev/outbox')).json();
  const mail = JSON.stringify(outbox);
  const link = /https?:\/\/[^\s"\\]+reset[^\s"\\]*/.exec(mail);
  expect(link, 'reset link in the email').not.toBeNull();
  await page.goto(link[0]);
  const pw = page.locator('input[type=password]:visible');
  await pw.nth(0).fill('newpassword1');
  await pw.nth(1).fill('newpassword1');
  await page.locator('button:visible', { hasText: /save|set|change|reset/i }).first().click();

  // The new password works (checked on the server, so the page's own state does not matter)
  await expect(async () => {
    const res = await page.request.post('/api/auth/login', {
      headers: { origin: ORIGIN },
      data: { email: 'reset@test.local', password: 'newpassword1' }
    });
    expect(res.status()).toBe(200);
  }).toPass({ timeout: 10000 });
});
