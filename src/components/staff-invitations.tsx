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
  const [status, setStatus] = useState('');
  const [revoking, setRevoking] = useState<{ id: string; email: string }>();
  const confirmation = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (revoking) confirmation.current?.showModal();
  }, [revoking]);

  function revoke(id: string) {
    startTransition(async () => {
      setError('');
      setStatus('');
      try {
        const result = await revokeStaffInvitation(orgId, id);
        if (!result.ok) setError(result.error);
        else {
          if (created?.id === id) setCreated(undefined);
          setStatus('Invitation revoked. The link can no longer be accepted.');
        }
      } catch {
        setError('Reload the staff page to check whether the invitation was revoked.');
      }
    });
  }

  return (
    <section className="staff-invitations" aria-labelledby="staff-invitations-heading">
      <h2 id="staff-invitations-heading">Staff invitations</h2>
      <p className="section-description">
        Create a link and share it with your invitee. They must verify that email to join. Links
        expire after seven days.
      </p>
      <div className="staff-member">
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(async () => {
              setError('');
              setStatus('');
              try {
                const result = await createStaffInvitation(orgId, email, role);
                if (!result.ok) setError(result.error);
                else {
                  setCreated({
                    id: result.id,
                    url: new URL(result.path, window.location.origin).href,
                  });
                  setEmail('');
                  setStatus('Invitation created. Copy and share the link below.');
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
          <p className="small muted">
            {role === 'owner'
              ? 'Owners manage all staff access and recruitment settings.'
              : role === 'lead'
                ? 'Leads configure cycles, invite reviewers, and assign screening.'
                : 'Reviewers complete their assigned reviews and join discussion after screening.'}
          </p>
          <Button type="submit" disabled={pending}>
            Create invitation
          </Button>
        </form>
        <p role="status" className="management-status">
          {pending ? 'Updating invitations…' : status}
        </p>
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
                  onClick={() => setRevoking({ id: invitation.id, email: invitation.email })}
                >
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {invitations.length === 0 && (
        <p className="small muted">
          No invitations yet. Create one to bring a reviewer onto the team.
        </p>
      )}
      <dialog
        ref={confirmation}
        aria-labelledby="revoke-invitation-heading"
        aria-describedby="revoke-invitation-description"
        className="assignment-confirmation"
        onClose={(event) => {
          const confirmed = event.currentTarget.returnValue === 'confirm';
          event.currentTarget.returnValue = '';
          if (confirmed && revoking) revoke(revoking.id);
          setRevoking(undefined);
        }}
      >
        <h3 id="revoke-invitation-heading">Revoke this invitation?</h3>
        <p id="revoke-invitation-description">
          {revoking?.email} will no longer be able to use this link. You can create a new invitation
          later.
        </p>
        <form method="dialog" className="cycle-actions">
          <Button type="submit" value="cancel" variant="outline" autoFocus>
            Cancel
          </Button>
          <Button type="submit" value="confirm" variant="destructive">
            Confirm invitation revocation
          </Button>
        </form>
      </dialog>
    </section>
  );
}
