import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../apps/api/src/db/prisma.js';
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

/// Files a request and submits it, leaving it waiting for HR.
async function pendingHrRequest(employeeId = '9001') {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId, firstName: 'Nour', lastName: 'Salah', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR' } });
  const id = created.body.item.id as number;
  await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });
  return { coordinator, id, version: submitted.body.item.version as number };
}

test('the Admin can carry a request through every stage without being refused', async () => {
  const admin = await signIn('admin');
  const { id, version } = await pendingHrRequest();

  const approved = await admin.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  assert.equal(approved.status, 200, `HR approve as Admin: ${JSON.stringify(approved.body)}`);

  const edited = await admin.upload(`/api/requests/${id}/photo`, { name: 'edited.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  assert.equal(edited.status, 200, `Marketing photo upload as Admin: ${JSON.stringify(edited.body)}`);
  assert.equal(edited.body.photo.kind, 'EDITED', 'at the Marketing stage the Admin uploads the edited photo');
  const current = await prisma.cardRequest.findUniqueOrThrow({ where: { id }, select: { version: true } });
  const sent = await admin.request(`/api/requests/${id}/marketing/send`, { method: 'POST', json: { version: current.version } });
  assert.equal(sent.status, 200, `Marketing send as Admin: ${JSON.stringify(sent.body)}`);

  const printed = await admin.request(`/api/requests/${id}/print`, { method: 'POST', json: { version: sent.body.item.version } });
  assert.equal(printed.status, 200, `IT print as Admin: ${JSON.stringify(printed.body)}`);
  assert.equal(printed.body.item.status, 'PRINTED');
});

test('the Admin may correct a request at a stage HR cannot, and with the HR switch off', async () => {
  const admin = await signIn('admin');
  const current = await admin.request('/api/admin/settings');
  const switchedOff = await admin.request('/api/admin/settings', { method: 'PATCH', json: { ...current.body.settings, hrMayEdit: false } });
  assert.equal(switchedOff.status, 200, `switching HR editing off: ${JSON.stringify(switchedOff.body)}`);

  const { id, version } = await pendingHrRequest('9002');
  const hr = await signIn('hr');
  const hrBlocked = await hr.request(`/api/requests/${id}/hr`, { method: 'PATCH', json: { version, firstName: 'Nora' } });
  assert.equal(hrBlocked.status, 403, 'HR is refused while the switch is off');
  assert.equal(hrBlocked.body.error.code, 'HR_EDIT_DISABLED');

  const adminEdit = await admin.request(`/api/requests/${id}/hr`, { method: 'PATCH', json: { version, firstName: 'Nora' } });
  assert.equal(adminEdit.status, 200, `Admin edit with the switch off: ${JSON.stringify(adminEdit.body)}`);
  assert.equal(adminEdit.body.item.firstName, 'Nora');

  // A stage HR may never edit at: after Marketing has it.
  const approved = await admin.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version: adminEdit.body.item.version } });
  assert.equal(approved.status, 200);
  const later = await admin.request(`/api/requests/${id}/hr`, { method: 'PATCH', json: { version: approved.body.item.version, lastName: 'Salah-Din' } });
  assert.equal(later.status, 200, `Admin edit at PENDING_MARKETING: ${JSON.stringify(later.body)}`);
  assert.equal(later.body.item.lastName, 'Salah-Din');

  const audit = await prisma.requestEvent.findFirst({ where: { requestId: id, action: 'ADMIN_EDITED' } });
  assert.ok(audit, 'an Admin edit is recorded as ADMIN_EDITED, not HR_EDITED');
  assert.equal(audit.actorRole, 'ADMIN');
});

test('the Admin may file a request for a department they are not assigned to', async () => {
  const admin = await signIn('admin');
  const created = await admin.request('/api/requests', { method: 'POST', json: { employeeId: '9003', firstName: 'Omar', lastName: 'Hany', jobTitleId: people.designerTitle.id, departmentId: people.marketingDept.id, staffLevel: 'MANAGER' } });
  assert.equal(created.status, 201, `Admin files a request: ${JSON.stringify(created.body)}`);
  assert.equal(created.body.item.departmentId, people.marketingDept.id);

  // A coordinator is still held to their own department.
  const other = await signIn('coordinator');
  const wrong = await other.request('/api/requests', { method: 'POST', json: { employeeId: '9004', firstName: 'Laila', lastName: 'Adel', jobTitleId: people.designerTitle.id, departmentId: people.marketingDept.id, staffLevel: 'WHITE_COLLAR' } });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.error.code, 'DEPARTMENT_SCOPE');
});

test('a returned request carries its reason back to the coordinator', async () => {
  const { coordinator, id, version } = await pendingHrRequest('9005');
  const hr = await signIn('hr');
  const returned = await hr.request(`/api/requests/${id}/hr/return`, { method: 'POST', json: { version, reason: 'The employee ID has a typo: it should end 9105.' } });
  assert.equal(returned.status, 200);

  const mine = await coordinator.request('/api/requests');
  const item = (mine.body.items as { id: number; status: string; returnReason: string | null }[]).find((row) => row.id === id);
  assert.ok(item, 'the coordinator sees their own request');
  assert.equal(item.status, 'RETURNED');
  assert.equal(item.returnReason, 'The employee ID has a typo: it should end 9105.', 'the reason reaches the coordinator');

  // Resubmitting clears it, so an old message cannot linger on a fixed request.
  const fixed = await coordinator.request(`/api/requests/${id}`, { method: 'PATCH', json: { version: returned.body.item.version, employeeId: '9105' } });
  const resubmitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: fixed.body.item.version } });
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.body.item.returnReason, null);
});
