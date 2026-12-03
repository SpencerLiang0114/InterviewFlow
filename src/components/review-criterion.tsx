'use client';
import type { Criterion, ReviewContent } from '@/lib/domain';

type Assessment = ReviewContent['criteria'][string];

export function ReviewCriterion({
  criterion: c,
  index: i,
  heading: Heading = 'h3',
  idPrefix = '',
  required = false,
  value: v = { level: '', note: '' },
  onChange,
}: {
  criterion: Criterion;
  index: number;
  heading?: 'h3' | 'h4';
  idPrefix?: string;
  required?: boolean;
  value?: Assessment;
  onChange: (value: Assessment) => void;
}) {
  return (
    <div className="criterion" role="group" aria-labelledby={`${idPrefix}criterion-${c.id}`}>
      <div className="criterion-title">
        <span>{i + 1}</span>
        <Heading id={`${idPrefix}criterion-${c.id}`}>{c.name}</Heading>
      </div>
      <details className="rating-guide">
        <summary>Rating guide</summary>
        <p>{c.description}</p>
        <dl>
          {c.levels.map((level) => (
            <div key={level.value}>
              <dt>{level.label}</dt>
              <dd>{level.description}</dd>
            </div>
          ))}
        </dl>
      </details>
      <label className="small" htmlFor={`${idPrefix}level-${c.id}`}>
        Assessment
      </label>
      <select
        id={`${idPrefix}level-${c.id}`}
        name={`${idPrefix}level-${c.id}`}
        required={required}
        value={v.level}
        onChange={(e) => onChange({ ...v, level: e.target.value as typeof v.level })}
      >
        <option value="">Choose an assessment</option>
        {c.levels.map((l) => (
          <option key={l.value} value={l.value}>
            {l.label}
          </option>
        ))}
        <option value="not_enough_evidence">Not enough evidence</option>
      </select>
      <label htmlFor={`${idPrefix}note-${c.id}`} className="small">
        Supporting evidence <span className="muted">Optional</span>
      </label>
      <textarea
        id={`${idPrefix}note-${c.id}`}
        name={`${idPrefix}note-${c.id}`}
        rows={3}
        maxLength={2000}
        value={v.note}
        onChange={(e) => onChange({ ...v, note: e.target.value })}
      />
      <span className="field-hint small">Up to 2,000 characters</span>
    </div>
  );
}
