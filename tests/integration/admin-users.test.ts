import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: string) {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

// The create route used to spread the parsed body straight into prisma.user.create, which
// included the plain `password` field. Prisma rejected the unknown column, so every attempt to
// add a user failed with a 500. This test fails if that ever comes back.
test('an Admin can add a user, and the new user can sign in', async () => {
  const admin = await signIn('admin');
  const created = await admin.request('/api/admin/users', {
    method: 'POST',
    json: { name: 'Mariam Fathy', email: 'Mariam.Fathy@example.com', password: 'NewCoordinator!2026', role: 'COORDINATOR', departmentId: people.clubOps.id },
  });

  assert.equal(created.status, 201, `expected 201, got ${created.status} ${JSON.stringify(created.body)}`);
  assert.equal(created.body.item.role, 'COORDINATOR');
  assert.equal(created.body.item.email, 'mariam.fathy@example.com', 'the email is stored lower case');
  assert.equal(created.body.item.active, true);
  assert.equal(created.body.item.password, undefined, 'no password is echoed back');

  const stored = await prisma.user.findUniqueOrThrow({ where: { email: 'mariam.fathy@example.com' } });
  assert.notEqual(stored.passwordHash, 'NewCoordinator!2026', 'the password is hashed, never stored as typed');
  assert.ok(stored.passwordHash.startsWith('$argon2id$'));

  const newUser = new PortalClient(server.baseUrl);
  await newUser.login('mariam.fathy@example.com', 'NewCoordinator!2026');
  const me = await newUser.request('/api/auth/me');
  assert.equal(me.body.user.role, 'COORDINATOR');

  const audit = await prisma.auditLog.findFirst({ where: { action: 'ADMIN_USER_CREATED', entityId: String(created.body.item.id) } });
  assert.ok(audit, 'the creation is written to the audit log');
});

test('adding a user is refused for a duplicate email, a short password and a non-Admin', async () => {
  const admin = await signIn('admin');
  const body = { name: 'Mariam Fathy', email: 'mariam@example.com', password: 'NewCoordinator!2026', role: 'COORDINATOR', departmentId: people.clubOps.id };

  assert.equal((await admin.request('/api/admin/users', { method: 'POST', json: body })).status, 201);

  const duplicate = await admin.request('/api/admin/users', { method: 'POST', json: body });
  assert.equal(duplicate.status, 409, `a repeated email is refused, got ${duplicate.status}`);

  const shortPassword = await admin.request('/api/admin/users', { method: 'POST', json: { ...body, email: 'other@example.com', password: 'short' } });
  assert.equal(shortPassword.status, 400);

  const coordinator = await signIn('coordinator');
  const notAdmin = await coordinator.request('/api/admin/users', { method: 'POST', json: { ...body, email: 'third@example.com' } });
  assert.equal(notAdmin.status, 403);
});
