import 'server-only';
import { z } from 'zod';
import { requireIdentity } from '@/modules/identity/service';

export async function staffContext(orgId?: string | string[], returnTo = '/workspace') {
  const { db, user } = await requireIdentity(returnTo);
  if (orgId !== undefined && !z.uuid().safeParse(orgId).success) return null;
  const { data: memberships, error } = await db
    .from('memberships')
    .select('organization_id,role,display_name,organizations!inner(id,name,slug)')
    .eq('user_id', user.id)
    .eq('active', true)
    .order('organization_id');
  if (error) throw new Error('Unable to check your membership.');
  const membership = orgId
    ? memberships.find((m) => m.organization_id === orgId)
    : memberships[0];
  if (!membership) return null;
  return {
    db,
    user,
    membership,
    org: membership.organizations,
    organizations: memberships.map((m) => ({ ...m.organizations, role: m.role })),
  };
}

export async function staffCycleContext(
  orgId?: string | string[],
  cycleId?: string | string[],
  returnTo = '/workspace',
) {
  const ctx = await staffContext(orgId, returnTo);
  if (!ctx) return null;
  if (cycleId !== undefined && (!orgId || !z.uuid().safeParse(cycleId).success)) return null;

  let query = ctx.db
    .from('cycles')
    .select('id,title,slug,state,deadline,timezone,required_review_count,subteams')
    .eq('organization_id', ctx.org.id)
    .order('deadline', { ascending: false })
    .order('id');
  if (ctx.membership.role === 'reviewer') query = query.neq('state', 'draft');
  const { data: cycles, error } = await query;
  if (error) throw new Error('Unable to load recruitment cycles.');
  const cycle = cycleId
    ? cycles.find((c) => c.id === cycleId)
    : (cycles.find((c) => c.state === 'open') ??
      cycles.find((c) => c.state !== 'draft') ??
      cycles[0]);
  if (cycleId && !cycle) return null;
  return { ctx, cycles, cycle };
}

export type StaffContext = NonNullable<Awaited<ReturnType<typeof staffContext>>>;
