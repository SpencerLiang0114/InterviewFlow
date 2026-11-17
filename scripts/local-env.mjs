import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const status = JSON.parse(
  execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
const url = status.API_URL;
if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  throw new Error('This command only writes local Supabase configuration.');
const serverKey = status.SECRET_KEY || status.SERVICE_ROLE_KEY;
if (!serverKey) throw new Error('Local Supabase did not report a server key.');
writeFileSync(
  '.env.local',
  `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY || status.ANON_KEY}\nSUPABASE_RESUME_SECRET_KEY=${serverKey}\nDATABASE_URL=${status.DB_URL}\n`,
  { mode: 0o600 },
);
console.log('Wrote local connection settings to ignored .env.local (values not printed).');
writeFileSync(
  '.env.worker.local',
  `OUTBOX_SUPABASE_URL=${url}\nOUTBOX_SUPABASE_SECRET_KEY=${serverKey}\nOUTBOX_APP_ORIGIN=http://127.0.0.1:3000\nOUTBOX_TRANSPORT=capture\n`,
  { mode: 0o600 },
);
console.log('Wrote local capture settings to ignored .env.worker.local (values not printed).');
