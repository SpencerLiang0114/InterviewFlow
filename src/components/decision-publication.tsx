'use client';

import { useActionState, type ReactNode } from 'react';
import { publishDecisionSelection } from '@/modules/decisions/actions';
import { Button } from '@/components/ui/button';

export function DecisionPublication({
  cycleId,
  readyCount,
  reloadHref,
  children,
}: {
  cycleId: string;
  readyCount: number;
  reloadHref: string;
  children: ReactNode;
}) {
  const [result, action, pending] = useActionState(
    publishDecisionSelection.bind(null, cycleId),
    null,
  );
  if (readyCount === 0 && !result) return null;
  return (
    <section className="cycle-section decision-preview" aria-label="Ready to publish">
      <h2 id="ready-decisions-heading">
        {readyCount ? `Ready to publish (${readyCount})` : 'Publication'}
      </h2>
      <form action={action} aria-labelledby="ready-decisions-heading">
        {readyCount > 0 && (
          <fieldset
            className="plain-fieldset"
            disabled={pending || (result?.ok === false && result.conflict)}
          >
            <legend className="sr-only">Decisions to publish</legend>
            {children}
            <Button type="submit" className="decision-confirm">
              {pending ? 'Publishing…' : 'Confirm publication'}
            </Button>
          </fieldset>
        )}
        {result?.ok === false && (
          <p className="error-text" role="alert">
            {result.error} {result.conflict && <a href={reloadHref}>Reload preview</a>}
          </p>
        )}
        <p role="status">
          {result?.ok &&
            (result.count === 1 ? '1 decision published.' : `${result.count} decisions published.`)}
        </p>
      </form>
    </section>
  );
}
