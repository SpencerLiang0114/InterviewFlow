'use client';

import { useActionState, type ReactNode } from 'react';
import { publishDecisionSelection } from '@/modules/decisions/actions';
import { Button } from '@/components/ui/button';

export function DecisionPublication({
  cycleId,
  hasReadyDecisions,
  reloadHref,
  children,
}: {
  cycleId: string;
  hasReadyDecisions: boolean;
  reloadHref: string;
  children: ReactNode;
}) {
  const [result, action, pending] = useActionState(
    publishDecisionSelection.bind(null, cycleId),
    null,
  );
  return (
    <form action={action} aria-labelledby="ready-decisions-heading">
      {hasReadyDecisions ? (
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
      ) : (
        children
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
  );
}
