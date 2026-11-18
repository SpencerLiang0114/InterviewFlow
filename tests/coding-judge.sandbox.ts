import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { compilerImage, judge, requireCompiler, sandboxOptions } from '../scripts/judge/sandbox';

await requireCompiler();
for (const stage of ['compile', 'run'] as const) {
  const id = execFileSync('docker', ['create', ...sandboxOptions(stage), compilerImage, 'true'], {
    encoding: 'utf8',
  }).trim();
  try {
    const [container] = JSON.parse(execFileSync('docker', ['inspect', id], { encoding: 'utf8' }));
    const config = container.HostConfig;
    assert.equal(container.Config.User, '65534:65534');
    assert.equal(config.NetworkMode, 'none');
    assert.equal(config.IpcMode, 'none');
    assert.equal(config.ReadonlyRootfs, true);
    assert.equal(config.AutoRemove, true);
    assert.equal(config.Privileged, false);
    assert.deepEqual(config.CapDrop, ['ALL']);
    assert.deepEqual(config.SecurityOpt, ['no-new-privileges']);
    assert.equal(config.LogConfig.Type, 'none');
    assert.equal(config.NanoCpus, 1_000_000_000);
    assert.equal(config.Memory, (stage === 'compile' ? 512 : 128) * 1024 * 1024);
    assert.equal(config.MemorySwap, config.Memory);
    assert.equal(config.PidsLimit, 32);
    assert.deepEqual(Object.keys(config.Tmpfs), ['/tmp']);
    assert.equal(config.Binds?.length ?? 0, 0);
    assert.equal(container.Mounts.filter((m: { Type: string }) => m.Type !== 'tmpfs').length, 0);
  } finally {
    execFileSync('docker', ['rm', '-f', id], { stdio: 'ignore' });
  }
}

const example = [{ input: '1 2', output: '3' }];
const hidden = [{ input: '48321 378', output: '48699' }];
const correct =
  '#include <cstdio>\nint main(){int a,b; if(scanf("%d%d",&a,&b)==2) printf("%d  \\r\\n",a+b);}';
const wrong = '#include <iostream>\nint main(){std::cout << std::cin.rdbuf();}';
const result = await judge(wrong, 'submit', example, hidden);
assert.equal(result.verdict, 'wrong_answer');
assert.deepEqual(result.cases, [
  { kind: 'example', index: 1, verdict: 'wrong_answer', actual: '1 2', expected: '3' },
  { kind: 'private', index: 1, verdict: 'wrong_answer' },
]);
assert.doesNotMatch(JSON.stringify(result), /48321|48699/);
const syntax = await judge('int main( {', 'examples', example, hidden);
assert.equal(syntax.verdict, 'compile_error');
assert.match(syntax.diagnostic!, /error/i);
assert.deepEqual(syntax.cases, []);

for (const [source, expected] of [
  ['int main(){return 9;}', 'runtime_error'],
  ['#include <unistd.h>\nint main(){sleep(5);}', 'timeout'],
  ['#include <cstdio>\nint main(){for(int i=0;i<40000;i++) putchar(97);}', 'runtime_error'],
]) {
  const failed = await judge(source, 'examples', example, hidden);
  assert.equal(failed.verdict, expected);
  assert.equal(failed.cases.length, 1);
  assert.equal(failed.cases[0].kind, 'example');
}

// A healthy subsequent submission uses fresh cases and sandboxes.
const passed = await judge(
  correct,
  'submit',
  Array(20).fill(example[0]),
  Array(20).fill(hidden[0]),
);
assert.equal(passed.cases.length, 40);
assert.equal(passed.verdict, 'pass');
assert.deepEqual(passed.cases[39], { kind: 'private', index: 20, verdict: 'pass' });
console.log(
  'PASS pinned C++ sandbox, isolation, verdicts, bounded output, private results and recovery',
);

const imported = await judge(
  'class Solution { public: vector<int> pairValues(vector<int>& a, int n) { return {n,a[0]}; } };',
  'submit',
  [{ input: '[[5,2],3]', output: '[5,3]' }],
  [{ input: '[[7,1],9]', output: '[7,9]' }],
  'int main() { return interview::run(&Solution::pairValues); }',
  'unordered',
);
assert.equal(imported.verdict, 'pass', JSON.stringify(imported));
assert.deepEqual(imported.cases[1], { kind: 'private', index: 1, verdict: 'pass' });
