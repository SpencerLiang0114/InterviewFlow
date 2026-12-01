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

export const activeMemberships = cache(async function activeMemberships() {
  const { db, user } = await identity();
  if (!user) return [];
  const { data, error } = await db
    .from('memberships')
    .select(
      'organization_id,role,display_name,organizations!inner(id,name,slug),decision_email_exporters(cycle_id)',
    )
    .eq('user_id', user.id)
    .eq('active', true)
    .order('organization_id');
  if (error) throw new Error('Unable to check your team memberships.');
  return data;
});

export async function requireIdentity(returnTo = '/dashboard') {
  const { db, user } = await identity();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  return { db, user };
}
