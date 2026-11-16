import 'server-only';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { database } from '@/lib/supabase/server';
import { safeReturnPath } from '@/lib/domain';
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
