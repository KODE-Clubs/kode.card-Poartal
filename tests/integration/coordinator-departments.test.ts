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
const card = (departmentId: number, jobTitleId: number, employeeId = '5001') => ({ employeeId, firstName: 'Salma', lastName: 'Hany', jobTitleId, departmentId, staffLevel: 'WHITE_COLLAR' });

/// A third department with a job title, and a coordinator account the Admin creates through the API
/// with a ticked checklist. The account is then released from the first-sign-in password gate so it
/// can act like a person who has already chosen a password.
async function coordinatorWithChecklist(allowedDepartmentIds: number[]) {
  const finance = await prisma.department.create({ data: { name: 'Finance' } });
  const financeTitle = await prisma.jobTitle.create({ data: { name: 'Accountant', departmentId: finance.id } });
  const admin = await signIn('admin');
  const created = await admin.request('/api/admin/users', {
    method: 'POST',
    json: { name: 'Multi Desk', email: 'multi@example.com', password: TEST_PASSWORD, role: 'COORDINATOR', departmentId: people.clubOps.id, allowedDepartmentIds },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await prisma.user.update({ where: { email: 'multi@example.com' }, data: { mustChangePassword: false } });
  const coordinator = await signIn('multi');
  return { admin, coordinator, finance, financeTitle, userId: created.body.item.id as number, created };
}

test('a coordinator with a ticked checklist can open requests for every ticked department, and no other', async () => {
  const { coordinator, finance, financeTitle, created } = await coordinatorWithChecklist([people.clubOps.id, people.marketingDept.id]);
  assert.deepEqual(created.body.item.allowedDepartmentIds, [people.clubOps.id, people.marketingDept.id].sort((a, b) => a - b));

  const choices = await coordinator.request('/api/requests/departments');
  assert.deepEqual(choices.body.items.map((item: { id: number }) => item.id).sort((a: number, b: number) => a - b), [people.clubOps.id, people.marketingDept.id].sort((a, b) => a - b), 'the form offers only the ticked departments');

  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.clubOps.id, people.coachTitle.id) })).status, 201);
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.marketingDept.id, people.designerTitle.id, '5002') })).status, 201, 'a second ticked department works too');

  const refused = await coordinator.request('/api/requests', { method: 'POST', json: card(finance.id, financeTitle.id, '5003') });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'DEPARTMENT_SCOPE');
});

test('a coordinator nobody has ticked anything for keeps filing for their home department only', async () => {
  const coordinator = await signIn('coordinator');
  const choices = await coordinator.request('/api/requests/departments');
  assert.deepEqual(choices.body.items.map((item: { id: number }) => item.id), [people.clubOps.id]);
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.clubOps.id, people.coachTitle.id) })).status, 201);
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.marketingDept.id, people.designerTitle.id, '5002') })).status, 403);
});

test('the Admin can change the checklist later, and the change applies at once', async () => {
  const { admin, coordinator, userId } = await coordinatorWithChecklist([people.clubOps.id]);
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.marketingDept.id, people.designerTitle.id) })).status, 403);

  const widened = await admin.request(`/api/admin/users/${userId}`, { method: 'PATCH', json: { allowedDepartmentIds: [people.clubOps.id, people.marketingDept.id] } });
  assert.equal(widened.status, 200, JSON.stringify(widened.body));
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.marketingDept.id, people.designerTitle.id) })).status, 201);

  const emptied = await admin.request(`/api/admin/users/${userId}`, { method: 'PATCH', json: { allowedDepartmentIds: [] } });
  assert.equal(emptied.status, 200);
  assert.deepEqual(emptied.body.item.allowedDepartmentIds, []);
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.marketingDept.id, people.designerTitle.id, '5009') })).status, 403, 'with nothing ticked, only the home department');
  assert.equal((await coordinator.request('/api/requests', { method: 'POST', json: card(people.clubOps.id, people.coachTitle.id, '5010') })).status, 201);
});

test('a draft can be moved to another ticked department, not to an unticked one', async () => {
  const { coordinator, finance, financeTitle } = await coordinatorWithChecklist([people.clubOps.id, people.marketingDept.id]);
  const draft = await coordinator.request('/api/requests', { method: 'POST', json: card(people.clubOps.id, people.coachTitle.id) });
  const moved = await coordinator.request(`/api/requests/${draft.body.item.id}`, { method: 'PATCH', json: { version: draft.body.item.version, departmentId: people.marketingDept.id, jobTitleId: people.designerTitle.id } });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const refused = await coordinator.request(`/api/requests/${draft.body.item.id}`, { method: 'PATCH', json: { version: moved.body.item.version, departmentId: finance.id, jobTitleId: financeTitle.id } });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'DEPARTMENT_SCOPE');
});

test('the checklist only accepts active departments, and is dropped when the person stops being a coordinator', async () => {
  const { admin, userId, finance } = await coordinatorWithChecklist([people.clubOps.id]);
  await prisma.department.update({ where: { id: finance.id }, data: { active: false } });
  const refused = await admin.request(`/api/admin/users/${userId}`, { method: 'PATCH', json: { allowedDepartmentIds: [finance.id] } });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error.code, 'DEPARTMENT_INVALID');

  const demoted = await admin.request(`/api/admin/users/${userId}`, { method: 'PATCH', json: { role: 'HR' } });
  assert.equal(demoted.status, 200);
  assert.deepEqual(demoted.body.item.allowedDepartmentIds, []);
  assert.equal(await prisma.coordinatorDepartment.count({ where: { userId } }), 0);
});

test('the Admin console lists each account with its checklist', async () => {
  const { admin, userId } = await coordinatorWithChecklist([people.marketingDept.id]);
  const list = await admin.request('/api/admin/users');
  const row = list.body.items.find((item: { id: number }) => item.id === userId);
  assert.deepEqual(row.allowedDepartmentIds, [people.marketingDept.id]);
  assert.deepEqual(list.body.items.find((item: { email: string }) => item.email === 'hr@example.com').allowedDepartmentIds, []);
});
