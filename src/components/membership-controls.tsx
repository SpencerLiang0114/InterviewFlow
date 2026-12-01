'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { manageMembership } from '@/modules/identity/actions';
import { Button } from '@/components/ui/button';
import type { Database } from '@/lib/database.types';

export function MembershipControls({
  member,
  canChangeRole,
  ownMembership,
}: {
  member: Database['public']['Tables']['memberships']['Row'];
  canChangeRole: boolean;
  ownMembership: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [role, setRole] = useState(member.role);
  const [failure, setFailure] = useState<{ error: string; conflict: boolean }>();
  const deactivate = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  function save(nextRole: string, active: boolean) {
    startTransition(async () => {
      setFailure(undefined);
      try {
        const result = await manageMembership(
          member.organization_id,
          member.user_id,
          member.revision,
          nextRole,
          active,
        );
        if (!result.ok) setFailure(result);
        else document.getElementById(`staff-${member.user_id}`)?.focus();
      } catch {
        setFailure({
          error: 'Unable to confirm the change. Reload the directory to check its status.',
          conflict: true,
        });
      }
    });
  }

  return (
    <div className="staff-controls">
      {ownMembership && (
        <p className="small muted">
          If you step down or deactivate your membership, another owner can restore your owner
          access.
        </p>
      )}
      <div className="staff-actions">
        {canChangeRole && (
          <form className="staff-actions" action={() => save(role, member.active)}>
            <select
              aria-label={`Role for ${member.display_name}`}
              value={role}
              disabled={pending}
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="owner">Owner</option>
              <option value="lead">Lead</option>
              <option value="reviewer">Reviewer</option>
            </select>
            <Button type="submit" variant="outline" disabled={pending || role === member.role}>
              Save role
            </Button>
          </form>
        )}
        {member.active ? (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            aria-expanded={confirming}
            ref={deactivate}
            onClick={() => setConfirming(!confirming)}
          >
            Deactivate
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => save(member.role, true)}
          >
            Reactivate
          </Button>
        )}
      </div>
      <p role="status" className="small muted">
        {pending ? 'Saving access changes…' : ''}
      </p>
      {confirming && (
        <div className="staff-confirmation">
          <p>
            Deactivation immediately removes workspace access and revokes review assignments.
            Completed reviews and frozen discussion contributions are preserved.
          </p>
          <div className="staff-actions">
            <Button
              ref={cancel}
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setConfirming(false);
                deactivate.current?.focus();
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() => save(member.role, false)}
            >
              Confirm deactivation
            </Button>
          </div>
        </div>
      )}
      {failure && (
        <div role="alert">
          <p>{failure.error}</p>
          {failure.conflict && (
            <Button type="button" variant="outline" onClick={() => router.refresh()}>
              Reload directory
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
