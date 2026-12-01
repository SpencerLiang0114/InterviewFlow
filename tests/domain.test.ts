import { describe, it, expect } from 'vitest';
import {
  applicationSchema,
  cycleDateTime,
  formatDate,
  formDefinitionSchema,
  rubricDefinitionSchema,
  safeReturnPath,
  validateReview,
} from '../src/lib/domain';
import { questions, subteams, rubric, draft, review } from '../scripts/fixtures';

it('uses the cycle timezone and the same timestamp layout for deadlines and saved work', () => {
  const instant = '2028-06-30T23:30:00Z';
  expect(formatDate(instant, 'Asia/Tokyo')).toBe('Jul 1, 2028, 8:30 AM GMT+9');
  expect(cycleDateTime(instant, 'America/New_York', 'long')).toEqual({
    date: 'June 30, 2028',
    time: '7:30 PM EDT',
  });
});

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
  it('allows missing supporting evidence', () => {
    const r = review(5);
    expect(validateReview(r, rubric)).toEqual([]);
    r.criteria.learning.note = '';
    expect(validateReview(r, rubric)).toEqual([]);
  });
  it('keeps return navigation on the current origin', () => {
    expect(safeReturnPath('//evil.test')).toBe('/dashboard');
    expect(safeReturnPath('/\\evil.test')).toBe('/dashboard');
    expect(safeReturnPath('https://evil.test')).toBe('/dashboard');
    expect(safeReturnPath('/workspace?q=maya')).toBe('/workspace?q=maya');
  });
});

describe('cycle definitions', () => {
  const text = questions[0];
  const select = { ...text, type: 'single_select', limit: 12, options: ['Build', 'Research'] };

  it('accepts ordered questions, all five types, and empty definition lists for drafts', () => {
    expect(formDefinitionSchema.parse([])).toEqual([]);
    expect(rubricDefinitionSchema.parse([])).toEqual([]);
    const definition = [
      { ...select, id: 'tracks', type: 'multi_select' },
      text,
      { ...text, id: 'tagline', type: 'short_text' },
      { ...select, id: 'track' },
      questions[3],
    ];
    expect(formDefinitionSchema.parse(definition)).toEqual(definition);
    expect(rubricDefinitionSchema.parse(rubric)).toEqual(rubric);
  });

  it.each(
    [
      [text, text],
      [{ ...text, id: 'bad.id' }],
      [{ ...text, id: 'constructor' }],
      [{ ...text, label: '\t' }],
      [{ ...text, type: 'number' }],
      [{ ...text, required: 'false' }],
      [{ ...text, limit: 0 }],
      [{ ...text, limit: 1.5 }],
      [{ ...text, limit: 4001 }],
      [{ ...text, options: select.options }],
      [{ ...select, options: undefined }],
      [{ ...select, options: ['Build', 'Build'] }],
      [{ ...select, options: ['Build', ' '] }],
      [{ ...select, options: ['Build', ' Research'] }],
      [{ ...select, limit: 4 }],
    ].map((definition) => [definition]),
  )('rejects invalid questions %#', (definition) => {
    expect(formDefinitionSchema.safeParse(definition).success).toBe(false);
  });

  it('requires unique criterion IDs and exactly one definition for each of the four levels', () => {
    const c = rubric[0];
    for (const invalid of [
      [c, c],
      [{ ...c, id: '.' }],
      [{ ...c, levels: c.levels.slice(1) }],
      [{ ...c, levels: [c.levels[1], ...c.levels.slice(1)] }],
      [{ ...c, levels: [{ ...c.levels[0], value: '5' }, ...c.levels.slice(1)] }],
      [{ ...c, levels: [{ ...c.levels[0], value: 'not_enough_evidence' }, ...c.levels.slice(1)] }],
      [{ ...c, levels: [{ ...c.levels[0], description: '' }, ...c.levels.slice(1)] }],
    ]) {
      expect(rubricDefinitionSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('validates exact answers and limits for configured questions', () => {
    const schema = applicationSchema(
      formDefinitionSchema.parse([
        { ...text, id: 'short', type: 'short_text', limit: 4 },
        { ...select, id: 'single' },
        { ...select, id: 'multi', type: 'multi_select' },
        { ...questions[3], required: true },
      ]),
      subteams,
    );
    const valid = {
      short: '🧪🧪',
      single: 'Build',
      multi: ['Research'],
      link: 'https://example.test/work',
    };
    expect(schema.safeParse({ ...draft(), answers: valid }).success).toBe(true);
    for (const patch of [
      { short: ['Text'] },
      { short: '🧪🧪a' },
      { single: 'Unknown' },
      { multi: 'Build' },
      { multi: [] },
      { multi: ['Build', 'Build'] },
      { multi: ['Unknown'] },
      { link: 'https:///page' },
      { unknown: 'Text' },
    ]) {
      expect(schema.safeParse({ ...draft(), answers: { ...valid, ...patch } }).success).toBe(false);
    }
  });
});
