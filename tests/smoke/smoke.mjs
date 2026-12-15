// Smoke test for a RUNNING portal: is it up, does it sign in, can the page be loaded.
//
//   BASE_URL=https://cards.kodesportsclub.local ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run test:smoke
//
// Used by CI after `docker compose up`, and by the deploy job right after an update, so a bad
// release is noticed in a minute instead of when someone cannot print a card. It changes nothing:
// it signs in and signs out again. Without ADMIN_PASSWORD it only checks the public parts.
import assert from 'node:assert/strict';
import test from 'node:test';

const base = (process.env.BASE_URL ?? 'http://127.0.0.1').replace(/\/$/, '');
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;

async function waitUntilUp(path, seconds = 90) {
  const deadline = Date.now() + seconds * 1000;
  let last = 'no answer';
  while (Date.now() < deadline) {
    try { const r = await fetch(base + path); if (r.ok) return r; last = `HTTP ${r.status}`; } catch (e) { last = e.message; }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`${base}${path} did not come up: ${last}`);
}

test('the API is alive and its database answers', async () => {
  const health = await waitUntilUp('/health');
  assert.equal((await health.json()).status, 'ok');
});

test('the web app is served, with a title and a root to mount on', async () => {
  const page = await waitUntilUp('/');
  assert.match(page.headers.get('content-type') ?? '', /text\/html/);
  const html = await page.text();
  assert.match(html, /<div id="root">/);
  assert.match(html, /<title>[^<]+<\/title>/);
  const asset = html.match(/(?:src|href)="(\/assets\/[^"]+\.js)"/);
  assert.ok(asset, 'the page points at its script bundle');
  assert.equal((await fetch(base + asset[1])).status, 200, 'and the bundle can be fetched');
});

test('unknown API addresses answer with the standard JSON error, not an HTML page', async () => {
  const r = await fetch(base + '/api/this-does-not-exist');
  assert.equal(r.status, 404);
  assert.equal((await r.json()).success, false);
});

test('an anonymous visitor cannot read requests', async () => {
  const r = await fetch(base + '/api/requests');
  assert.ok([401, 403].includes(r.status), `status ${r.status}`);
});

test('the Admin can sign in, see the dashboard data and sign out', { skip: !email || !password }, async () => {
  let cookie = '';
  const call = async (path, init = {}, csrf) => {
    const headers = { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}) };
    if (init.json) { headers['content-type'] = 'application/json'; init = { ...init, body: JSON.stringify(init.json) }; }
    const r = await fetch(base + path, { ...init, headers });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const token = (await call('/api/auth/csrf')).body.csrfToken;
  const login = await call('/api/auth/login', { method: 'POST', json: { email, password } }, token);
  assert.equal(login.status, 200, `sign-in failed: ${JSON.stringify(login.body)}`);
  const csrf = login.body.csrfToken;
  assert.equal((await call('/api/auth/me')).body.user.role, 'ADMIN');
  assert.equal((await call('/api/admin/dashboard')).status, 200);
  assert.equal((await call('/api/requests')).status, 200);
  assert.ok([200, 204].includes((await call('/api/auth/logout', { method: 'POST' }, csrf)).status));
  assert.equal((await call('/api/auth/me')).status, 401, 'the session really ended');
});
