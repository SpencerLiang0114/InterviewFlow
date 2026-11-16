import 'server-only';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { database } from '@/lib/supabase/server';
import { safeReturnPath } from '@/lib/domain';
import { failure } from '@/lib/action-error';
import { identity } from '@/modules/identity/service';
export async function sendCode(email: string) {
  const parsed = z.email().max(254).safeParse(email);
  if (!parsed.success) return { ok: false as const, error: 'Enter a valid email address.' };
  const db = await database();
  const { error } = await db.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: true },
  });
  return error
    ? { ok: false as const, error: 'The code could not be sent. Wait a moment and try again.' }
    : { ok: true as const };
}

export async function verifyCode(email: string, token: string, next: string) {
  if (!z.email().safeParse(email).success || !/^\d{6}$/.test(token))
    return { ok: false as const, error: 'Enter the six-digit code from your email.' };
  const db = await database();
  const { error } = await db.auth.verifyOtp({ email, token, type: 'email' });
  if (error)
    return {
      ok: false as const,
      error: 'This code is invalid or expired. Request a new code and try again.',
    };
  redirect(safeReturnPath(next));
}

export async function signOut() {
  const db = await database();
  await db.auth.signOut();
  redirect('/');
}

export async function manageMembership(
  orgId: string,
  userId: string,
  revision: number,
  role: string,
  active: boolean,
) {
  if (
    !z.uuid().safeParse(orgId).success ||
    !z.uuid().safeParse(userId).success ||
    !z.number().int().nonnegative().safeParse(revision).success ||
    !z.enum(['owner', 'lead', 'reviewer']).safeParse(role).success ||
    typeof active !== 'boolean'
  )
    return failure({ message: 'Invalid membership change' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to manage memberships.' });
  const { error } = await db.rpc('manage_membership', {
    p_organization_id: orgId,
    p_user_id: userId,
    p_revision: revision,
    p_role: role,
    p_active: active,
  });
  if (error) return failure(error);
  revalidatePath('/workspace', 'layout');
  revalidatePath('/review/[id]', 'page');
  if (!active && user.id === userId) redirect('/dashboard');
  return { ok: true as const };
}
