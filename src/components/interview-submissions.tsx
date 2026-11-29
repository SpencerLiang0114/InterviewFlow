'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { CodingFeedback } from '@/components/coding-feedback';
import { getCodingSubmission } from '@/modules/coding/judge-actions';
import type { readSubmission } from '@/modules/coding/judge-service';
import { languageLabels } from '@/modules/coding/languages';
import { formatDate } from '@/lib/domain';

type Submission = Awaited<ReturnType<typeof readSubmission>>;

export function InterviewSubmissions({
  assignmentId,
  questionId,
  initial,
}: {
  assignmentId: string;
  questionId: string;
  initial: Submission;
}) {
  const [submission, setSubmission] = useState(initial);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  function load(id?: string) {
    setError('');
    startTransition(async () => {
      const response = await getCodingSubmission(assignmentId, questionId, id).catch(() => null);
      if (!response?.ok) {
        setError(response?.error ?? 'Unable to load submissions. Please try again.');
        return;
      }
      setSubmission(response.submission);
    });
  }
  return (
    <section className="interview-submissions" aria-labelledby={'submissions-' + questionId}>
      <header className="coding-panel-header">
        <h3 id={'submissions-' + questionId}>Submitted code</h3>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => load()}>
          Refresh latest
        </Button>
      </header>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      {submission ? (
        <>
          <p className="small muted">
            Version {submission.run.question_revision} ·{' '}
            <time dateTime={submission.run.created_at}>
              {formatDate(submission.run.created_at, 'UTC')}
            </time>
          </p>
          <CodingFeedback run={submission.run} />
          <details className="coding-assignment">
            <summary>View submitted {languageLabels[submission.run.language]} source</summary>
            <pre className="coding-output" tabIndex={0}>
              {submission.run.source}
            </pre>
          </details>
          {(submission.older || submission.newer) && (
            <div className="cycle-actions" aria-label="Submission history">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending || !submission.older}
                onClick={() => load(submission.older!)}
              >
                Older submission
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending || !submission.newer}
                onClick={() => load(submission.newer!)}
              >
                Newer submission
              </Button>
            </div>
          )}
        </>
      ) : (
        <p className="muted">No submissions yet.</p>
      )}
    </section>
  );
}
