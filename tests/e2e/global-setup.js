// Creates the first coordinator (who becomes Admin) and saves the signed-in
// browser state, so each test can start already logged in.
import { request } from '@playwright/test';
import { ADMIN, ADMIN_STATE } from './helpers.js';

export default async function globalSetup(config) {
  const baseURL = config.projects[0].use.baseURL;
  const ctx = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
  const res = await ctx.post('/api/auth/signup', {
    data: { fullName: ADMIN.name, email: ADMIN.email, phone: '012-345 6789', churchRole: 'Coordinator', services: [0, 1], password: ADMIN.password }
  });
  if (res.status() !== 201) throw new Error('Admin sign-up failed: ' + res.status() + ' ' + (await res.text()));
  await ctx.storageState({ path: ADMIN_STATE });
  await ctx.dispose();
}
