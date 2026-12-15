import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test, { after, before, beforeEach } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { prisma } from '../../apps/api/src/db/prisma.js';
import { PortalClient, TEST_PASSWORD, resetDatabase, seedPeople, startTestServer } from './helpers.js';

/// The card PDF is the product of the whole portal, and it was never exercised end to end: the
/// real renderer (Gotenberg) cannot run in CI, so a stand-in answers on its address. It checks
/// that the portal sends the card's data, and it produces PDFs of the size the portal expects.

const MM = 72 / 25.4;
let server: Awaited<ReturnType<typeof startTestServer>>;
let people: Awaited<ReturnType<typeof seedPeople>>;
let renderer: Server;
let mode: 'ok' | 'error' | 'wrong-size' | 'garbage' = 'ok';
let lastHtml = '';

async function pdfWithPages(count: number, widthMm: number, heightMm: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i += 1) doc.addPage([widthMm * MM, heightMm * MM]);
  return Buffer.from(await doc.save());
}

before(async () => {
  server = await startTestServer();
  renderer = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      lastHtml = Buffer.concat(chunks).toString('utf8');
      const cards = (lastHtml.match(/class="card-page"/g) ?? []).length / 2;
      if (mode === 'error') { res.statusCode = 500; res.end('renderer down'); return; }
      if (mode === 'garbage') { res.setHeader('content-type', 'application/pdf'); res.end('not a pdf'); return; }
      const pages = mode === 'wrong-size' ? await pdfWithPages(2, 100, 100) : await pdfWithPages(Math.max(cards * 2, 2), 56, 87.6);
      res.setHeader('content-type', 'application/pdf');
      res.end(pages);
    });
  });
  await new Promise<void>((resolve) => renderer.listen(39871, '127.0.0.1', resolve));
});
after(async () => {
  await server.close();
  await new Promise<void>((resolve) => renderer.close(() => resolve()));
  await prisma.$disconnect();
});
beforeEach(async () => { await resetDatabase(); people = await seedPeople(); mode = 'ok'; lastHtml = ''; });

async function signIn(who: 'coordinator' | 'hr' | 'marketing' | 'it') {
  const client = new PortalClient(server.baseUrl);
  await client.login(`${who}@example.com`, TEST_PASSWORD);
  return client;
}

async function readyCard(employeeId: string, firstName: string) {
  const coordinator = await signIn('coordinator');
  const created = await coordinator.request('/api/requests', { method: 'POST', json: { employeeId, firstName, lastName: 'Tester', jobTitleId: people.coachTitle.id, departmentId: people.clubOps.id, staffLevel: 'BLUE_COLLAR' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.item.id as number;
  const bytes = await sharp({ create: { width: 1200, height: 1280, channels: 3, background: '#556677' } }).jpeg().toBuffer();
  await coordinator.upload(`/api/requests/${id}/photo`, { name: 'p.jpg', type: 'image/jpeg', bytes });
  const submitted = await coordinator.request(`/api/requests/${id}/submit`, { method: 'POST', json: { version: created.body.item.version } });
  const hr = await signIn('hr');
  const approved = await hr.request(`/api/requests/${id}/hr/approve`, { method: 'POST', json: { version: submitted.body.item.version } });
  const marketing = await signIn('marketing');
  const sent = await marketing.request(`/api/requests/${id}/marketing/send`, { method: 'POST', json: { version: approved.body.item.version } });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  return id;
}

test('IT gets one PDF with a front and a back for every chosen card', async () => {
  const first = await readyCard('9001', 'Alpha');
  const second = await readyCard('9002', 'Bravo');
  const it = await signIn('it');
  const response = await it.raw('/api/requests/print-file', { method: 'POST', json: { ids: [first, second] } });
  assert.equal(response.status, 200, await response.clone().text());
  assert.match(response.headers.get('content-type') ?? '', /application\/pdf/);
  const pdf = await PDFDocument.load(Buffer.from(await response.arrayBuffer()));
  assert.equal(pdf.getPageCount(), 4, 'two cards, two faces each');
  assert.ok(lastHtml.includes('ALPHA') && lastHtml.includes('BRAVO'), 'the renderer was given both people');
  assert.ok(lastHtml.includes('ID#9001'), 'with their staff IDs');
});

test('a renderer that is down gives a clear error, not a crash or an empty file', async () => {
  const id = await readyCard('9003', 'Charlie');
  mode = 'error';
  const it = await signIn('it');
  const result = await it.request('/api/requests/print-file', { method: 'POST', json: { ids: [id] } });
  assert.ok(result.status >= 500 && result.status < 600, JSON.stringify(result.body));
  assert.equal(result.body.error.code, 'CARD_PDF_FAILED');
});

test('a PDF of the wrong size or a file that is not a PDF never reaches the printer', async () => {
  const id = await readyCard('9004', 'Delta');
  const it = await signIn('it');
  mode = 'wrong-size';
  const wrong = await it.request('/api/requests/print-file', { method: 'POST', json: { ids: [id] } });
  assert.equal(wrong.body.error.code, 'CARD_PDF_FAILED');
  mode = 'garbage';
  const garbage = await it.request('/api/requests/print-file', { method: 'POST', json: { ids: [id] } });
  assert.equal(garbage.body.error.code, 'CARD_PDF_FAILED');
});
