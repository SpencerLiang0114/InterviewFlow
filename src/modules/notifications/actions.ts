'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { retryDelay, retryMessage } from '@/lib/rate-limit';
import { identity } from '@/modules/identity/service';

const scope = z.object({
  orgId: z.uuid(),
  cycleId: z.uuid().optional(),
  eventId: z.uuid(),
});

export async function retryNotification(
  orgId: string,
  cycleId: string | undefined,
  eventId: string,
): Promise<string | null> {
  if (!scope.safeParse({ orgId, cycleId, eventId }).success)
    return 'This notification is unavailable for retry.';

  const { db, user } = await identity();
  if (!user) return 'Sign in again to retry the notification.';
  const { data, error } = await db.rpc('retry_cycle_notification', {
    p_org_id: orgId,
    p_cycle_id: cycleId,
    p_event_id: eventId,
  });
  const delay = retryDelay(error);
  if (delay) return retryMessage(delay);
  if (error) return 'Unable to queue the notification. Try again.';
  revalidatePath('/workspace/notifications');
  return data ? null : 'This notification is no longer eligible for retry.';
}
