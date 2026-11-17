import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { database } from '@/lib/supabase/server';
import { retryDelay, retryMessage } from '@/lib/rate-limit';
import { identity } from '@/modules/identity/service';

export async function listStaffInvitations(
  db: Awaited<ReturnType<typeof database>>,
  orgId: string,
) {
  const { data, error } = await db
    .from('staff_invitations')
    .select('id,email,role,expires_at,accepted_at,revoked_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false });
  if (error) throw new Error('Unable to load staff invitations.');
  const now = Date.now();
  return data.map(({ id, email, role, expires_at, accepted_at, revoked_at }) => ({
    id,
    email,
    role,
    status: accepted_at
      ? 'Accepted'
      : revoked_at
        ? 'Revoked'
        : Date.parse(expires_at) <= now
          ? 'Expired'
          : 'Pending',
  }));
}

function invitationFailure(error: { code: string; message: string; details: string }) {
  const delay = retryDelay(error);
  if (delay) return { ok: false as const, error: retryMessage(delay) };
  return {
    ok: false as const,
    error:
      error.code === 'P0001'
        ? error.message
        : 'The invitation request could not be completed. Please try again.',
  };
}

export async function createStaffInvitation(orgId: string, email: string, role: string) {
  const parsed = z.string().trim().pipe(z.email().max(254)).safeParse(email);
  if (!parsed.success) return { ok: false as const, error: 'Enter a valid email address.' };
  if (
    !z.uuid().safeParse(orgId).success ||
    !z.enum(['owner', 'lead', 'reviewer']).safeParse(role).success
  )
    return { ok: false as const, error: 'Choose a valid organization and role.' };
  const { db, user } = await identity();
  if (!user) return { ok: false as const, error: 'Sign in again to create an invitation.' };
  const { data, error } = await db
    .rpc('create_staff_invitation', {
      p_organization_id: orgId,
      p_email: parsed.data,
      p_role: role,
    })
    .single();
  if (error) return invitationFailure(error);
  revalidatePath('/workspace/staff');
  return {
    ok: true as const,
    id: data.invitation_id,
    path: `/invitations/${data.invitation_id}#${data.token}`,
  };
}

export async function revokeStaffInvitation(orgId: string, invitationId: string) {
  if (!z.uuid().safeParse(orgId).success || !z.uuid().safeParse(invitationId).success)
    return { ok: false as const, error: 'This invitation is invalid.' };
  const { db, user } = await identity();
  if (!user) return { ok: false as const, error: 'Sign in again to revoke an invitation.' };
  const { error } = await db.rpc('revoke_staff_invitation', {
    p_organization_id: orgId,
    p_invitation_id: invitationId,
  });
  if (error) return invitationFailure(error);
  revalidatePath('/workspace/staff');
  return { ok: true as const };
}

export async function acceptStaffInvitation(invitationId: string, token: string) {
  if (
    !z.uuid().safeParse(invitationId).success ||
    !z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .safeParse(token).success
  )
    return { ok: false as const, error: 'This invitation link is invalid.' };
  const { db, user } = await identity();
  if (!user)
    return {
      ok: false as const,
      error: 'Sign in with a verified email to accept this invitation.',
    };
  const { data: org, error } = await db.rpc('accept_staff_invitation', {
    p_invitation_id: invitationId,
    p_token: token,
  });
  if (error) return invitationFailure(error);
  revalidatePath('/workspace', 'layout');
  return { ok: true as const, path: `/workspace?org=${org}` };
}
