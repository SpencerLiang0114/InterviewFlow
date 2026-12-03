'use client';

import { useActionState, useEffect, useRef, type ReactNode } from 'react';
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
  const feedback = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (result) feedback.current?.focus();
  }, [result]);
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
        <p
          ref={feedback}
          tabIndex={-1}
          role={result?.ok === false ? 'alert' : 'status'}
          className={result?.ok === false ? 'error-text' : undefined}
        >
          {result?.ok &&
            (result.count === 1 ? '1 decision published.' : `${result.count} decisions published.`)}
          {result?.ok === false && (
            <>
              {result.error} {result.conflict && <a href={reloadHref}>Reload preview</a>}
            </>
          )}
        </p>
      </form>
    </section>
  );
}
