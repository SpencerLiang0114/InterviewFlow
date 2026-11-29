import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { z } from 'zod';

export type MarkdownQuestion = { id: string; label: string; hint: string };
export const spokenQuestionsSchema = z
  .array(
    z.strictObject({
      id: z
        .string()
        .max(80)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      label: z.string().trim().min(1).max(200),
      hint: z.string().max(1000),
    }),
  )
  .max(20)
  .refine((items) => new Set(items.map((q) => q.id)).size === items.length);

/** Only document-level headings/items delimit questions; Markdown parsing owns fences and nesting. */
export function splitQuestionMarkdown(source: string): Omit<MarkdownQuestion, 'id'>[] {
  const tree = unified().use(remarkParse).parse(source);
  const headings = tree.children.flatMap((node) =>
    node.type === 'heading' && node.depth === 2 ? [node] : [],
  );
  if (headings.length) {
    return headings.map((node, index) => {
      const first = node.children[0];
      const last = node.children.at(-1);
      return {
        label:
          first && last
            ? source
                .slice(first.position!.start.offset!, last.position!.end.offset!)
                .replace(/\r?\n[ \t]*/g, ' ')
                .trim()
            : '',
        hint: [
          index === 0 ? source.slice(0, node.position!.start.offset!).trim() : '',
          source
            .slice(
              node.position!.end.offset!,
              headings[index + 1]?.position!.start.offset ?? source.length,
            )
            .trim(),
        ]
          .filter(Boolean)
          .join('\n\n'),
      };
    });
  }
  const items = tree.children.flatMap((node) =>
    node.type === 'list' && node.ordered ? node.children : [],
  );
  if (items.length) {
    return items.map((item, index) => {
      const raw = source.slice(
        item.position!.start.offset!,
        items[index + 1]?.position!.start.offset ?? source.length,
      );
      const lines = raw.split('\n');
      const marker = lines[0].match(/^ {0,3}\d+[.)](?:[ \t]+|$)/)?.[0] ?? '';
      const label = lines[0].slice(marker.length).trim();
      const body = lines
        .slice(1)
        .map((line) =>
          line.startsWith(' '.repeat(marker.length)) ? line.slice(marker.length) : line,
        )
        .join('\n')
        .trim();
      return {
        label,
        hint: [index === 0 ? source.slice(0, item.position!.start.offset!).trim() : '', body]
          .filter(Boolean)
          .join('\n\n'),
      };
    });
  }
  const [label = '', ...body] = source.trim().split('\n');
  return source.trim() ? [{ label: label.replace(/^#\s+/, ''), hint: body.join('\n').trim() }] : [];
}

export function questionsMarkdown(questions: Pick<MarkdownQuestion, 'label' | 'hint'>[]) {
  return questions.map((q) => `## ${q.label}${q.hint ? `\n\n${q.hint}` : ''}`).join('\n\n');
}

/** Match unchanged prompts first so insertion/reordering cannot shift their answer identifiers. */
export function reconcileQuestions<T extends MarkdownQuestion>(
  source: string,
  previous: T[],
  create: () => T,
  history: T[] = [],
): T[] {
  const parsed = splitQuestionMarkdown(source);
  const used = new Set<string>();
  const candidates = [
    ...previous,
    ...history.filter((old) => !previous.some((q) => q.id === old.id)),
  ];
  const matches = parsed.map((q) => {
    const match = candidates.find(
      (old) => !used.has(old.id) && old.label === q.label && old.hint === q.hint,
    );
    if (match) used.add(match.id);
    return match;
  });
  parsed.forEach((q, index) => {
    if (matches[index]) return;
    const match = candidates.find((old) => !used.has(old.id) && old.label === q.label);
    if (match) {
      matches[index] = match;
      used.add(match.id);
    }
  });
  const remaining = previous.filter((q) => !used.has(q.id));
  // A same-size edit retains settings even when the author rewrites every heading.
  return parsed.map((q, index) => ({
    ...(matches[index] ??
      (parsed.length === previous.length ? remaining.shift() : undefined) ??
      create()),
    ...q,
  }));
}
