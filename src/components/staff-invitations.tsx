'use client';

import { useCallback, useEffect, useId, useRef, useState, useTransition } from 'react';
import { createStaffInvitation, revokeStaffInvitation } from '@/app/actions';
import { Button } from '@/components/ui/button';
import type { listStaffInvitations } from '@/modules/identity/invitations';

function CopyInvitationLink({ url }: { url: string }) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Invitation link copied.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setStatus('Copy the selected link to share it.');
    }
  }, [url]);

  useEffect(() => {
    const input = field.current;
    input?.addEventListener('command', copy);
    return () => input?.removeEventListener('command', copy);
  }, [copy]);

  return (
    <div className="auth-form">
      <p className="small muted">Copy this link now and share it with the invited person.</p>
      <label htmlFor={id}>Invitation link</label>
      <input id={id} ref={field} value={url} readOnly />
      <Button
        type="button"
        variant="outline"
        {...{ command: '--copy', commandFor: id }}
        onClick={() => {
          if (!('CommandEvent' in window)) void copy();
        }}
      >
        Copy invitation link
      </Button>
      <p role="status" className="small">
        {status}
      </p>
    </div>
  );
}

export function StaffInvitations({
  orgId,
  owner,
  invitations,
}: {
  orgId: string;
  owner: boolean;
  invitations: Awaited<ReturnType<typeof listStaffInvitations>>;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('reviewer');
  const [created, setCreated] = useState<{ id: string; url: string }>();
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();

  function revoke(id: string) {
    startTransition(async () => {
      setError('');
      try {
        const result = await revokeStaffInvitation(orgId, id);
        if (!result.ok) setError(result.error);
        else if (created?.id === id) setCreated(undefined);
      } catch {
        setError('Reload the staff page to check whether the invitation was revoked.');
      }
    });
  }

  return (
    <section aria-labelledby="staff-invitations-heading">
      <h2 id="staff-invitations-heading">Staff invitations</h2>
      <div className="staff-member">
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              setError('');
              try {
                const result = await createStaffInvitation(orgId, email, role);
                if (!result.ok) setError(result.error);
                else {
                  setCreated({
                    id: result.id,
                    url: new URL(result.path, window.location.origin).href,
                  });
                  setEmail('');
                }
              } catch {
                setError('Reload the staff page to check whether the invitation was created.');
              }
            });
          }}
        >
          <label htmlFor="staff-invitation-email">Invitee email</label>
          <input
            id="staff-invitation-email"
            type="email"
            autoComplete="off"
            required
            maxLength={254}
            value={email}
            disabled={pending}
            onChange={(event) => setEmail(event.target.value)}
          />
          <label htmlFor="staff-invitation-role">Invitation role</label>
          <select
            id="staff-invitation-role"
            value={role}
            disabled={pending}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="reviewer">Reviewer</option>
            {owner && <option value="lead">Lead</option>}
            {owner && <option value="owner">Owner</option>}
          </select>
          <Button type="submit" disabled={pending}>
            Create invitation
          </Button>
        </form>
        {created && <CopyInvitationLink key={created.id} url={created.url} />}
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
      </div>
      {invitations.length > 0 && (
        <ul className="staff-list">
          {invitations.map((invitation) => (
            <li className="staff-member" key={invitation.id}>
              <strong>{invitation.email}</strong>
              <p className="staff-member-status" aria-live="polite">
                {invitation.role} · {invitation.status}
              </p>
              {invitation.status === 'Pending' && (owner || invitation.role === 'reviewer') && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  aria-label={`Revoke invitation for ${invitation.email}`}
                  onClick={() => revoke(invitation.id)}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
