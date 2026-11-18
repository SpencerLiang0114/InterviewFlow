import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import postgres from 'postgres';
import { processNext, pulse } from './judge/queue';
import { requireCompiler } from './judge/sandbox';

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('The coding judge requires local PostgreSQL.');
  await requireCompiler();
  const db = postgres(url.href, { max: 2, connect_timeout: 5 });
  const instance = randomUUID();
  let stopping = false;
  function stop() {
    stopping = true;
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    if (!(await pulse(db, instance))) throw new Error('Another local judge is online.');
    console.log('C++20 coding judge online.');
    const timer = setInterval(() => {
      pulse(db, instance)
        .then((held) => {
          if (!held) stop();
        })
        .catch(stop);
    }, 3000);
    try {
      while (!stopping) {
        if (!(await processNext(db, instance))) await delay(350);
      }
    } finally {
      clearInterval(timer);
    }
  } finally {
    await db`delete from private.coding_worker where instance_id = ${instance}`.catch(() => {});
    await db.end();
  }
}
main().catch(() => {
  console.error(
    'Coding judge unavailable. Check local PostgreSQL, the pinned Docker image, and any other active judge.',
  );
  process.exitCode = 1;
});
