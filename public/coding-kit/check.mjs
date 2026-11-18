import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesOutput } from './compare.mjs';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const { examples, comparison, entry } = JSON.parse(readFileSync('examples.json', 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'interview-examples-'));
try {
  const exe = join(dir, process.platform === 'win32' ? 'solution.exe' : 'solution');
  const compile = spawnSync(process.env.CXX || 'c++', ['-std=c++20', entry, '-o', exe], {
    stdio: 'inherit',
  });
  if (compile.error) console.error(compile.error.message);
  process.exitCode = compile.status ?? 1;
  if (compile.status === 0) {
    for (const [i, { input, output }] of examples.entries()) {
      const run = spawnSync(exe, [], { input, encoding: 'utf8', timeout: 2500, maxBuffer: 32768 });
      const pass = run.status === 0 && matchesOutput(run.stdout, output, comparison);
      console.log('Example ' + (i + 1) + (pass ? ' passed' : ' failed'));
      if (!pass) {
        console.log(
          'Expected:',
          output,
          '\nActual:',
          run.stdout || run.error?.message || run.stderr,
        );
        process.exitCode = 1;
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
