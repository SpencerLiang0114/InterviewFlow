import { describe, it, expect } from 'vitest';
import { applicationSchema, safeReturnPath, validateReview } from '../src/lib/domain';
import { questions, subteams, rubric, draft, review } from '../scripts/fixtures';
describe('validation boundaries', () => {
  it('accepts evidence from fictional schoolwork and missing optional links', () =>
    expect(applicationSchema(questions, subteams).safeParse(draft()).success).toBe(true));
  it('rejects duplicate preferences, missing evidence and unsafe links', () => {
    const d = draft();
    d.preferences = ['build', 'build'];
    d.answers.learning = ' ';
    d.answers.link = 'javascript:alert(1)';
    const r = applicationSchema(questions, subteams).safeParse(d);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues).toHaveLength(3);
  });
  it('requires evidence even when there is not enough evidence to assess', () => {
    const r = review(5);
    expect(validateReview(r, rubric)).toEqual([]);
    r.criteria.learning.note = '';
    expect(validateReview(r, rubric)).toHaveLength(1);
  });
  it('keeps return navigation on the current origin', () => {
    expect(safeReturnPath('//evil.test')).toBe('/dashboard');
    expect(safeReturnPath('/\\evil.test')).toBe('/dashboard');
    expect(safeReturnPath('https://evil.test')).toBe('/dashboard');
    expect(safeReturnPath('/workspace?q=maya')).toBe('/workspace?q=maya');
  });
});
