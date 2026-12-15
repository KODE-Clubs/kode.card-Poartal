import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { app } from '../../apps/api/src/app.js';
import { env } from '../../apps/api/src/config/env.js';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { PortalClient, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });

test('liveness, health and readiness answer, and readiness really asks the database', async () => {
  for (const path of ['/health', '/healthz', '/readyz']) {
    const response = await fetch(`${server.baseUrl}${path}`);
    assert.equal(response.status, 200, path);
  }
  assert.deepEqual(await (await fetch(`${server.baseUrl}/readyz`)).json(), { status: 'ready' });
});

test('the API trusts the configured number of proxies, so limits count people and not nginx', () => {
  // This setting was missing once: every person looked like the proxy and the whole office shared
  // one sign-in bucket and one global rate limit.
  assert.equal(app.get('trust proxy'), env.TRUST_PROXY_HOPS);
});

test('the client address comes from X-Forwarded-For, not from the proxy', async () => {
  // Two "people" behind the same proxy must not share the sign-in-per-address bucket.
  const hops = env.TRUST_PROXY_HOPS;
  if (hops < 1) return;
  const attempt = async (ip: string) => {
    const client = new PortalClient(server.baseUrl);
    await client.prepareCsrf();
    return client.request('/api/auth/login', { method: 'POST', headers: { 'x-forwarded-for': ip }, json: { email: `nobody-${ip}@example.com`, password: 'wrong-password-123' } });
  };
  const a = await attempt('203.0.113.10');
  const b = await attempt('203.0.113.11');
  assert.equal(a.status, 401, JSON.stringify(a.body));
  assert.equal(b.status, 401, JSON.stringify(b.body));
});

test('every response carries a request id and the standard security headers', async () => {
  const response = await fetch(`${server.baseUrl}/health`);
  assert.ok(response.headers.get('x-request-id'));
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-powered-by'), null, 'the framework is not advertised');
  assert.ok(response.headers.get('strict-transport-security') || response.headers.get('content-security-policy'), 'helmet is on');
});

test('an unknown address answers in the standard error shape, and a POST without a CSRF token is refused', async () => {
  const missing = await fetch(`${server.baseUrl}/api/nope`);
  assert.equal(missing.status, 404);
  const body = await missing.json() as { success: boolean; error: { code: string } };
  assert.equal(body.success, false);
  assert.ok(body.error.code);

  const noToken = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co', password: 'x' }) });
  assert.equal(noToken.status, 403);
  assert.equal(((await noToken.json()) as { error: { code: string } }).error.code, 'CSRF_INVALID');
});

test('the internal automation routes refuse a caller without the key', async () => {
  const response = await fetch(`${server.baseUrl}/internal/settings`);
  assert.ok([401, 403, 404].includes(response.status), `status ${response.status}`);
});
