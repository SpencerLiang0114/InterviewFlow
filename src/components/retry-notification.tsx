'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { retryNotification } from '@/modules/notifications/actions';

export function RetryNotification({
  orgId,
  cycleId,
  eventId,
  labelId,
}: {
  orgId: string;
  cycleId?: string;
  eventId: string;
  labelId: string;
}) {
  const [error, action, pending] = useActionState(
    retryNotification.bind(null, orgId, cycleId, eventId),
    null,
  );
  return (
    <form action={action} aria-labelledby={labelId} className="mt-2">
      <Button type="submit" variant="outline" disabled={pending} className="min-h-12">
        {pending ? 'Queuing…' : 'Retry email'}
      </Button>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
    </form>
  );
}
