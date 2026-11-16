import { ExternalLink } from 'lucide-react';
import type { Submission } from '@/lib/domain';
export function ApplicationDocument({
  snapshot,
  showEmail = true,
}: {
  snapshot: Submission;
  showEmail?: boolean;
}) {
  return (
    <article className="application-document">
      <header>
        <span className="eyeline">Application</span>
        <h1>{snapshot.preferred_name}</h1>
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
        {snapshot.form_definition.map((q) => (
          <section key={q.id}>
            <h2>{q.label}</h2>
            {q.type === 'url' && snapshot.answers[q.id] ? (
              <a
                href={String(snapshot.answers[q.id])}
                target="_blank"
                rel="noopener noreferrer"
                className="document-link"
              >
                {String(snapshot.answers[q.id])}
                <ExternalLink size={14} />
              </a>
            ) : (
              <p className={!snapshot.answers[q.id] ? 'muted' : ''}>
                {Array.isArray(snapshot.answers[q.id])
                  ? (snapshot.answers[q.id] as string[]).join(', ')
                  : snapshot.answers[q.id] || 'Not provided'}
              </p>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}
