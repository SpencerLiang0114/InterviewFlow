'use client';
import { useState, useTransition } from 'react';
import { QuestionMarkdownEditor } from '@/components/question-markdown-editor';
import { MarkdownPrompt } from '@/components/markdown-prompt';
import { Button } from '@/components/ui/button';
import { saveSpokenQuestions } from '@/modules/interviews/actions';
import type { MarkdownQuestion } from '@/lib/question-markdown';

export function SpokenQuestions({
  applicationId,
  assignmentId,
  initial,
  initialRevision,
  editable,
}: {
  applicationId: string;
  assignmentId: string;
  initial: MarkdownQuestion[];
  initialRevision: number;
  editable: boolean;
}) {
  const [questions, setQuestions] = useState(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <section aria-label="Spoken interview questions">
      <h3>Spoken questions</h3>
      {editable ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              const result = await saveSpokenQuestions(
                applicationId,
                assignmentId,
                revision,
                questions,
              ).catch(() => null);
              setFailed(!result?.ok);
              if (result?.ok) {
                setRevision(result.revision);
                setMessage('Spoken questions saved.');
              } else setMessage(result?.error ?? 'The change could not be confirmed. Try again.');
            });
          }}
        >
          <QuestionMarkdownEditor
            label="Spoken questions Markdown"
            questions={questions}
            onChange={setQuestions}
            create={() => ({ id: `q-${crypto.randomUUID()}`, label: '', hint: '' })}
          />
          <Button disabled={pending} type="submit">
            Save spoken questions
          </Button>
        </form>
      ) : (
        <ol>
          {questions.map((question) => (
            <li key={question.id} data-question-id={question.id}>
              <MarkdownPrompt>{`### ${question.label}\n\n${question.hint}`}</MarkdownPrompt>
            </li>
          ))}
        </ol>
      )}
      {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
    </section>
  );
}
