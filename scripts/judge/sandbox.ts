import { readFile } from 'node:fs/promises';
import { matchesOutput } from '../../public/coding-kit/compare.mjs';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import type { CodingMode, JudgeResult } from '../../src/modules/coding/judge-model.js';

export const compilerImage =
  'gcc:14.2.0@sha256:b99b86a28812b1e6453a231a947dc43d76fe192788a12f344a9b568bf9f5d24c';

type TestCase = { input: string; output: string };
type Stage = 'compile' | 'run';
const exec = promisify(execFile);
const programLimit = 2 * 1024 * 1024;
const outputLimit = 32 * 1024;

export function sandboxOptions(stage: Stage) {
  const compile = stage === 'compile';
  const memory = compile ? '512m' : '128m';
  return [
    '--rm',
    '--interactive',
    '--pull=never',
    '--init',
    '--network=none',
    // Docker clients can inject proxy URLs from their local configuration.
    ...['HTTP_PROXY', 'HTTPS_PROXY', 'FTP_PROXY', 'ALL_PROXY', 'NO_PROXY'].flatMap((name) => [
      '--env',
      name + '=',
      '--env',
      name.toLowerCase() + '=',
    ]),
    '--ipc=none',
    '--user=65534:65534',
    '--hostname=judge',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--log-driver=none',
    '--cpus=1',
    '--pids-limit=32',
    '--memory=' + memory,
    '--memory-swap=' + memory,
    '--ulimit',
    'nofile=64:64',
    '--ulimit',
    'core=0:0',
    '--ulimit',
    'fsize=' + programLimit + ':' + programLimit,
    '--tmpfs',
    '/tmp:rw,nosuid,nodev,' + (compile ? 'noexec,size=96m' : 'exec,size=16m') + ',mode=1777',
  ];
}

async function localDockerHost() {
  const { stdout } = await exec(
    'docker',
    ['context', 'inspect', '--format', '{{ (index .Endpoints "docker").Host }}'],
    { timeout: 5000 },
  );
  const endpoint = process.env.DOCKER_CONTEXT
    ? stdout.trim()
    : process.env.DOCKER_HOST || stdout.trim();
  if (!endpoint.startsWith('unix://') && !endpoint.startsWith('npipe:////./pipe/'))
    throw new Error('Select a local Docker socket.');
  return endpoint;
}

export async function requireCompiler(pullIfMissing = false) {
  const host = await localDockerHost();
  try {
    await exec(
      'docker',
      ['--host', host, 'image', 'inspect', '--format', '{{.Id}}', compilerImage],
      {
        timeout: 5000,
      },
    );
  } catch (error) {
    if (!pullIfMissing) throw error;
    await exec('docker', ['--host', host, 'pull', '--quiet', compilerImage], { timeout: 600_000 });
  }
}

// The Docker client carries all bytes through pipes. No host bind, volume or Docker socket enters a sandbox.
async function execute(host: string, stage: Stage, script: string, args: string[], input: Buffer) {
  const compile = stage === 'compile';
  const name = 'interviewflow-judge-' + randomUUID();
  const deadline = compile ? 12 : 2;
  const child = spawn(
    'docker',
    [
      '--host',
      host,
      'run',
      '--name',
      name,
      ...sandboxOptions(stage),
      compilerImage,
      'env',
      '-i',
      'PATH=/usr/local/bin:/usr/bin:/bin',
      'LANG=C',
      'HOME=/tmp',
      'timeout',
      '-k',
      '1',
      String(deadline),
      'sh',
      '-c',
      script,
      'judge',
      ...args,
    ],
    { stdio: 'pipe' },
  );

  const stdout: Buffer[] = [],
    stderr: Buffer[] = [];
  let stdoutSize = 0,
    stderrSize = 0;
  let exceeded = false,
    timedOut = false;
  const stdoutLimit = compile ? programLimit : outputLimit;
  function stop() {
    child.kill('SIGKILL');
  }
  child.stdout.on('data', (chunk: Buffer) => {
    const room = stdoutLimit - stdoutSize;
    stdoutSize += chunk.length;
    if (room > 0) stdout.push(chunk.subarray(0, room));
    if (stdoutSize > stdoutLimit) {
      exceeded = true;
      stop();
    }
  });
  child.stderr.on('data', (chunk: Buffer) => {
    const room = outputLimit - stderrSize;
    stderrSize += chunk.length;
    if (compile && room > 0) stderr.push(chunk.subarray(0, room));
    if (stderrSize > outputLimit) {
      exceeded = true;
      stop();
    }
  });
  // A compilation failure or a program that ignores stdin may close the pipe early.
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  const timer = setTimeout(
    () => {
      timedOut = true;
      stop();
    },
    (deadline + 6) * 1000,
  );
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (!timedOut && !exceeded && (code === null || code === 125 || code === 126 || code === 127))
      throw new Error('Coding runner unavailable');
    return {
      code,
      timedOut: timedOut || code === 124,
      exceeded,
      stdout: Buffer.concat(stdout),
      stderr: Buffer.concat(stderr),
    };
  } finally {
    clearTimeout(timer);
    if (timedOut || exceeded) {
      await exec('docker', ['--host', host, 'rm', '--force', name], { timeout: 5000 }).catch(
        () => {},
      );
    }
  }
}

