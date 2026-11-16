'use client';
import type { Criterion, ReviewContent } from '@/lib/domain';

type Assessment = ReviewContent['criteria'][string];

export function ReviewCriterion({
  criterion: c,
  index: i,
  heading: Heading = 'h3',
  value: v = { level: '', note: '' },
  onChange,
}: {
  criterion: Criterion;
  index: number;
  heading?: 'h3' | 'h4';
  value?: Assessment;
  onChange: (value: Assessment) => void;
}) {
  return (
    <div className="criterion">
      <div className="criterion-title">
        <span>{i + 1}</span>
        <Heading>{c.name}</Heading>
      </div>
      <p className="field-hint">{c.description}</p>
      <label className="small" htmlFor={`level-${c.id}`}>
        Assessment
      </label>
      <select
        id={`level-${c.id}`}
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
      {v.level && (
        <p className="anchor-description">
          {v.level === 'not_enough_evidence'
            ? 'The application does not provide enough information to assess this criterion. Describe what evidence is missing.'
            : c.levels.find((l) => l.value === v.level)?.description}
        </p>
      )}
      <details className="rubric-anchors">
        <summary>Read all level descriptions</summary>
        {c.levels.map((l) => (
          <p key={l.value}>
            <strong>{l.label}: </strong>
            {l.description}
          </p>
        ))}
      </details>
      <label htmlFor={`note-${c.id}`} className="small">
        Supporting evidence <span className="required">Required</span>
      </label>
      <textarea
        id={`note-${c.id}`}
        rows={3}
        maxLength={2000}
        value={v.note}
        onChange={(e) => onChange({ ...v, note: e.target.value })}
        placeholder="Point to a specific example, or explain what is missing."
      />
      <span className="field-hint small">10–2,000 characters</span>
    </div>
  );
}
