'use client';
import { useId, useRef, useState } from 'react';
import { MarkdownPrompt } from '@/components/markdown-prompt';
import {
  questionsMarkdown,
  reconcileQuestions,
  type MarkdownQuestion,
} from '@/lib/question-markdown';

export function QuestionMarkdownEditor<T extends MarkdownQuestion>({
  label,
  questions,
  onChange,
  create,
}: {
  label: string;
  questions: T[];
  onChange: (questions: T[]) => void;
  create: () => T;
}) {
  const editorId = useId();
  const history = useRef(new Map(questions.map((q) => [q.id, q])));
  const [source, setSource] = useState(() => questionsMarkdown(questions));
  const [lastQuestions, setLastQuestions] = useState(questions);
  // Per-question controls remain available and keep the source synchronized.
  if (questions !== lastQuestions) {
    setLastQuestions(questions);
    setSource(questionsMarkdown(questions));
  }
  return (
    <>
      <div className="field">
        <label htmlFor={editorId}>{label}</label>
        <textarea
          id={editorId}
          rows={12}
          value={source}
          onChange={(event) => {
            const value = event.target.value;
            questions.forEach((q) => history.current.set(q.id, q));
            const next = reconcileQuestions(value, questions, create, [
              ...history.current.values(),
            ]);
            next.forEach((q) => history.current.set(q.id, q));
            setSource(value);
            setLastQuestions(next);
            onChange(next);
          }}
        />
      </div>
      <ol aria-label="Question preview" className="question-preview">
        {questions.map((question) => (
          <li key={question.id}>
            <MarkdownPrompt>{`### ${question.label}\n\n${question.hint}`}</MarkdownPrompt>
          </li>
        ))}
      </ol>
    </>
  );
}
