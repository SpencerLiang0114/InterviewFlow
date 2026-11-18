'use client';

import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import { CodingQuestionEditor } from './coding-question-editor';
import { attachCodingQuestion } from '@/modules/coding/actions';
import { Button } from '@/components/ui/button';
import { staffHref } from '@/lib/queue';

export function AssignCodingQuestion({
  assignmentId,
  organizationId,
  cycleId,
  bank,
}: {
  assignmentId: string;
  organizationId: string;
  cycleId: string;
  bank: { id: string; title: string; revision: number }[];
}) {
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLDetailsElement>(null);
  function added() {
    setChoice('');
    setError('');
    if (panel.current) panel.current.open = false;
  }
  const saved = bank.find((q) => q.id === choice);
  return (
    <details ref={panel} className="coding-assignment">
      <summary>Add a coding question</summary>
      <div className="field">
        <label htmlFor="interview-coding-question">Question</label>
        <select
          id="interview-coding-question"
          value={choice}
          onChange={(event) => {
            setChoice(event.target.value);
            setError('');
          }}
          disabled={pending}
        >
          <option value="">Choose a question</option>
          <option value="new">Create a new question</option>
          {bank.map((q) => (
            <option key={q.id} value={q.id}>
              {q.title} · v{q.revision}
            </option>
          ))}
        </select>
      </div>
      {saved && (
        <div className="cycle-actions">
          <Link
            href={staffHref('/workspace/questions', {
              org: organizationId,
              cycle: cycleId,
              question: saved.id,
            })}
          >
            View bank question
          </Link>
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await attachCodingQuestion(assignmentId, {
                  saved: { id: saved.id, revision: saved.revision },
                }).catch(() => null);
                if (!result?.ok)
                  setError(result?.error ?? 'Unable to assign this question. Please try again.');
                else added();
              })
            }
          >
            Assign version {saved.revision}
          </Button>
        </div>
      )}
      {choice === 'new' && (
        <CodingQuestionEditor
          buttonLabel="Save and assign question"
          onSave={async (question) => {
            const result = await attachCodingQuestion(assignmentId, { question });
            if (result.ok) added();
            return result;
          }}
        />
      )}
      {error && (
        <p role="alert" className="error-summary">
          {error}
        </p>
      )}
    </details>
  );
}
