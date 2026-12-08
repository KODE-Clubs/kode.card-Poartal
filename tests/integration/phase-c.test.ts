import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { RequestStatus } from '../../apps/api/src/generated/prisma/client.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

const staffPhoto = () => sharp({ create: { width: 1112, height: 1182, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: 'coordinator' | 'hr' | 'marketing' | 'it' | 'admin') {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

async function setHrMayEdit(value: boolean) {
  const admin = await signIn('admin');
  const current = await admin.request('/api/admin/settings');
  const saved = await admin.request('/api/admin/settings', { method: 'PATCH', json: { ...current.body.settings, hrMayEdit: value } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
}

async function submitted(employeeId = '7001') {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: {
    employeeId, firstName: 'Sara', lastName: 'Ahmed', jobTitleId: people.coachTitle.id,
    departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR',
  } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.item.id as number;
  const uploaded = await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  const sent = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: uploaded.body.item.version } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  return { coordinator, id, version: sent.body.item.version as number };
}

test('a request can only use a job title that belongs to its department', async () => {
  const coordinator = await signIn('coordinator');
  const wrongDepartment = await coordinator.request('/api/requests', { method: 'POST', json: {
    employeeId: '7100', firstName: 'Omar', lastName: 'Fathy', jobTitleId: people.designerTitle.id,
    departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR',
  } });
  assert.equal(wrongDepartment.status, 400, JSON.stringify(wrongDepartment.body));
  assert.equal(wrongDepartment.body.error.code, 'JOB_TITLE_INVALID');

  // A hidden title cannot be chosen either.
  await prisma.jobTitle.update({ where: { id: people.coachTitle.id }, data: { active: false } });
  const hidden = await coordinator.request('/api/requests', { method: 'POST', json: {
    employeeId: '7101', firstName: 'Omar', lastName: 'Fathy', jobTitleId: people.coachTitle.id,
    departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR',
  } });
  assert.equal(hidden.status, 400, JSON.stringify(hidden.body));

  const list = await coordinator.request(`/api/requests/job-titles?departmentId=${people.clubOps.id}`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items.map((item: { name: string }) => item.name).sort(), ['Front Desk Supervisor', 'Lifeguard'], 'only the active titles of that department');
});

test('a job title added in the Admin console must name its department', async () => {
  const admin = await signIn('admin');
  const missing = await admin.request('/api/admin/job-titles', { method: 'POST', json: { name: 'Physiotherapist' } });
  assert.equal(missing.status, 400, JSON.stringify(missing.body));

  const created = await admin.request('/api/admin/job-titles', { method: 'POST', json: { name: 'Physiotherapist', departmentId: people.clubOps.id } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const duplicate = await admin.request('/api/admin/job-titles', { method: 'POST', json: { name: 'Physiotherapist', departmentId: people.clubOps.id } });
  assert.equal(duplicate.status, 409, 'the same title twice in one department is refused');

  const coordinator = await signIn('coordinator');
  const denied = await coordinator.request('/api/admin/job-titles', { method: 'POST', json: { name: 'Anything', departmentId: people.clubOps.id } });
  assert.equal(denied.status, 403, 'only the Admin manages job titles');
});

test('HR may correct a request only while the Admin switch is on', async () => {
  await setHrMayEdit(false);
  const { id, version } = await submitted('7002');
  const hr = await signIn('hr');
  const blocked = await hr.request(`/api/requests/${id}/hr`, { method: 'PATCH', json: { version, firstName: 'Sarah' } });
  assert.equal(blocked.status, 403, JSON.stringify(blocked.body));
  assert.equal(blocked.body.error.code, 'HR_EDIT_DISABLED');

  await setHrMayEdit(true);
  const corrected = await hr.request(`/api/requests/${id}/hr`, { method: 'PATCH', json: { version, firstName: 'Sarah', jobTitleId: people.lifeguardTitle.id } });
  assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
  assert.equal(corrected.body.item.firstName, 'Sarah');
  assert.equal(corrected.body.item.jobTitle, 'Lifeguard', 'the printed title follows the chosen job title');
  assert.equal(corrected.body.item.status, RequestStatus.PENDING_HR, 'a correction does not move the request');

  const audit = await prisma.requestEvent.findFirst({ where: { requestId: id, action: 'HR_EDITED' } });
  assert.ok(audit, 'the correction is audited');

  // Once HR has approved it, the request is no longer theirs to change.
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version: corrected.body.item.version } });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const tooLate = await hr.request(`/api/requests/${id}/hr`, { method: 'PATCH', json: { version: approved.body.item.version, firstName: 'Sara' } });
  assert.equal(tooLate.status, 409, JSON.stringify(tooLate.body));
});

/// Retouching is optional since 24 November 2026: Send works with the coordinator's own photo.
/// The queue still reports whether an edited photo is in, so the button can say which it will use.
test("Marketing can Send with or without a retouched photo, and Send puts the card in IT's queue", async () => {
  const { id, version } = await submitted('7003');
  const hr = await signIn('hr');
  await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });

  const marketing = await signIn('marketing');
  const queueBefore = await marketing.request('/api/requests');
  assert.equal(queueBefore.body.items.find((item: { id: number }) => item.id === id).hasEditedPhoto, false);

  const uploaded = await marketing.upload(`/api/requests/${id}/photo`, { name: 'edited.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  const queueAfter = await marketing.request('/api/requests');
  assert.equal(queueAfter.body.items.find((item: { id: number }) => item.id === id).hasEditedPhoto, true, 'the Send button needs to know the photo is in');

  const sent = await marketing.request(`/api/requests/${id}/marketing/send`, { method: 'POST', json: { version: uploaded.body.item.version } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.item.status, RequestStatus.READY_TO_PRINT);
});

test('Marketing can Send a card it never retouched', async () => {
  const { id, version } = await submitted('7013');
  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });

  const marketing = await signIn('marketing');
  const queue = await marketing.request('/api/requests');
  assert.equal(queue.body.items.find((item: { id: number }) => item.id === id).hasEditedPhoto, false, 'nothing was retouched');

  const sent = await marketing.request(`/api/requests/${id}/marketing/send`, { method: 'POST', json: { version: approved.body.item.version } });
  assert.equal(sent.status, 200, `Send with no edited photo: ${JSON.stringify(sent.body)}`);
  assert.equal(sent.body.item.status, RequestStatus.READY_TO_PRINT);

  // IT gets the coordinator's own photo, so the card still prints.
  const it = await signIn('it');
  const photo = await it.request(`/api/requests/${id}/photo`);
  assert.equal(photo.status, 200, 'the card has a photo to print');
});

test('only IT and the Admin may ask for a card file, and only for a card that is ready', async () => {
  const { id } = await submitted('7004');

  const coordinator = await signIn('coordinator');
  const denied = await coordinator.request('/api/requests/print-file', { method: 'POST', json: { ids: [id] } });
  assert.equal(denied.status, 403, JSON.stringify(denied.body));

  const it = await signIn('it');
  const notReady = await it.request('/api/requests/print-file', { method: 'POST', json: { ids: [id] } });
  assert.equal(notReady.status, 404, JSON.stringify(notReady.body));
  assert.equal(notReady.body.error.code, 'CARD_NOT_PRINTABLE', 'a card still with HR is not printable');

  const empty = await it.request('/api/requests/print-file', { method: 'POST', json: { ids: [] } });
  assert.equal(empty.status, 400, 'at least one card must be chosen');
  const tooMany = await it.request('/api/requests/print-file', { method: 'POST', json: { ids: Array.from({ length: 51 }, (_, index) => index + 1) } });
  assert.equal(tooMany.status, 400, 'a single PDF is capped so one click cannot tie up the renderer');
});
