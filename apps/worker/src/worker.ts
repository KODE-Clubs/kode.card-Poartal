import { writeFile } from 'node:fs/promises';
import pino from 'pino';
import { dispatchBatch } from '@kode/api/outbox';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
/// The Docker health check reads this file's age: if the polling loop stops (a hung database
/// call, a crash that did not exit), the file goes stale and Docker restarts the container.
const HEARTBEAT_FILE = process.env.WORKER_HEARTBEAT_FILE ?? '/tmp/worker-heartbeat';
let busy = false;
let stopping = false;
let running: Promise<void> = Promise.resolve();

async function tick() {
  if (busy || stopping) return;
  busy = true;
  try { await dispatchBatch(10); }
  catch (error) { logger.error({ err: error }, 'Outbox worker polling failed'); }
  finally { busy = false; }
}

const timer = setInterval(() => { running = tick(); }, 1_000);
const beat = setInterval(() => { void writeFile(HEARTBEAT_FILE, String(Date.now())).catch(() => undefined); }, 10_000);
void writeFile(HEARTBEAT_FILE, String(Date.now())).catch(() => undefined);
logger.info('Outbox worker started.');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Outbox worker stopping; letting the current email finish');
    clearInterval(timer);
    clearInterval(beat);
    // An email already handed to n8n must be marked sent before the process ends, or it would be
    // sent again when the lease expires. Give it a few seconds, then leave anyway.
    const forced = setTimeout(() => process.exit(0), 8_000);
    forced.unref();
    void running.finally(() => process.exit(0));
  });
}
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'Unhandled promise rejection in the worker'));
