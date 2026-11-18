import { expect, it } from 'vitest';
import { importLeetCode } from '../src/modules/coding/leetcode';
import { matchesOutput } from '../public/coding-kit/compare.mjs';

it('imports named arguments, quoted delimiters, array inputs and the original C++ starter', () => {
  const starter = 'class Solution { public: string pick(string s, vector<int>& a) { } };';
  const q = importLeetCode(
    '12. Pick a value\nReturn a value.\nExample 1:\nInput: s = "a, b", a = [1,2]\nOutput: "a, b"\nExplanation: The string is preserved.\nConstraints:\nAt least one value.',
    starter,
  );
  expect(q.title).toBe('Pick a value');
  expect(q.examples).toEqual([{ input: '["a, b",[1,2]]', output: '"a, b"' }]);
  expect(q.prompt).toContain('The string is preserved.');
  expect(q.prompt).toContain('Constraints:');
  expect(q.starter_code).toBe(starter);
  expect(q.driver_code).toContain('&Solution::pick');
  expect(q.private_cases).toEqual([]);
});
it('rejects incomplete example pairs before they reach the bank', () => {
  expect(() =>
    importLeetCode('Pick\nPick one.\nExample 1:\nInput: n = 2', 'int main() {}'),
  ).toThrow(/Input and an Output/);
});
it('compares JSON results with the specified ordering and keeps adjacent large integers distinct', () => {
  expect(matchesOutput('[[1,2],[3]]', '[[3],[1,2]]', 'unordered')).toBe(true);
  expect(matchesOutput('[[2,1],[3]]', '[[3],[1,2]]', 'unordered')).toBe(false);
  expect(matchesOutput('[[2,1],[3]]', '[[3],[1,2]]', 'nested_unordered')).toBe(true);
  expect(matchesOutput('[9007199254740993]', '[9007199254740992]', 'json')).toBe(false);
});
