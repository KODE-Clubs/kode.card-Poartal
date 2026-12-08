import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { PhotoKind, RequestStatus } from '../../apps/api/src/generated/prisma/client.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

const printPhoto = (width = 1112, height = 1182) => sharp({ create: { width, height, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); });
after(async () => { await server.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: 'coordinator' | 'coordinator2' | 'hr' | 'marketing' | 'it' | 'admin') {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

async function openRequest(employeeId = '1001') {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId, firstName: 'Sara', lastName: 'Ahmed', jobTitleId: people.supervisorTitle.id, departmentId: people.clubOps.id, staffLevel: 'SUPERVISOR_SENIOR' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.item.id as number;
  const photo = await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  assert.equal(photo.status, 200, JSON.stringify(photo.body));
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  return { coordinator, id, version: submitted.body.item.version as number };
}

test('one card walks from submitted to printed, and every step is audited', async () => {
  const { id, version } = await openRequest();

  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.item.status, RequestStatus.PENDING_MARKETING);

  const marketing = await signIn('marketing');
  const edited = await marketing.upload(`/api/requests/${id}/photo`, { name: 'edited.jpg', type: 'image/jpeg', bytes: await printPhoto() });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const sent = await marketing.request(`/api/requests/${id}/marketing/send`, { method: 'POST', json: { version: approved.body.item.version } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  // Marketing's Send puts the card straight in IT's queue: the PDF is built when IT asks for it.
  assert.equal(sent.body.item.status, RequestStatus.READY_TO_PRINT);

  const it = await signIn('it');
  const queue = await it.request('/api/requests');
  const ready = queue.body.items.find((item: { id: number }) => item.id === id);
  const printed = await it.request(`/api/requests/${id}/print`, { method: 'POST', json: { version: ready.version } });
  assert.equal(printed.status, 200, JSON.stringify(printed.body));
  assert.equal(printed.body.item.status, RequestStatus.PRINTED);

  const events = await prisma.requestEvent.findMany({ where: { requestId: id }, orderBy: { id: 'asc' }, select: { action: true, fromStatus: true, toStatus: true } });
  assert.deepEqual(events.map((event) => event.action), [
    'PHOTO_UPLOADED_ORIGINAL', 'PENDING_HR', 'PENDING_MARKETING', 'PHOTO_UPLOADED_EDITED', 'READY_TO_PRINT', 'PRINTED',
  ]);
  const notifications = await prisma.notification.findMany({ where: { requestId: id }, orderBy: { id: 'asc' }, select: { event: true, idempotencyKey: true } });
  assert.deepEqual(notifications.map((row) => row.event), [
    'request.submitted', 'request.hr_approved', 'request.ready_to_print', 'request.printed',
  ]);
  assert.equal(new Set(notifications.map((row) => row.idempotencyKey)).size, notifications.length, 'every outbox row gets its own key');
});

test('both photo versions are kept, and Marketing can fetch the untouched original', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version } });
  const marketing = await signIn('marketing');
  await marketing.upload(`/api/requests/${id}/photo`, { name: 'edited.jpg', type: 'image/jpeg', bytes: await printPhoto(1112, 1182) });
  void approved;

  const photos = await prisma.photoAsset.findMany({ where: { requestId: id }, orderBy: { id: 'asc' } });
  assert.deepEqual(photos.map((photo) => photo.kind), [PhotoKind.ORIGINAL, PhotoKind.EDITED]);
  assert.ok(photos.every((photo) => photo.width >= 1000), 'photos are stored at full resolution');
  assert.notEqual(photos[0]!.storageKey, photos[1]!.storageKey, 'the edited photo never overwrites the original');

  const original = await marketing.request(`/api/requests/${id}/photo?kind=original&download=1`);
  assert.equal(original.status, 200);
});

/// Every photo is accepted now, whatever its size or shape, and the card crops it (owner's
/// instruction, 24 November 2026). A small one is flagged rather than refused.
test('a photo below print resolution is accepted and flagged, and a submit without one is refused', async () => {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId: '2002', firstName: 'Omar', lastName: 'Fathy', jobTitleId: people.lifeguardTitle.id, departmentId: people.clubOps.id, staffLevel: 'BLUE_COLLAR' } });

  const noPhotoYet = await coordinator.request(`/api/requests/${created.body.item.id}/submit`, { method: 'POST', json: { version: 1 } });
  assert.equal(noPhotoYet.status, 409, 'a request cannot be submitted without a photo');

  const small = await coordinator.upload(`/api/requests/${created.body.item.id}/photo`, { name: 'small.jpg', type: 'image/jpeg', bytes: await printPhoto(470, 500) });
  assert.equal(small.status, 200, JSON.stringify(small.body));
  assert.equal(small.body.photo.belowPrintSize, true, 'it is accepted, and reported as soft for print');

  const submitted = await coordinator.request(`/api/requests/${created.body.item.id}/submit`, { method: 'POST', json: { version: 1 } });
  assert.equal(submitted.status, 200, 'a small photo does not block the request');
});

test('a returned request can be corrected by its coordinator and sent to HR again', async () => {
  const { id, version } = await openRequest();
  const hr = await signIn('hr');
  const returned = await hr.request(`/api/requests/${id}/hr/return`, { method: 'POST', json: { version, reason: 'The family name is misspelled.' } });
  assert.equal(returned.status, 200, JSON.stringify(returned.body));
  assert.equal(returned.body.item.status, RequestStatus.RETURNED);
  assert.equal(returned.body.item.returnReason, 'The family name is misspelled.');

  const coordinator = await signIn('coordinator');
  const fixed = await coordinator.request(`/api/requests/${id}`, { method: 'PATCH', json: { version: returned.body.item.version, lastName: 'Ahmed-Fouad' } });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
  assert.equal(fixed.body.item.lastName, 'Ahmed-Fouad');
  assert.equal(fixed.body.item.status, RequestStatus.RETURNED, 'an edit does not move the request');
  assert.equal(fixed.body.item.returnReason, 'The family name is misspelled.', 'the reason stays visible while it is still returned');

  const resubmitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: fixed.body.item.version } });
  assert.equal(resubmitted.status, 200, JSON.stringify(resubmitted.body));
  assert.equal(resubmitted.body.item.status, RequestStatus.PENDING_HR);

  const edit = await prisma.requestEvent.findFirst({ where: { requestId: id, action: 'REQUEST_EDITED' } });
  assert.ok(edit, 'the correction is audited');
  assert.equal((edit!.beforeData as Record<string, unknown>)['lastName'], 'Ahmed');
  assert.equal((edit!.afterData as Record<string, unknown>)['lastName'], 'Ahmed-Fouad');
});
