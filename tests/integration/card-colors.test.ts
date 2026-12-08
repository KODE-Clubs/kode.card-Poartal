import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import sharp from 'sharp';
import { DEFAULT_LEVEL_COLOR_RULES } from '@kode/card-template';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;

const staffPhoto = () => sharp({ create: { width: 1112, height: 1182, channels: 3, background: '#4a5c6a' } }).jpeg().toBuffer();

before(async () => { server = await startTestServer(); });
after(async () => {
  // The rules live outside the truncated tables, so put the agreed defaults back.
  await prisma.$transaction(DEFAULT_LEVEL_COLOR_RULES.map((rule) => prisma.levelColorRule.upsert({
    where: { level: rule.level }, create: { ...rule }, update: { frontTemplate: rule.frontTemplate, backColor: rule.backColor },
  })));
  await server.close();
  await prisma.$disconnect();
});
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); });

async function signIn(who: 'coordinator' | 'admin') {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

async function setRule(admin: PortalClient, level: string, frontTemplate: string, backColor: string) {
  const current = await admin.request('/api/admin/level-colors');
  assert.equal(current.status, 200, JSON.stringify(current.body));
  const rules = (current.body.rules as { level: string; frontTemplate: string; backColor: string }[])
    .map((rule) => rule.level === level ? { level, frontTemplate, backColor } : rule);
  const saved = await admin.request('/api/admin/level-colors', { method: 'PUT', json: { rules } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
}

test('the level decides the card colours, and a submitted card keeps the colours it was sent with', async () => {
  const admin = await signIn('admin');
  await setRule(admin, 'WHITE_COLLAR', 'BLUE', 'NAVY');

  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: {
    employeeId: '9001', firstName: 'Mona', lastName: 'Kamal', jobTitleId: people.coachTitle.id,
    departmentId: people.clubOps.id, staffLevel: 'WHITE_COLLAR',
  } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.item.id as number;
  const uploaded = await coordinator.upload(`/api/requests/${id}/photo`, { name: 'staff.jpg', type: 'image/jpeg', bytes: await staffPhoto() });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.body));
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: uploaded.body.item.version } });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.item.frontTemplate, 'BLUE');
  assert.equal(submitted.body.item.backColor, 'NAVY');

  // Changing the rule afterwards must not repaint a card that is already under review.
  await setRule(admin, 'WHITE_COLLAR', 'ORANGE', 'TEAL');
  const after = await prisma.cardRequest.findUniqueOrThrow({ where: { id } });
  assert.equal(after.frontTemplate, 'BLUE');
  assert.equal(after.backColor, 'NAVY');
});

test('only the Admin may read or change the level colours, and every level needs exactly one rule', async () => {
  const coordinator = await signIn('coordinator');
  const denied = await coordinator.request('/api/admin/level-colors');
  assert.equal(denied.status, 403, JSON.stringify(denied.body));

  const admin = await signIn('admin');
  const partial = await admin.request('/api/admin/level-colors', { method: 'PUT', json: { rules: [{ level: 'MANAGER', frontTemplate: 'BLUE', backColor: 'NAVY' }] } });
  assert.equal(partial.status, 400, JSON.stringify(partial.body));
  const unknownColour = await admin.request('/api/admin/level-colors', { method: 'PUT', json: { rules: DEFAULT_LEVEL_COLOR_RULES.map((rule) => ({ ...rule, backColor: 'GOLD' })) } });
  assert.equal(unknownColour.status, 400, JSON.stringify(unknownColour.body));
});
