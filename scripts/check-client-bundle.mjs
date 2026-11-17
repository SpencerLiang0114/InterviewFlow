import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? '.next/static';
const serverKey = process.env.SUPABASE_RESUME_SECRET_KEY;
if (!serverKey) throw new Error('Set SUPABASE_RESUME_SECRET_KEY to the key used in this build.');

const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) =>
  entry.isFile(),
);
if (!files.some((entry) => entry.name.endsWith('.js'))) {
  throw new Error('Build InterviewFlow before checking browser assets.');
}

for (const file of files) {
  const path = join(file.parentPath, file.name);
  if (readFileSync(path).includes(serverKey)) {
    throw new Error(`Private Supabase key found in ${path}.`);
  }
}

console.log(`Checked ${files.length} browser assets for the private Supabase key.`);
