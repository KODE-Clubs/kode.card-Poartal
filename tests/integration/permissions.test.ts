import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { RequestStatus } from '../../apps/api/src/generated/prisma/client.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

const printPhoto = () => sharp({ create: { width: 1112, height: 1182, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: string) {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

async function pendingHrRequest(employeeId = '3001') {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId, firstName: 'Nour', lastName: 'Salah', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR' } });
  const id = created.body.item.id as number;
  await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });
  return { coordinator, id, version: submitted.body.item.version as number };
}

test('a coordinator may only file cards for their own department', async () => {
  const other = await signIn('coordinator2');
  const wrongDepartment = await other.request('/api/requests', { method: 'POST', json: { employeeId: '4001', firstName: 'Laila', lastName: 'Adel', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR' } });
  assert.equal(wrongDepartment.status, 403);
  assert.equal(wrongDepartment.body.error.code, 'DEPARTMENT_SCOPE');
});

test('nobody but the owning coordinator can approve, print or edit out of turn', async () => {
  const { coordinator, id, version } = await pendingHrRequest();

  const selfApprove = await coordinator.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  assert.equal(selfApprove.status, 403, 'a coordinator cannot approve their own request');

  const it = await signIn('it');
  assert.equal((await it.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } })).status, 403);
  assert.equal((await it.request(`/api/requests/${id}`, { method: 'PATCH', json: { version, firstName: 'Changed' } })).status, 403, 'IT never edits card data');
  assert.equal((await it.request(`/api/requests/${id}/print`, { method: 'POST', json: { version } })).status, 409, 'a card can only be printed once it is ready');

  const hr = await signIn('hr');
  assert.equal((await hr.request(`/api/requests/${id}`, { method: 'PATCH', json: { version, firstName: 'Changed' } })).status, 403, 'HR reviews, it does not retype');
  assert.equal((await hr.request(`/api/requests/${id}/hr/return`, { method: 'POST', json: { version } })).status, 400, 'a return needs a reason');

  const otherCoordinator = await signIn('coordinator2');
  assert.equal((await otherCoordinator.request(`/api/requests/${id}`, { method: 'PATCH', json: { version, firstName: 'Changed' } })).status, 404, 'another coordinator cannot even see it exists');

  const marketing = await signIn('marketing');
  const earlyPhoto = await marketing.upload(`/api/requests/${id}/photo`, { name: 'edited.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  assert.equal(earlyPhoto.status, 409, 'Marketing cannot upload before HR has approved');
});

test('data is locked once HR has the request', async () => {
  const { coordinator, id, version } = await pendingHrRequest();
  const locked = await coordinator.request(`/api/requests/${id}`, { method: 'PATCH', json: { version, firstName: 'Changed' } });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.error.code, 'REQUEST_LOCKED');
});

test('two HR users approving the same request: the second gets a conflict', async () => {
  const { id, version } = await pendingHrRequest();
  const first = await signIn('hr');
  const second = await signIn('hr');
  const winner = await first.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  const loser = await second.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  assert.equal(winner.status, 200);
  assert.equal(loser.status, 409);
  assert.equal(loser.body.error.code, 'VERSION_CONFLICT');
  const request = await prisma.cardRequest.findUniqueOrThrow({ where: { id } });
  assert.equal(request.status, RequestStatus.PENDING_MARKETING);
  assert.equal(request.version, version + 1, 'only one approval counted');
});

test('an employee cannot have two open requests at once', async () => {
  await pendingHrRequest('5005');
  const coordinator = await signIn('coordinator');
  const duplicate = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId: '5005', firstName: 'Nour', lastName: 'Salah', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR' } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'DUPLICATE_RECORD');
});

test('the internal API is closed without the internal key', async () => {
  const anonymous = await fetch(`${server.baseUrl}/internal/stale-requests`);
  assert.equal(anonymous.status, 401);
  const wrongKey = await fetch(`${server.baseUrl}/internal/stale-requests`, { headers: { 'X-Internal-Key': 'not-the-key' } });
  assert.equal(wrongKey.status, 401);
});

test('a state-changing call without the CSRF header is refused', async () => {
  const client = new PortalClient(server.baseUrl);
  await client.login('coordinator@example.com', TEST_PASSWORD);
  const response = await fetch(`${server.baseUrl}/api/requests`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'CSRF_INVALID');
});

test('five wrong passwords lock the account, and the message never says which part was wrong', async () => {
  const client = new PortalClient(server.baseUrl);
  const csrf = await client.request('/api/auth/csrf');
  const headers = { 'content-type': 'application/json', 'x-csrf-token': csrf.body.csrfToken, cookie: (client as unknown as { cookie: string }).cookie };
  const attempt = (password: string) => fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify({ email: 'hr@example.com', password }) });
  for (let index = 0; index < 5; index += 1) assert.equal((await attempt('wrong-password')).status, 401);
  const locked = await attempt(TEST_PASSWORD);
  assert.equal(locked.status, 401, 'the account is locked even with the right password');
  const unknown = await attempt('whatever');
  assert.equal((await unknown.json()).error.message, 'Email or password is incorrect.');
  const user = await prisma.user.findUniqueOrThrow({ where: { email: 'hr@example.com' } });
  assert.ok(user.lockedUntil && user.lockedUntil > new Date());
});

test('the readiness check reports the database, and the liveness check does not need it', async () => {
  const live = await fetch(`${server.baseUrl}/healthz`);
  assert.equal(live.status, 200);
  const ready = await fetch(`${server.baseUrl}/readyz`);
  assert.equal(ready.status, 200);
  assert.equal((await ready.json()).status, 'ready');
});

test('a session is dropped once it passes the absolute timeout', async () => {
  const client = new PortalClient(server.baseUrl);
  await client.login('hr@example.com', TEST_PASSWORD);
  assert.equal((await client.request('/api/auth/me')).status, 200);
  await prisma.$executeRawUnsafe(`UPDATE "user_sessions" SET "sess" = jsonb_set("sess"::jsonb, '{startedAt}', to_jsonb($1::bigint))::json`, Date.now() - 13 * 3_600_000);
  assert.equal((await client.request('/api/auth/me')).status, 401, 'after 12 hours the user must sign in again');
});
