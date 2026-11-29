import { expect, it, vi, afterEach } from 'vitest';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { importLeetCode } from '../src/modules/coding/leetcode';
import { kitFiles, type ReleasedQuestion } from '../src/modules/coding/offline-kit';

const statement = 'Echo\nReturn the values.\nExample 1:\nInput: nums = [1,2,3]\nOutput: [1,2,3]';
const starters = {
  cpp: 'class Solution { public: vector<int> echo(vector<int>& nums) { return nums; } };',
  python3:
    'class Solution:\n    def echo(self, nums: List[int]) -> List[int]:\n        return nums',
  java: 'class Solution { public List<Integer> echo(List<Integer> nums) { return nums; } }',
};
afterEach(() => vi.unstubAllGlobals());

function questionJson(languages = Object.keys(starters)) {
  // Plain text content is valid HTML and exercises snippet selection without a DOM test dependency.
  vi.stubGlobal('document', {
    createElement: () => {
      const content = { textContent: '', querySelectorAll: () => [] };
      return {
        content,
        set innerHTML(value: string) {
          content.textContent = value;
        },
      };
    },
  });
  return JSON.stringify({
    title: 'Echo',
    content: statement.slice(5),
    codeSnippets: languages.map((langSlug) => ({
      langSlug,
      code: starters[langSlug as keyof typeof starters],
    })),
  });
}

it('imports matching starters for all supplied languages and accepts a Python-only question', () => {
  const all = importLeetCode(questionJson(), '');
  expect(Object.keys(all.languages!)).toEqual(['cpp', 'python3', 'java']);
  for (const language of ['cpp', 'python3', 'java'] as const)
    expect(all.languages![language]!.starter_code).toBe(starters[language]);
  const python = importLeetCode(questionJson(['python3']), '');
  expect(Object.keys(python.languages!)).toEqual(['python3']);
  expect(python.examples).toEqual([{ input: '[[1,2,3]]', output: '[1,2,3]' }]);
  expect(python.driver_code).toContain('Solution().echo');
});

it('retains an explicitly pasted starter for the selected language', () => {
  const replacement = starters.java.replace('return nums;', 'return new ArrayList<>(nums);');
  const q = importLeetCode(questionJson(), replacement, 'java');
  expect(q.languages!.java!.starter_code).toBe(replacement);
  expect(q.languages!.cpp!.starter_code).toBe(starters.cpp);
});

for (const language of ['cpp', 'python3', 'java'] as const) {
  it(`runs a downloaded ${language} kit with only visible examples and preserves source`, async () => {
    const imported = importLeetCode(statement, starters[language], language);
    const question: ReleasedQuestion = { ...imported, assignment_id: 'a', question_id: 'q' };
    vi.stubGlobal(
      'fetch',
      async (url: string) => new Response(readFileSync(resolve('public', url.slice(1)))),
    );
    const files = await kitFiles(
      { ...question, private_cases: [{ input: 'SECRET', output: 'SECRET' }] } as ReleasedQuestion,
      starters[language],
      language,
    );
    expect(
      new TextDecoder().decode(
        files[
          language === 'cpp'
            ? 'solution.cpp'
            : language === 'python3'
              ? 'solution.py'
              : 'Solution.java'
        ],
      ),
    ).toBe(starters[language]);
    expect(
      Object.values(files).some((value) => new TextDecoder().decode(value).includes('SECRET')),
    ).toBe(false);
    const dir = mkdtempSync(join(tmpdir(), 'kit-test-'));
    try {
      for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), value);
      const run = spawnSync(process.execPath, [join(dir, 'check.mjs')], {
        encoding: 'utf8',
        timeout: 30000,
      });
      expect(run.stdout + run.stderr).toContain('Example 1 passed');
      expect(run.status).toBe(0);
      const examples = JSON.parse(readFileSync(join(dir, 'examples.json'), 'utf8'));
      examples.examples[0].output = '[9]';
      writeFileSync(join(dir, 'examples.json'), JSON.stringify(examples));
      const failed = spawnSync(process.execPath, [join(dir, 'check.mjs')], {
        encoding: 'utf8',
        timeout: 30000,
      });
      expect(failed.stdout).toContain('Example 1 failed');
      expect(failed.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
}

it('does not offer a fallback C++ kit for a question explicitly configured only for Python', async () => {
  const q = importLeetCode(statement, starters.python3, 'python3');
  await expect(kitFiles({ ...q, assignment_id: 'a', question_id: 'q' }, '', 'cpp')).rejects.toThrow(
    'not configured',
  );
});

it('runs Java array and nested-list arguments with exact long values and escaped strings', async () => {
  const source =
    'class Solution { public List<Object> echo(List<List<Long>> nested, long[][] matrix, String[] words, char[] chars) { return Arrays.asList(nested, matrix, words, chars); } }';
  const q = importLeetCode(
    'Echo\nReturn values.\nExample 1:\nInput: nested = [[9007199254740993]], matrix = [[9223372036854775807]], words = ["a\\n\\\"b"], chars = ["x","y"]\nOutput: [[[9007199254740993]],[[9223372036854775807]],["a\\n\\\"b"],["x","y"]]',
    source,
    'java',
  );
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(readFileSync(resolve('public', url.slice(1)))),
  );
  const files = await kitFiles({ ...q, assignment_id: 'a', question_id: 'q' }, source, 'java');
  const dir = mkdtempSync(join(tmpdir(), 'kit-java-types-'));
  try {
    for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), value);
    const run = spawnSync(process.execPath, [join(dir, 'check.mjs')], {
      encoding: 'utf8',
      timeout: 30000,
    });
    expect(run.stdout + run.stderr).toContain('Example 1 passed');
    expect(run.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
