import { MarkdownPrompt, MarkdownLabel } from '@/components/markdown-prompt';
import { ExternalLink } from 'lucide-react';
import { resumeHref } from '@/lib/resume';
import type { Submission } from '@/lib/domain';
export function ApplicationDocument({
  snapshot,
  children,
  applicationId,
  showEmail = true,
  heading = 'h1',
}: {
  snapshot: Submission;
  children?: React.ReactNode;
  applicationId?: string;
  showEmail?: boolean;
  heading?: 'h1' | 'h2' | 'h5';
}) {
  const NameHeading = heading;
  const AnswerHeading = heading === 'h5' ? 'h6' : heading === 'h2' ? 'h3' : 'h2';
  return (
    <article className="application-document">
      <header>
        <NameHeading className="document-name">{snapshot.preferred_name}</NameHeading>
        <p className="muted">
          Class of {snapshot.graduation_year}
          {snapshot.major ? ` · ${snapshot.major}` : ''}
        </p>
        {showEmail && <p className="small muted">{snapshot.email}</p>}
        <div className="preferences">
          {snapshot.preferences.map((id, i) => (
            <span key={id}>
              <span className="preference-number">{i + 1}</span>
              {snapshot.subteams.find((s) => s.id === id)?.name ?? id}
            </span>
          ))}
        </div>
      </header>
      {children}
      <div className="document-answers" id="application-answers">
        {snapshot.form_definition.map((q) => {
          const answer = snapshot.answers[q.id];
          const value = Array.isArray(answer) ? answer.join(', ') : answer;
          return (
            <section key={q.id}>
              <AnswerHeading className="answer-heading">
                <MarkdownLabel>{q.label}</MarkdownLabel>
              </AnswerHeading>
              {q.type === 'url' && value ? (
                <a href={value} target="_blank" rel="noopener noreferrer" className="document-link">
                  {value}
                  <ExternalLink size={14} />
                </a>
              ) : (
                <p className={value ? '' : 'muted'}>{value || 'Not provided'}</p>
              )}
              {q.hint && (
                <details className="prompt-guidance">
                  <summary>Question guidance</summary>
                  <MarkdownPrompt>{q.hint}</MarkdownPrompt>
                </details>
              )}
            </section>
          );
        })}
      </div>
      {applicationId && snapshot.attachments?.length > 0 && (
        <a href={resumeHref(applicationId)} className="document-link resume-link">
          Download résumé (PDF)
        </a>
      )}
    </article>
  );
}
