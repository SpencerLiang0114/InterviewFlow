'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';

const scope = z.object({ orgId: z.uuid(), cycleId: z.uuid() });
const outcome = z.enum(['accepted', 'waitlisted', 'rejected']);
export type EmailGroup = { count: number; emails: string[] };

export async function exportDecisionEmails(orgId: string, cycleId: string, selected: string) {
  if (!scope.safeParse({ orgId, cycleId }).success || !outcome.safeParse(selected).success)
    return failure({ message: 'Decision email export unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to copy emails.' });
  const { data, error } = await db.rpc('export_decision_emails', {
    p_org_id: orgId,
    p_cycle_id: cycleId,
    p_outcome: selected,
  });
  if (error) return failure(error);
  return { ok: true as const, group: data as EmailGroup };
}

export async function setDecisionEmailExporter(
  orgId: string,
  cycleId: string,
  userId: string,
  enabled: boolean,
) {
  if (
    !scope.safeParse({ orgId, cycleId }).success ||
    !z.uuid().safeParse(userId).success ||
    typeof enabled !== 'boolean'
  )
    return failure({ message: 'Email export access unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to change reviewer access.' });
  const { error } = await db.rpc('set_decision_email_exporter', {
    p_org_id: orgId,
    p_cycle_id: cycleId,
    p_user_id: userId,
    p_enabled: enabled,
  });
  if (error) return failure(error);
  revalidatePath('/workspace/decision-emails');
  return { ok: true as const };
}
