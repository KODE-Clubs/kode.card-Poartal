import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { env } from '../../apps/api/src/config/env.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from '../integration/helpers.js';

/// This file runs in its own process with the production-like limits, because the other database
/// tests need to sign in far more often than a real user ever would.
let server: Awaited<ReturnType<typeof startTestServer>>;

before(async () => { server = await startTestServer(); await resetDatabase(); await seedPeople(); });
after(async () => { await server.close(); await prisma.$disconnect(); });

test('wrong passwords are throttled per account, not per address', async () => {
  assert.equal(env.RATE_LIMIT_LOGIN_PER_ACCOUNT, 5, 'this test expects the documented per-account limit');
  assert.equal(env.RATE_LIMIT_LOGIN_PER_IP > env.RATE_LIMIT_LOGIN_PER_ACCOUNT, true, 'the per-address cap must be the higher of the two');

  const client = new PortalClient(server.baseUrl);
  await client.prepareCsrf();
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = await client.request('/api/auth/login', { method: 'POST', json: { email: 'it@example.com', password: 'wrong-password' } });
    statuses.push(result.status);
  }
  // Five failures are allowed, so the rest come back as 429.
  assert.equal(statuses.filter((status) => status === 429).length >= 2, true, `expected throttling, got ${statuses.join(',')}`);

  // The limit is per account, so another person on the same address is unaffected: twelve bad
  // attempts on one account must not shut the office out.
  const other = new PortalClient(server.baseUrl);
  await other.login('hr@example.com', TEST_PASSWORD);
});

test('signing in successfully does not use up the allowance', async () => {
  // Only failures count, so a person who signs in and out repeatedly is never throttled.
  const client = new PortalClient(server.baseUrl);
  for (let attempt = 0; attempt < env.RATE_LIMIT_LOGIN_PER_ACCOUNT + 3; attempt += 1) {
    await client.login('marketing@example.com', TEST_PASSWORD);
  }
});
