// The password rules of 8 December 2026: a new account starts with a default password, the person
// must choose their own at the first sign-in (the API refuses everything else until then), anyone
// can change their password from Settings, and an Admin reset forces a new change.
import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { env } from '../../apps/api/src/config/env.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(email: string, password = TEST_PASSWORD) {
  const client = new PortalClient(server.baseUrl);
  await client.login(email, password);
  return client;
}

async function createWithDefault(admin: PortalClient, email = 'new.person@example.com') {
  const created = await admin.request('/api/admin/users', { method: 'POST', json: { name: 'New Person', email, role: 'COORDINATOR', departmentId: people.clubOps.id } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return created;
}

test('a new account without a typed password gets the default one, and the Admin is told it', async () => {
  const admin = await signIn('admin@example.com');
  const created = await createWithDefault(admin);
  assert.equal(created.body.initialPassword, env.DEFAULT_USER_PASSWORD);
  assert.equal(created.body.item.mustChangePassword, true);
  assert.equal(created.body.item.passwordHash, undefined);

  const typed = await admin.request('/api/admin/users', { method: 'POST', json: { name: 'Typed Person', email: 'typed@example.com', password: 'abcdef', role: 'HR', departmentId: null } });
  assert.equal(typed.status, 201);
  assert.equal(typed.body.initialPassword, null, 'a password the Admin typed is not echoed back');
  assert.equal(typed.body.item.mustChangePassword, true, 'it is still temporary');
});

test('until the person chooses their own password, the API lets them do nothing else', async () => {
  const admin = await signIn('admin@example.com');
  await createWithDefault(admin);
  const person = await signIn('new.person@example.com', env.DEFAULT_USER_PASSWORD);

  const me = await person.request('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.mustChangePassword, true);

  for (const path of ['/api/requests', '/api/requests/departments', '/api/support/contact']) {
    const refused = await person.request(path);
    assert.equal(refused.status, 403, path);
    assert.equal(refused.body.error.code, 'PASSWORD_CHANGE_REQUIRED', path);
  }

  const changed = await person.request('/api/auth/change-password', { method: 'POST', json: { currentPassword: env.DEFAULT_USER_PASSWORD, newPassword: 'my-own-pass' } });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.user.mustChangePassword, false);
  assert.equal((await person.request('/api/requests')).status, 200, 'the same session now works');

  const again = await signIn('new.person@example.com', 'my-own-pass');
  assert.equal((await again.request('/api/auth/me')).body.user.mustChangePassword, false);
  const old = new PortalClient(server.baseUrl);
  await old.prepareCsrf();
  assert.equal((await old.request('/api/auth/login', { method: 'POST', json: { email: 'new.person@example.com', password: env.DEFAULT_USER_PASSWORD } })).status, 401, 'the default password no longer works');

  const audit = await prisma.auditLog.findFirst({ where: { action: 'USER_PASSWORD_CHANGED' } });
  assert.ok(audit, 'the change is in the audit log');
});

test('changing a password checks the current one and refuses a weak or unchanged new one', async () => {
  const coordinator = await signIn('coordinator@example.com');
  const change = (json: unknown) => coordinator.request('/api/auth/change-password', { method: 'POST', json });

  const wrong = await change({ currentPassword: 'not-my-password', newPassword: 'brand-new' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'CURRENT_PASSWORD_INCORRECT');

  const short = await change({ currentPassword: TEST_PASSWORD, newPassword: 'abc' });
  assert.equal(short.status, 400);
  assert.equal(short.body.error.code, 'VALIDATION_ERROR');

  const same = await change({ currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD });
  assert.equal(same.status, 400);
  assert.equal(same.body.error.code, 'PASSWORD_UNCHANGED');

  const ok = await change({ currentPassword: TEST_PASSWORD, newPassword: 'abcdef' });
  assert.equal(ok.status, 200, 'six characters are accepted');

  const anonymous = new PortalClient(server.baseUrl);
  await anonymous.prepareCsrf();
  assert.equal((await anonymous.request('/api/auth/change-password', { method: 'POST', json: { currentPassword: 'x', newPassword: 'abcdef' } })).status, 401);
});

test('a password change signs the account out everywhere else, but keeps the current session', async () => {
  const laptop = await signIn('hr@example.com');
  const phone = await signIn('hr@example.com');
  assert.equal((await phone.request('/api/requests')).status, 200);

  const changed = await laptop.request('/api/auth/change-password', { method: 'POST', json: { currentPassword: TEST_PASSWORD, newPassword: 'hr-new-password' } });
  assert.equal(changed.status, 200);
  assert.equal((await laptop.request('/api/requests')).status, 200, 'the session that changed it stays signed in');
  assert.equal((await phone.request('/api/requests')).status, 401, 'the other session is signed out');
});

test('an Admin reset signs the person out and makes them choose a new password again', async () => {
  const admin = await signIn('admin@example.com');
  const coordinator = await signIn('coordinator@example.com');
  assert.equal((await coordinator.request('/api/requests')).status, 200);

  const reset = await admin.request(`/api/admin/users/${people.coordinator.id}`, { method: 'PATCH', json: { password: 'temp-123' } });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal(reset.body.item.mustChangePassword, true);
  assert.equal((await coordinator.request('/api/requests')).status, 401, 'the open session is ended');

  const back = await signIn('coordinator@example.com', 'temp-123');
  assert.equal((await back.request('/api/requests')).body.error.code, 'PASSWORD_CHANGE_REQUIRED');
});

test('only the roles that upload photos can send one, so nobody else can push a large file at the API', async () => {
  const hr = await signIn('hr@example.com');
  const response = await hr.upload('/api/requests/1/photo', { name: 'x.jpg', type: 'image/jpeg', bytes: Buffer.alloc(1024) });
  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'FORBIDDEN');
});

test('an unknown email and a wrong password get the same answer', async () => {
  const client = new PortalClient(server.baseUrl);
  await client.prepareCsrf();
  const unknown = await client.request('/api/auth/login', { method: 'POST', json: { email: 'nobody@example.com', password: 'whatever1' } });
  const wrong = await client.request('/api/auth/login', { method: 'POST', json: { email: 'it@example.com', password: 'whatever1' } });
  assert.equal(unknown.status, 401);
  assert.deepEqual(unknown.body.error, wrong.body.error);
});
