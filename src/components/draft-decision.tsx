'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import type { Tables } from '@/lib/database.types';
import type { Subteam } from '@/lib/domain';
import { saveDraftDecision } from '@/modules/decisions/actions';
import { decisionOutcomes, decisionTextLimit } from '@/modules/decisions/model';
import { Button } from '@/components/ui/button';

export function DraftDecision({
  applicationId,
  draft,
  published,
  subteams,
  previewHref,
}: {
  applicationId: string;
  draft: Tables<'draft_decisions'> | null;
  published: boolean;
  subteams: Subteam[];
  previewHref: string;
}) {
  const [outcome, setOutcome] = useState(draft?.outcome ?? '');
  const [revision, setRevision] = useState(draft?.revision ?? 0);
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<{ error?: string; conflict?: boolean } | null>(null);
  return (
    <section className="screening-management" id="decision" aria-labelledby="decision-heading">
      <div className="management-section-heading">
        <h2 id="decision-heading">Draft decision</h2>
        <Link href={previewHref}>Decision preview</Link>
      </div>
      {published && (
        <p className="small muted">
          This version is published. Save and publish a new draft to change the applicant’s
          decision.
        </p>
      )}
      <form
        onChange={() => {
          if (!status?.conflict) setStatus(null);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          setStatus(null);
          startTransition(async () => {
            const result = await saveDraftDecision({
              applicationId,
              revision,
              outcome,
              internalRationale: fields.get('rationale'),
              applicantMessage: fields.get('message'),
              acceptedSubteam: fields.get('subteam') || undefined,
            }).catch(() => null);
            if (result?.ok) setRevision(result.revision);
            setStatus(
              result?.ok
                ? {}
                : {
                    error: result?.error ?? 'Save could not be confirmed. Try again.',
                    conflict: result?.conflict,
                  },
            );
          });
        }}
      >
        <fieldset className="plain-fieldset" disabled={pending}>
          <div className="field">
            <label htmlFor="decision-outcome">Outcome</label>
            <select
              id="decision-outcome"
              required
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
            >
              <option value="" disabled>
                Choose an outcome
              </option>
              {Object.entries(decisionOutcomes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {outcome === 'accepted' && (
            <div className="field">
              <label htmlFor="decision-subteam">Accepted subteam (optional)</label>
              <select
                id="decision-subteam"
                name="subteam"
                defaultValue={draft?.accepted_subteam ?? ''}
              >
                <option value="">No subteam</option>
                {subteams.map((subteam) => (
                  <option key={subteam.id} value={subteam.id}>
                    {subteam.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="decision-rationale">Internal rationale</label>
            <textarea
              id="decision-rationale"
              name="rationale"
              maxLength={decisionTextLimit}
              defaultValue={draft?.internal_rationale}
            />
          </div>
          <div className="field">
            <label htmlFor="decision-message">Applicant message</label>
            <textarea
              id="decision-message"
              name="message"
              maxLength={decisionTextLimit}
              defaultValue={draft?.applicant_message}
            />
          </div>
          <div className="cycle-actions">
            <Button type="submit" disabled={status?.conflict}>
              {pending ? 'Saving…' : 'Save draft decision'}
            </Button>
            {status?.conflict && (
              <Button type="button" variant="outline" onClick={() => window.location.reload()}>
                Reload application
              </Button>
            )}
          </div>
          <p role="alert" className="error-text">
            {status?.error}
          </p>
          <p role="status">{status && !status.error ? 'Decision draft saved.' : ''}</p>
        </fieldset>
      </form>
    </section>
  );
}
