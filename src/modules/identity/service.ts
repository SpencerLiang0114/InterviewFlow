import 'server-only';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { database } from '@/lib/supabase/server';

export const identity = cache(async function identity() {
  const db = await database();
  const {
    data: { user },
  } = await db.auth.getUser();
  return { db, user: user?.email_confirmed_at ? user : null };
});

export async function requireIdentity(returnTo = '/dashboard') {
  const { db, user } = await identity();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  return { db, user };
}
