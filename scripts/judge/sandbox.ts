import { readFile } from 'node:fs/promises';
import { matchesOutput } from '../../public/coding-kit/compare.mjs';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import type {
  CodingLanguage,
  CodingMode,
  JudgeResult,
} from '../../src/modules/coding/judge-model.js';

export const compilerImage =
  'gcc:14.2.0@sha256:b99b86a28812b1e6453a231a947dc43d76fe192788a12f344a9b568bf9f5d24c';

export const runtimeImages = {
  cpp: compilerImage,
  python3:
    'python:3.13-slim-bookworm@sha256:a5a7017efc5969e00ae2b91c8eb0631049a569652aa4ffc4501769049ae45c72',
  java: 'eclipse-temurin:21-jdk-jammy@sha256:b2711c65970c1227197c29c46e669bfdbb137524e9da0e664703a140ec25a040',
} as const;
const javaOptions = '-Xmx48m -Xss256k -XX:ActiveProcessorCount=1 -XX:+UseSerialGC';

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
  for (const image of Object.values(runtimeImages)) {
    try {
      await exec('docker', ['--host', host, 'image', 'inspect', '--format', '{{.Id}}', image], {
        timeout: 5000,
      });
    } catch (error) {
      if (!pullIfMissing) throw error;
      await exec('docker', ['--host', host, 'pull', '--quiet', image], { timeout: 600_000 });
    }
  }
}

// The Docker client carries all bytes through pipes. No host bind, volume or Docker socket enters a sandbox.
async function execute(
  host: string,
  stage: Stage,
  script: string,
  args: string[],
  input: Buffer,
  language: CodingLanguage,
) {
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
      runtimeImages[language],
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
    if (room > 0) stderr.push(chunk.subarray(0, room));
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
  language: CodingLanguage = 'cpp',
): Promise<JudgeResult> {
  if (!Object.hasOwn(runtimeImages, language)) throw new Error('Unsupported coding language');
  const host = await localDockerHost();
  const batchDeadline = Date.now() + 180_000;
  if (driver && language === 'cpp') {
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
  let compileScript =
    'g++ -std=c++20 -O2 -fdiagnostics-color=never -x c++ -o /tmp/program - && cat /tmp/program';
  let compileArgs: string[] = [];
  let compileInput = Buffer.from(source);
  let runScript =
    'head -c "$1" > /tmp/program && chmod 500 /tmp/program && { /tmp/program || exit 1; }';
  if (language === 'python3') {
    // Compile the submitted module separately so future imports and traceback line numbers work.
    const prelude = driver
      ? 'from typing import *\nfrom collections import *\nfrom functools import *\nimport heapq, bisect, math, itertools\n'
      : '';
    compileInput = Buffer.from(
      [
        'import base64, sys',
        `_source = compile(base64.b64decode('${Buffer.from(source).toString('base64')}'), 'solution.py', 'exec')`,
        `_driver = compile(base64.b64decode('${Buffer.from(driver).toString('base64')}'), 'driver.py', 'exec')`,
        'if len(sys.argv) == 1:',
        `    exec(${JSON.stringify(prelude)})`,
        '    exec(_source)',
        '    exec(_driver)',
      ].join('\n'),
    );
    compileScript =
      'cat > /tmp/solution.py && python3 -B /tmp/solution.py --check && cat /tmp/solution.py';
    runScript = 'head -c "$1" > /tmp/solution.py && { python3 -B /tmp/solution.py || exit 1; }';
  } else if (language === 'java') {
    const main = Buffer.from(driver || source);
    const solution = Buffer.from(driver ? 'import java.util.*;\n' + source : '');
    const helper = driver
      ? await readFile(new URL('../../public/coding-kit/InterviewJson.java', import.meta.url))
      : Buffer.alloc(0);
    compileInput = Buffer.concat([main, solution, helper]);
    compileArgs = [String(main.length), String(solution.length), String(helper.length)];
    compileScript = `head -c "$1" > /tmp/Main.java && head -c "$2" > /tmp/Solution.java && head -c "$3" > /tmp/InterviewJson.java && mkdir /tmp/classes && /opt/java/openjdk/bin/javac -J-Xmx128m -J-XX:ActiveProcessorCount=1 -J-XX:+UseSerialGC -encoding UTF-8 -d /tmp/classes /tmp/*.java && /opt/java/openjdk/bin/jar -J-Xmx128m -J-XX:ActiveProcessorCount=1 -J-XX:+UseSerialGC --create --file /tmp/program.jar -C /tmp/classes . && cat /tmp/program.jar`;
    runScript = `head -c "$1" > /tmp/program.jar && { /opt/java/openjdk/bin/java ${javaOptions} -cp /tmp/program.jar Main || exit 1; }`;
  }
  const compiled = await execute(
    host,
    'compile',
    compileScript,
    compileArgs,
    compileInput,
    language,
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
      // head consumes the exact prepared artifact length. The program inherits only the remaining case input.
      const run = await execute(
        host,
        'run',
        runScript,
        [String(compiled.stdout.length)],
        Buffer.concat([compiled.stdout, Buffer.from(test.input)]),
        language,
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
          ...(verdict === 'runtime_error' && run.stderr.length
            ? { diagnostic: display(run.stderr) }
            : {}),
        });
    }
  }
  return { verdict: cases.find((c) => c.verdict !== 'pass')?.verdict ?? 'pass', cases };
}
