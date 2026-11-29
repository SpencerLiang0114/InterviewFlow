import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchesOutput } from './compare.mjs';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const {
  examples,
  comparison,
  entry,
  language = 'cpp',
} = JSON.parse(readFileSync('examples.json', 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'interview-examples-'));
try {
  const exe = join(dir, process.platform === 'win32' ? 'solution.exe' : 'solution');
  let command = exe;
  let args = [];
  let compiled = true;
  if (language === 'python3') {
    command = process.env.PYTHON || 'python3';
    args = [entry];
  } else {
    let javaFiles = [];
    if (language === 'java') {
      javaFiles = existsSync('Solution.java')
        ? ['Solution.java', 'InterviewJson.java', entry]
        : [entry];
      for (const name of javaFiles)
        writeFileSync(join(dir, name), 'import java.util.*;\n' + readFileSync(name, 'utf8'));
    }
    const compile =
      language === 'java'
        ? spawnSync(
            process.env.JAVAC || 'javac',
            ['-d', dir, ...javaFiles.map((name) => join(dir, name))],
            { stdio: 'inherit' },
          )
        : spawnSync(process.env.CXX || 'c++', ['-std=c++20', entry, '-o', exe], {
            stdio: 'inherit',
          });
    if (compile.error) console.error(compile.error.message);
    process.exitCode = compile.status ?? 1;
    compiled = compile.status === 0;
    if (language === 'java') {
      command = process.env.JAVA || 'java';
      args = ['-cp', dir, 'Main'];
    }
  }
  if (compiled) {
    for (const [i, { input, output }] of examples.entries()) {
      const run = spawnSync(command, args, {
        input,
        encoding: 'utf8',
        timeout: 2500,
        maxBuffer: 32768,
      });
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
