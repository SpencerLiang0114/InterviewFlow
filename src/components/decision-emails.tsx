'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { decisionOutcomes } from '@/modules/decisions/model';
import { exportDecisionEmails, setDecisionEmailExporter } from '@/modules/decisions/email-actions';

export function DecisionEmails({
  orgId,
  cycleId,
  initialCount,
}: {
  orgId: string;
  cycleId: string;
  initialCount: number;
}) {
  const [outcome, setOutcome] = useState('accepted');
  const [count, setCount] = useState<number | null>(initialCount);
  const [emails, setEmails] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const list = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (emails !== null) {
      list.current?.focus();
      list.current?.select();
    }
  }, [emails]);

  function run(selected: string, copy: boolean) {
    setEmails(null);
    setMessage('');
    setFailed(false);
    startTransition(async () => {
      try {
        const result = await exportDecisionEmails(orgId, cycleId, selected);
        if (!result.ok) throw new Error(result.error);
        setCount(result.group.count);
        if (!copy || result.group.count === 0) return;
        try {
          await navigator.clipboard.writeText(result.group.emails.join(', '));
          setMessage('Emails copied.');
        } catch {
          // Clipboard permission may be decided after the initial read. Reauthorize the fallback.
          const fallback = await exportDecisionEmails(orgId, cycleId, selected);
          if (!fallback.ok) throw new Error(fallback.error);
          setCount(fallback.group.count);
          setEmails(fallback.group.emails.join(', '));
          setMessage('Clipboard unavailable. Select and copy the email addresses.');
        }
      } catch (error) {
        setCount(null);
        setEmails(null);
        setFailed(true);
        setMessage((error as Error).message || 'Unable to copy emails. Try again.');
      }
    });
  }
  return (
    <section className="cycle-section recipients" aria-label="Copy decision emails">
      <h2>Recipients</h2>
      <div className="field">
        <label htmlFor="email-outcome">Outcome</label>
        <select
          id="email-outcome"
          name="outcome"
          value={outcome}
          disabled={pending}
          onChange={(event) => {
            setOutcome(event.target.value);
            setCount(null);
            run(event.target.value, false);
          }}
        >
          {Object.entries(decisionOutcomes).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <p role="status">
        {count === null
          ? pending
            ? 'Loading recipients…'
            : ''
          : `${count} ${count === 1 ? 'recipient' : 'recipients'}`}
      </p>
      <Button type="button" disabled={pending || count === 0} onClick={() => run(outcome, true)}>
        Copy emails
      </Button>
      {emails !== null && (
        <div className="field">
          <label htmlFor="decision-email-list">Email addresses</label>
          <textarea
            id="decision-email-list"
            name="emails"
            ref={list}
            readOnly
            value={emails}
            rows={6}
          />
        </div>
      )}
      <p role={failed ? 'alert' : 'status'}>{message}</p>
    </section>
  );
}

export function DecisionEmailAccess({
  orgId,
  cycleId,
  reviewers,
}: {
  orgId: string;
  cycleId: string;
  reviewers: { id: string; name: string; enabled: boolean }[];
}) {
  const [enabled, setEnabled] = useState(
    Object.fromEntries(reviewers.map((reviewer) => [reviewer.id, reviewer.enabled])),
  );
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  return (
    <section className="cycle-section" aria-labelledby="email-reviewer-access">
      <h2 id="email-reviewer-access">Reviewer access</h2>
      {reviewers.length ? (
        <ul className="export-access">
          {reviewers.map((reviewer) => (
            <li key={reviewer.id}>
              <form
                aria-label={`Email export access for ${reviewer.name}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  setMessage('');
                  startTransition(async () => {
                    const result = await setDecisionEmailExporter(
                      orgId,
                      cycleId,
                      reviewer.id,
                      enabled[reviewer.id],
                    ).catch(() => null);
                    setFailed(!result?.ok);
                    setMessage(
                      result?.ok
                        ? 'Reviewer access saved.'
                        : (result?.error ?? 'Unable to save reviewer access. Try again.'),
                    );
                  });
                }}
              >
                <label>
                  <input
                    type="checkbox"
                    name="enabled"
                    checked={enabled[reviewer.id]}
                    onChange={(event) =>
                      setEnabled({ ...enabled, [reviewer.id]: event.target.checked })
                    }
                    disabled={pending}
                  />{' '}
                  Allow email export for {reviewer.name}
                </label>
                <Button type="submit" variant="outline" disabled={pending}>
                  Save reviewer access
                </Button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p>No active reviewers.</p>
      )}
      <p role={failed ? 'alert' : 'status'}>{message}</p>
    </section>
  );
}
