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
writeFileSync(
  '.env.local',
  `NEXT_PUBLIC_SUPABASE_URL=${url}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY || status.ANON_KEY}\nDATABASE_URL=${status.DB_URL}\n`,
  { mode: 0o600 },
);
console.log('Wrote local connection settings to ignored .env.local (values not printed).');
