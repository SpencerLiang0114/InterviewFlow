import 'server-only';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { database } from '@/lib/supabase/server';
import { safeReturnPath } from '@/lib/domain';
import { failure } from '@/lib/action-error';
import { retryMessage } from '@/lib/rate-limit';
import { serverAdmin } from '@/lib/supabase/admin';
import { identity } from '@/modules/identity/service';

const otpEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));

async function checkOtpBudget(operation: 'otp_send' | 'otp_verify', email: string) {
  const result = await serverAdmin()?.rpc('take_otp_rate_limit', {
    p_operation: operation,
    p_email: email,
  });
  if (!result || result.error) return 'Sign-in is temporarily unavailable. Try again shortly.';
  if (result.data > 0) return retryMessage(result.data);
}

export async function sendCode(email: string) {
  const parsed = otpEmail.safeParse(email);
  if (!parsed.success) return { ok: false as const, error: 'Enter a valid email address.' };
  const limited = await checkOtpBudget('otp_send', parsed.data);
  if (limited) return { ok: false as const, error: limited };
  const db = await database();
  const { error } = await db.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: true },
  });
  if (error?.status === 429) return { ok: false as const, error: retryMessage(60) };
  if (error && (!error.status || error.status >= 500)) {
    return { ok: false as const, error: 'The code could not be sent. Try again shortly.' };
  }
  // Account-specific Auth rejections get the same response as a send.
  return { ok: true as const };
}

export async function verifyCode(email: string, token: string, next: string) {
  const parsed = otpEmail.safeParse(email);
  if (
    !parsed.success ||
    !z
      .string()
      .regex(/^\d{6}$/)
      .safeParse(token).success
  )
    return { ok: false as const, error: 'Enter the six-digit code from your email.' };
  const limited = await checkOtpBudget('otp_verify', parsed.data);
  if (limited) return { ok: false as const, error: limited };
  const db = await database();
  const { error } = await db.auth.verifyOtp({ email: parsed.data, token, type: 'email' });
  if (error?.status === 429) return { ok: false as const, error: retryMessage(60) };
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
