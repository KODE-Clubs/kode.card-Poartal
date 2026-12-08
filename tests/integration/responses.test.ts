import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { ERROR_CATALOG } from '../../apps/api/src/common/responses/error-response.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

/// Every answer has the same envelope: `success` plus a `message` a person can read, and on
/// failure an `error.code` from the catalogue, a readable message, per-field `details` for
/// validation, and the `requestId` to quote to support.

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

const card = () => ({ firstName: 'Nour', lastName: 'Salah', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR' });

test('a staff ID with letters is refused by the API with a per-field message', async () => {
  const coordinator = await signIn('coordinator');
  const result = await coordinator.request('/api/requests', { method: 'POST', json: { ...card(), employeeId: 'K-7001' } });
  assert.equal(result.status, 400);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  assert.equal(result.body.error.message, 'Staff ID must contain numbers only (0-9).', 'the headline names the real problem');
  assert.deepEqual(result.body.error.details, [{ field: 'employeeId', message: 'Staff ID must contain numbers only (0-9).' }]);
  assert.equal(typeof result.body.requestId, 'string');
  assert.equal(await prisma.cardRequest.count(), 0, 'nothing was saved');
});

test('several bad fields are all listed, each with its own sentence', async () => {
  const coordinator = await signIn('coordinator');
  const result = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId: '12a', firstName: '', lastName: 'Salah', jobTitleId: '', departmentId: people.clubOps.id, staffLevel: 'CHIEF' } });
  assert.equal(result.status, 400);
  const fields = result.body.error.details.map((detail: { field: string }) => detail.field).sort();
  assert.deepEqual(fields, ['employeeId', 'firstName', 'jobTitleId', 'staffLevel']);
  for (const detail of result.body.error.details) assert.doesNotMatch(detail.message, /^(Invalid|Too small|Expected)/, 'no developer jargon reaches the screen');
});

test('a success carries success: true, a message and the usual payload keys', async () => {
  const coordinator = await signIn('coordinator');
  const result = await coordinator.request('/api/requests', { method: 'POST', json: { ...card(), employeeId: '7001' } });
  assert.equal(result.status, 201);
  assert.equal(result.body.success, true);
  assert.match(result.body.message, /Draft request #\d+ created for ID#7001\./);
  assert.equal(result.body.item.employeeId, 'ID#7001', 'payload keys stay where the screens read them');
});

test('errors use the catalogue status and code, and echo the request id header', async () => {
  const coordinator = await signIn('coordinator');
  const missing = await coordinator.request('/api/requests/999999');
  assert.equal(missing.status, ERROR_CATALOG.REQUEST_NOT_FOUND.status);
  assert.equal(missing.body.error.code, 'REQUEST_NOT_FOUND');
  assert.equal(missing.body.error.message, ERROR_CATALOG.REQUEST_NOT_FOUND.message);

  // The X-Request-Id header and the body's requestId are the same id, so a screenshot is enough.
  const raw = await fetch(`${server.baseUrl}/api/nothing-here`);
  const rawBody = await raw.json() as { requestId: string };
  assert.equal(raw.headers.get('x-request-id'), rawBody.requestId);

  const unknownRoute = await coordinator.request('/api/nothing-here');
  assert.equal(unknownRoute.status, 404);
  assert.equal(unknownRoute.body.error.code, 'NOT_FOUND');

  const badJson = await coordinator.request('/api/requests', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error.code, 'INVALID_JSON');
});

test('signing in with a wrong password gives one plain message and no hint which part was wrong', async () => {
  const client = new PortalClient(server.baseUrl);
  await client.prepareCsrf();
  const result = await client.request('/api/auth/login', { method: 'POST', json: { email: 'hr@example.com', password: 'wrong-password' } });
  assert.equal(result.status, 401);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error.code, 'LOGIN_FAILED');
  assert.equal(result.body.error.message, 'Email or password is incorrect.');
});