function display(bytes: Buffer) {
  // PostgreSQL JSON strings cannot contain NUL.
  const text = bytes.toString('utf8').replaceAll('\0', '\uFFFD');
  if (text.length <= 4096) return text;
  const characters = Array.from(text);
  return characters.length > 4096 ? characters.slice(0, 4096).join('') + '…' : text;
}

function caseVerdict(
  run: Awaited<ReturnType<typeof execute>>,
  expected: string,
  comparison: string,
): JudgeResult['verdict'] {
  if (run.timedOut) return 'timeout';
  if (run.code !== 0 || run.exceeded) return 'runtime_error';
  const output = run.stdout.toString('utf8');
  if (!Buffer.from(output).equals(run.stdout)) return 'wrong_answer';
  return matchesOutput(output, expected, comparison) ? 'pass' : 'wrong_answer';
}

export async function judge(
  source: string,
  mode: CodingMode,
  examples: TestCase[],
  privateCases: TestCase[],
  driver = '',
  comparison = 'text',
): Promise<JudgeResult> {
  const host = await localDockerHost();
  const batchDeadline = Date.now() + 180_000;
  if (driver) {
    const headers = await Promise.all(
      ['picojson.h', 'adapter.hpp'].map((name) =>
        readFile(new URL('../../public/coding-kit/' + name, import.meta.url), 'utf8'),
      ),
    );
    source = [
      '#define PICOJSON_USE_INT64',
      ...headers,
      '#line 1 "solution.cpp"',
      source,
      '#line 1 "driver.cpp"',
      driver,
    ].join('\n');
  }
  const compiled = await execute(
    host,
    'compile',
    'g++ -std=c++20 -O2 -fdiagnostics-color=never -x c++ -o /tmp/program - && cat /tmp/program',
    [],
    Buffer.from(source),
  );
  if (compiled.timedOut) return { verdict: 'timeout', cases: [] };
  if (compiled.code !== 0 || compiled.exceeded)
    return {
      verdict: 'compile_error',
      diagnostic: display(compiled.stderr) || 'Compilation exceeded a resource limit.',
      cases: [],
    };

  const cases: JudgeResult['cases'] = [];
  const groups: { kind: 'example' | 'private'; tests: TestCase[] }[] = [
    { kind: 'example', tests: examples },
  ];
  if (mode === 'submit') groups.push({ kind: 'private', tests: privateCases });
  for (const { kind, tests } of groups) {
    for (const [index, test] of tests.entries()) {
      if (Date.now() >= batchDeadline) return { verdict: 'timeout', cases };
      // head consumes the exact executable length. The program inherits only the remaining case input.
      const run = await execute(
        host,
        'run',
        'head -c "$1" > /tmp/program && chmod 500 /tmp/program && { /tmp/program || exit 1; }',
        [String(compiled.stdout.length)],
        Buffer.concat([compiled.stdout, Buffer.from(test.input)]),
      );
      const verdict = caseVerdict(run, test.output, comparison);
      if (kind === 'private') cases.push({ kind, index: index + 1, verdict });
      else
        cases.push({
          kind,
          index: index + 1,
          verdict,
          expected: test.output,
          actual: display(run.stdout),
        });
    }
  }
  return { verdict: cases.find((c) => c.verdict !== 'pass')?.verdict ?? 'pass', cases };
}
