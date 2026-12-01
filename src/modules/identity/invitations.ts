import 'server-only';
import type { database } from '@/lib/supabase/server';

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
