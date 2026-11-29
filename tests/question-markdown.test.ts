import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import {
  splitQuestionMarkdown,
  questionsMarkdown,
  reconcileQuestions,
  spokenQuestionsSchema,
} from '../src/lib/question-markdown';
import { MarkdownPrompt } from '../src/components/markdown-prompt';

describe('question Markdown', () => {
  it('splits headings and retains paragraphs, nested lists and fenced examples', () => {
    const source =
      '## First?\n\nParagraph?\n\nMore.\n\n- a\n  - b\n\n```js\n## Example?\n```\n\n## Second\n\nEnd';
    const parsed = splitQuestionMarkdown(source);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].hint).toContain('## Example?');
    expect(parsed[0].hint).toContain('- a\n  - b');
    expect(splitQuestionMarkdown(questionsMarkdown(parsed))).toEqual(parsed);
  });
  it('round-trips underlined headings and preserves inline Markdown in both heading styles', () => {
    const parsed = splitQuestionMarkdown(
      'Your **first**\nquestion?\n---\n\nContext.\n\n## A `second` question? ##',
    );
    expect(parsed).toEqual([
      { label: 'Your **first** question?', hint: 'Context.' },
      { label: 'A `second` question?', hint: '' },
    ]);
    expect(splitQuestionMarkdown(questionsMarkdown(parsed))).toEqual(parsed);
  });
  it('splits only top-level numbered items and dedents their supporting content', () => {
    const parsed = splitQuestionMarkdown(
      '1. First?\n\n   Paragraph?\n\n   1. Nested\n   2. Nested two\n\n   ```\n   ## Example\n   ```\n\n2. Second\n\n   Last',
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].hint).toContain('1. Nested\n2. Nested two');
    expect(parsed[0].hint).toContain('```\n## Example\n```');
    expect(parsed[1]).toEqual({ label: 'Second', hint: 'Last' });
  });
  it('preserves settings and identifiers across edits, insertions, removals and reorder', () => {
    const original = [
      { id: 'first', label: 'First', hint: 'Body', required: true },
      { id: 'second', label: 'Second', hint: '', required: false },
    ];
    const create = () => ({ id: 'new', label: '', hint: '', required: false });
    const edited = reconcileQuestions('## Changed\n\nBody\n\n## Second', original, create);
    expect(edited[0]).toMatchObject({ id: 'first', required: true });
    const inserted = reconcileQuestions(
      '## New\n\n## Second\n\n## First\n\nBody',
      original,
      create,
    );
    expect(inserted.map((q) => q.id)).toEqual(['new', 'second', 'first']);
    expect(reconcileQuestions('## Second', original, create)[0].id).toBe('second');
  });
  it('retains identifiers after cut/paste and distinguishes identical headings', () => {
    const history = [
      { id: 'a', label: 'Same', hint: 'A', setting: true },
      { id: 'b', label: 'Same', hint: 'B', setting: false },
    ];
    const create = () => ({ id: 'new', label: '', hint: '', setting: false });
    const cut = reconcileQuestions('## Same\n\nB', history, create);
    const pasted = reconcileQuestions('## Same\n\nB\n\n## Same\n\nA', cut, create, history);
    expect(pasted.map((q) => q.id)).toEqual(['b', 'a']);
    expect(
      reconcileQuestions('## Same\n\nChanged\n\n## Same\n\nA', history, create).map((q) => q.id),
    ).toEqual(['b', 'a']);
  });
  it('keeps preambles and unindented paragraphs and tolerates incomplete markers', () => {
    expect(splitQuestionMarkdown('Introduction\n\n## First\n\nBody')[0].hint).toBe(
      'Introduction\n\nBody',
    );
    const parsed = splitQuestionMarkdown(
      'Intro\n\n1. First\n\nSupporting paragraph\n\n2. Second\n\nTail',
    );
    expect(parsed).toEqual([
      { label: 'First', hint: 'Intro\n\nSupporting paragraph' },
      { label: 'Second', hint: 'Tail' },
    ]);
    expect(() => splitQuestionMarkdown('1.')).not.toThrow();
    expect(() => splitQuestionMarkdown('  1. First\n  2. Second')).not.toThrow();
  });
  it('keeps question marks inside an unstructured prompt', () => {
    expect(splitQuestionMarkdown('Why?\n\nExample: what?')).toHaveLength(1);
  });
  it('rejects excessive prompts and duplicate IDs', () => {
    expect(
      spokenQuestionsSchema.safeParse([
        { id: 'x', label: 'X', hint: '' },
        { id: 'x', label: 'Y', hint: '' },
      ]).success,
    ).toBe(false);
  });
  it('renders Markdown without executable HTML, unsafe links or remote images', () => {
    const html = renderToStaticMarkup(
      // eslint-disable-next-line react/no-children-prop -- React.createElement requires the component's typed children prop.
      createElement(
        MarkdownPrompt,
        { children: '' },
        'Text **bold**\n\n<script>alert(1)</script>\n\n[bad](javascript:alert%281%29)\n\n![x](https://example.test/track)',
      ),
    );
    expect(html).toContain('<strong>bold</strong>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<img');
    expect(
      // eslint-disable-next-line react/no-children-prop -- Typed children prop for createElement.
      renderToStaticMarkup(createElement(MarkdownPrompt, { children: '' }, '<example>')),
    ).toContain('&lt;example&gt;');
  });
});
