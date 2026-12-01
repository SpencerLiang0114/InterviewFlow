import 'server-only';
import { z } from 'zod';
import { activeMemberships, requireIdentity } from '@/modules/identity/service';

export async function staffContext(orgId?: string | string[], returnTo = '/workspace') {
  const { db, user } = await requireIdentity(returnTo);
  if (orgId !== undefined && !z.uuid().safeParse(orgId).success) return null;
  const memberships = await activeMemberships();
  const membership = orgId
    ? memberships.find((m) => m.organization_id === orgId)
    : memberships[0];
  if (!membership) return null;
  return {
    db,
    user,
    membership,
    org: membership.organizations,
    organizations: memberships.map((m) => ({
      ...m.organizations,
      role: m.role,
      exportCycles: m.decision_email_exporters.map((grant) => grant.cycle_id),
    })),
  };
}

export async function staffCycleContext(
  orgId?: string | string[],
  cycleId?: string | string[],
  returnTo = '/workspace',
  personalQueue = false,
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
  const [{ data: cycles, error }, assigned] = await Promise.all([
    query,
    !cycleId && (ctx.membership.role === 'reviewer' || personalQueue)
      ? ctx.db.rpc('next_review_cycle', { p_org_id: ctx.org.id })
      : { data: null, error: null },
  ]);
  if (error || assigned.error) throw new Error('Unable to load recruitment cycles.');
  const cycle = cycleId
    ? cycles.find((c) => c.id === cycleId)
    : (cycles.find((c) => c.id === assigned.data) ??
      cycles.find((c) => c.state === 'open') ??
      cycles.find((c) => c.state !== 'draft') ??
      cycles[0]);
  if (cycleId && !cycle) return null;
  return { ctx, cycles, cycle };
}

export type StaffContext = NonNullable<Awaited<ReturnType<typeof staffContext>>>;
