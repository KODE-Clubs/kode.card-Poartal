import pino from 'pino';
import { dispatchBatch } from '@kode/api/outbox';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
let busy = false;
const timer = setInterval(async () => {
  if (busy) return;
  busy = true;
  try { await dispatchBatch(10); }
  catch (error) { logger.error({ err: error }, 'Outbox worker polling failed'); }
  finally { busy = false; }
}, 1_000);
logger.info('Outbox worker started.');
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { clearInterval(timer); process.exit(0); });
