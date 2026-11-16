'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { closeScreeningAssignment } from '@/app/actions';
import { Button } from '@/components/ui/button';

export function CloseScreeningAssignment({
  assignmentId,
  action,
  reviewerName,
  returnTo,
  disabled,
}: {
  assignmentId: string;
  action: 'recuse' | 'revoke';
  reviewerName?: string;
  returnTo?: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState('');
  const recusing = action === 'recuse';

  return (
    <div>
      <Button
        type="button"
        variant="outline"
        aria-label={recusing ? undefined : `Revoke assignment for ${reviewerName}`}
        disabled={pending || disabled}
        onClick={() => dialog.current?.showModal()}
      >
        {recusing ? 'Recuse from review' : 'Revoke assignment'}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={heading}
        aria-describedby={`${heading}-description`}
        className="assignment-confirmation"
        onClose={(event) => {
          const confirmed = event.currentTarget.returnValue === 'confirm';
          event.currentTarget.returnValue = '';
          if (!confirmed) return;
          setFailure('');
          startTransition(async () => {
            const result = await closeScreeningAssignment(
              assignmentId,
              recusing ? 'recused' : 'revoked',
            ).catch(() => null);
            if (!result?.ok) {
              setFailure(result?.error ?? 'The change could not be confirmed. Reload to check.');
            } else if (returnTo) {
              router.replace(returnTo);
            }
          });
        }}
      >
        <h3 id={heading}>
          {recusing ? 'Recuse from this review?' : `Revoke ${reviewerName}’s assignment?`}
        </h3>
        <p id={`${heading}-description`}>
          {recusing
            ? 'You will lose access to this review task and the lead can assign a replacement.'
            : 'This will close the review task and open a screening slot for a replacement.'}
        </p>
        <form method="dialog" className="staff-actions">
          <Button type="submit" value="cancel" variant="outline" autoFocus>
            Cancel
          </Button>
          <Button type="submit" value="confirm" variant="destructive">
            {recusing ? 'Confirm recusal' : 'Confirm revocation'}
          </Button>
        </form>
      </dialog>
      {failure && (
        <div role="alert">
          <p className="error-text">{failure}</p>
          <Button type="button" variant="outline" onClick={() => router.refresh()}>
            Reload application
          </Button>
        </div>
      )}
    </div>
  );
}
