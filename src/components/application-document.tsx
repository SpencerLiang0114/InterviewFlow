import { MarkdownPrompt, MarkdownLabel } from '@/components/markdown-prompt';
import { ExternalLink } from 'lucide-react';
import { resumeHref } from '@/lib/resume';
import type { Submission } from '@/lib/domain';
export function ApplicationDocument({
  snapshot,
  applicationId,
  showEmail = true,
  preview = false,
}: {
  snapshot: Submission;
  applicationId?: string;
  showEmail?: boolean;
  preview?: boolean;
}) {
  const NameHeading = preview ? 'h5' : 'h1';
  const AnswerHeading = preview ? 'h6' : 'h2';
  return (
    <article className="application-document">
      <header>
        <NameHeading>{snapshot.preferred_name}</NameHeading>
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
      <div className="document-answers">
        {snapshot.form_definition.map((q) => {
          const answer = snapshot.answers[q.id];
          const value = Array.isArray(answer) ? answer.join(', ') : answer;
          return (
            <section key={q.id}>
              <AnswerHeading>
                <MarkdownLabel>{q.label}</MarkdownLabel>
              </AnswerHeading>
              {q.hint && <MarkdownPrompt>{q.hint}</MarkdownPrompt>}
              {q.type === 'url' && value ? (
                <a href={value} target="_blank" rel="noopener noreferrer" className="document-link">
                  {value}
                  <ExternalLink size={14} />
                </a>
              ) : (
                <p className={value ? '' : 'muted'}>{value || 'Not provided'}</p>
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
