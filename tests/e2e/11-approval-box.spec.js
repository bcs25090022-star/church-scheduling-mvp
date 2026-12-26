import { test, expect, ADMIN_STATE, ORIGIN, openAsAdmin } from './helpers.js';

test('a coordinator sees who is waiting for approval, and can review them', async ({ browser }) => {
  const newbie = await browser.newContext();
  await newbie.request.post('/api/auth/signup', {
    headers: { origin: ORIGIN },
    data: { fullName: 'Waiting Wendy', email: 'wendy@test.local', phone: '1', churchRole: 'x', password: 'password789' }
  });
  const page = await (await browser.newContext({ storageState: ADMIN_STATE })).newPage();
  await openAsAdmin(page);
  // Approve everyone left over from other tests, so only Wendy is waiting
  const { coordinators } = await (await page.request.get('/api/coordinators')).json();
  for (const c of coordinators.filter((x) => x.status === 'pending' && x.fullName !== 'Waiting Wendy')) {
    await page.request.post('/api/coordinators/' + c.id + '/approve', { headers: { origin: ORIGIN } });
  }
  await page.reload();
  const box = page.locator('#approval-box');
  await expect(box).toContainText('Waiting Wendy is waiting for approval.');
  await box.getByRole('link', { name: 'Review' }).click();
  await expect(box).toBeHidden();
  const card = page.locator('.coord-card', { hasText: 'Waiting Wendy' });
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(card).toContainText('Active');
  await page.click('a[data-route=roster]');
  await expect(box).toBeHidden();
});
