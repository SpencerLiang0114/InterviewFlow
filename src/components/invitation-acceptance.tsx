'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { acceptStaffInvitation } from '@/modules/identity/invitation-actions';
import { Button } from '@/components/ui/button';

const tokenPattern = /^[a-f0-9]{64}$/;

function storeInvitationFragment(path: string) {
  const token = window.location.hash.slice(1);
  if (!tokenPattern.test(token)) return;
  sessionStorage.setItem(path, token);
  window.history.replaceState(null, '', path);
}

export function InvitationAcceptance({ id, email }: { id: string; email: string | null }) {
  const path = `/invitations/${id}`;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');

  useEffect(() => {
    try {
      storeInvitationFragment(path);
    } catch {
      // A signed-in invitee can still accept from the original link.
    }
  }, [path]);

  function signIn() {
    try {
      storeInvitationFragment(path);
      if (tokenPattern.test(sessionStorage.getItem(path) ?? '')) {
        router.push(`/sign-in?next=${encodeURIComponent(path)}`);
        return;
      }
    } catch {
      setError('Open the invitation in a browser that allows session storage to continue.');
      return;
    }
    setError('Open the original invitation link to continue.');
  }

  function accept() {
    startTransition(async () => {
      setError('');
      try {
        const token = window.location.hash.slice(1) || sessionStorage.getItem(path) || '';
        const result = await acceptStaffInvitation(id, token);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (!window.location.hash) sessionStorage.removeItem(path);
        router.replace(result.path);
      } catch {
        setError('Could not confirm acceptance. Reload the page or open your dashboard.');
      }
    });
  }

  return (
    <div className="auth-form">
      <p className="muted">
        {email ? (
          <>
            You’re signed in as <strong>{email}</strong>.
          </>
        ) : (
          'Sign in with the email address this invitation was sent to.'
        )}
      </p>
      {email && (
        <Button type="button" disabled={pending} onClick={accept}>
          {pending ? 'Accepting…' : 'Accept invitation'}
        </Button>
      )}
      <Button
        type="button"
        disabled={pending}
        variant={email ? 'outline' : 'default'}
        onClick={signIn}
      >
        {email ? 'Use a different email' : 'Sign in to continue'}
      </Button>
      {error && (
        <div role="alert">
          <p className="error-text">{error}</p>
          <p className="small muted">
            {error.includes('different email')
              ? 'Choose “Use a different email” and verify the address your team invited.'
              : error.includes('invalid')
                ? 'Reopen the complete link shared by your team, or ask them for a new invitation.'
                : ''}
          </p>
        </div>
      )}
    </div>
  );
}
