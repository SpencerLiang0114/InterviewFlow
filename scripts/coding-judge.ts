import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import { processNext, pulse } from './judge/queue.js';
import { requireCompiler } from './judge/sandbox.js';

let operation = 'reading the judge database configuration';

async function main() {
  const serviceUrl = process.env.JUDGE_DATABASE_URL;
  const url = new URL(serviceUrl ?? process.env.DATABASE_URL ?? '');
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) throw new Error();
  if (serviceUrl) {
    const tls = url.searchParams.get('sslmode') ?? 'verify-full';
    if (tls !== 'verify-full' && tls !== 'disable') throw new Error();
    url.searchParams.set('sslmode', tls);
  } else if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error();
  }

  operation = 'initializing the pinned runtime images on the local Docker daemon';
  await requireCompiler(Boolean(serviceUrl));
  const db = postgres(url.href, { max: 2, connect_timeout: 5, prepare: false });
  const instance = randomUUID();
  let stopping = false;
  function stop() {
    stopping = true;
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  async function renew() {
    if (!(await pulse(db, instance))) throw new Error();
    if (process.env.JUDGE_HEARTBEAT_FILE)
      await writeFile(process.env.JUDGE_HEARTBEAT_FILE, instance);
  }
  try {
    operation =
      'acquiring the worker lease (check the database, migration, role, and existing worker)';
    await renew();
    console.log('C++20, Python 3 and Java coding judge online.');
    let renewing: Promise<void> | undefined;
    let lostLease = false;
    const timer = setInterval(() => {
      renewing ??= renew()
        .catch(() => {
          lostLease = true;
          stop();
        })
        .finally(() => {
          renewing = undefined;
        });
    }, 3000);
    try {
      operation = 'processing the grading queue';
      while (!stopping) {
        if (!(await processNext(db, instance))) await delay(350);
      }
    } finally {
      clearInterval(timer);
      await renewing;
    }
    if (lostLease) {
      operation = 'renewing the worker lease';
      throw new Error();
    }
  } finally {
    await db`select private.judge_disconnect(${instance})`.catch(() => {});
    await db.end();
  }
}
main().catch(() => {
  // Database and Docker exceptions may contain credentials, source or case data.
  console.error('Coding judge stopped while ' + operation + '.');
  process.exitCode = 1;
});
