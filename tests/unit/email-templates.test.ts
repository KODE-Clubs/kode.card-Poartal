// The notification emails are built inside the n8n workflows (infra/n8n/workflows). These tests run
// that exact code, taken from the JSON files, with n8n's $input and $env stood in, so a change to a
// template is checked before it is imported into n8n.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

type Item = { json: Record<string, any> };
const workflowCode = (file: string, node: string): string => {
  const workflow = JSON.parse(readFileSync(new URL(`../../infra/n8n/workflows/${file}`, import.meta.url), 'utf8'));
  return workflow.nodes.find((entry: { name: string }) => entry.name === node).parameters.jsCode;
};
const runNode = (code: string, json: unknown, env: Record<string, string> = {}): Item[] =>
  new Function('$input', '$env', code)({ first: () => ({ json }) }, env);

const buildEmail = workflowCode('wf1-event-router.json', 'Build email');
const buildReminders = workflowCode('wf2-reminders.json', 'Build reminder emails');

const payload = (event: string, extra: Record<string, unknown> = {}) => ({
  event,
  idempotencyKey: `${event}:4821:1`,
  request: { id: 4821, employeeName: 'Mona <Adel>', jobTitle: 'Swim Coach', department: 'Club Operations', status: 'PENDING_HR', link: 'https://cards.example.com/?request=4821' },
  coordinator: { name: 'Sara Coordinator', email: 'coordinator@example.com' },
  actor: { name: 'Hana', role: 'HR' },
  delivery: { recipients: { hr: 'hr@example.com', marketing: 'marketing@example.com', it: 'it@example.com', admin: 'admin@example.com' }, mailFrom: 'cards@example.com' },
  ...extra,
});

test('each event goes to the right stage address, from the shared mailbox', () => {
  const expected: Record<string, string> = {
    'request.submitted': 'hr@example.com',
    'request.hr_approved': 'marketing@example.com',
    'request.ready_to_print': 'it@example.com',
    'request.returned': 'coordinator@example.com',
    'request.printed': 'coordinator@example.com',
  };
  for (const [event, to] of Object.entries(expected)) {
    const [email] = runNode(buildEmail, { payload: payload(event) });
    assert.equal(email!.json['to'], to, event);
    assert.equal(email!.json['from'], 'cards@example.com', event);
    assert.ok(String(email!.json['subject']).length > 5, event);
  }
});

test('the email does not show the request number, but its button still opens the request', () => {
  for (const event of ['request.submitted', 'request.hr_approved', 'request.ready_to_print', 'request.returned', 'request.printed']) {
    const html = String(runNode(buildEmail, { payload: payload(event) })[0]!.json['html']);
    const withoutLink = html.replaceAll('https://cards.example.com/?request=4821', '');
    assert.ok(!withoutLink.includes('4821'), `${event}: the request number appears in the email`);
    assert.ok(!/Request<\/td>/.test(html), `${event}: there is no "Request" row`);
    assert.ok(html.includes('href="https://cards.example.com/?request=4821"'), `${event}: the button links to the request`);
    assert.ok(html.includes('Swim Coach') && html.includes('Club Operations'), `${event}: the card details are there`);
  }
});

test('names and reasons are escaped, and a returned request shows what to change', () => {
  const html = String(runNode(buildEmail, { payload: payload('request.returned', { reason: 'Photo is <script>dark</script>' }) })[0]!.json['html']);
  assert.ok(html.includes('Mona &lt;Adel&gt;'));
  assert.ok(!html.includes('<script>'), 'no markup from the payload reaches the email');
  assert.ok(html.includes('What to change'));
  assert.ok(html.includes('Photo is &lt;script&gt;dark&lt;/script&gt;'));
});

test('the stage is written for people, not as a status code', () => {
  const html = String(runNode(buildEmail, { payload: payload('request.submitted') })[0]!.json['html']);
  assert.ok(html.includes('Waiting for HR review'));
  assert.ok(!html.includes('PENDING_HR'));
});

test('a bad event, a missing address or a non-web link fails, so the outbox retries instead of sending junk', () => {
  assert.throws(() => runNode(buildEmail, { payload: payload('request.unknown') }), /Unsupported event/);
  assert.throws(() => runNode(buildEmail, { payload: payload('request.submitted', { delivery: { recipients: {} } }) }), /No recipient/);
  const bad = payload('request.submitted');
  (bad.request as Record<string, unknown>)['link'] = 'javascript:alert(1)';
  assert.throws(() => runNode(buildEmail, { payload: bad }), /Bad link/);
});

test('the daily reminder groups cards by stage and escalates anything 5 days old to the Admin', () => {
  const items = [
    { id: 1, status: 'PENDING_HR', employeeName: 'Ali', department: 'Ops', hoursWaiting: 130, link: 'https://cards.example.com/?request=1' },
    { id: 2, status: 'PENDING_HR', employeeName: 'Nour', department: 'HR', hoursWaiting: 50, link: 'https://cards.example.com/?request=2' },
    { id: 3, status: 'READY_TO_PRINT', employeeName: 'Omar', department: 'IT', hoursWaiting: 60, link: 'https://cards.example.com/?request=3' },
  ];
  const emails = runNode(buildReminders, { items, delivery: { recipients: { hr: 'hr@example.com', it: 'it@example.com', admin: 'admin@example.com' }, mailFrom: 'cards@example.com' } });
  const to = emails.map((email) => email.json['to']).sort();
  assert.deepEqual(to, ['admin@example.com', 'hr@example.com', 'it@example.com']);
  const hr = emails.find((email) => email.json['to'] === 'hr@example.com')!;
  assert.match(String(hr.json['subject']), /2 card request/);
  const html = String(hr.json['html']);
  assert.ok(html.indexOf('Ali') < html.indexOf('Nour'), 'the longest wait comes first');
  assert.equal(runNode(buildReminders, { items, remindersEnabled: false, delivery: {} }).length, 0, 'switched off: nothing is sent');
});
