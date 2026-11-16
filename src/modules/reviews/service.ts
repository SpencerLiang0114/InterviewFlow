import 'server-only';
import { z } from 'zod';
import { requireIdentity } from '@/modules/identity/service';
import type { Criterion, ReviewContent, Submission } from '@/lib/domain';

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
    organizations: memberships.map((m) => m.organizations),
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
export type StaffRow = {
  id: string;
  name: string;
  preferences: string[];
  submittedAt: string;
  stage: string;
  completed: number;
  required: number;
  assigned: number;
  reviewers: { id: string; name: string }[];
  unlocked: boolean;
  myAssignment: string | null;
  myCompleted: boolean;
};
type StaffCycleContext = NonNullable<Awaited<ReturnType<typeof staffCycleContext>>>;

export async function staffApplications(
  ctx: StaffCycleContext['ctx'],
  cycle: NonNullable<StaffCycleContext['cycle']>,
) {
  const [apps, workflows, assignments, members] = await Promise.all([
    ctx.db
      .from('applications')
      .select('id,snapshot,submitted_at')
      .eq('cycle_id', cycle.id)
      .eq('lifecycle', 'submitted')
      .order('submitted_at', { ascending: false })
      .order('id'),
    ctx.db
      .from('application_workflow')
      .select('application_id,stage,discussion_unlocked_at,applications!inner(cycle_id)')
      .eq('organization_id', ctx.org.id)
      .eq('applications.cycle_id', cycle.id),
    ctx.db
      .from('review_assignments')
      .select('id,application_id,reviewer_id,state,completed_at,applications!inner(cycle_id)')
      .eq('organization_id', ctx.org.id)
      .eq('applications.cycle_id', cycle.id),
    ctx.db
      .from('memberships')
      .select('user_id,display_name,active')
      .eq('organization_id', ctx.org.id),
  ]);
  if ([apps, workflows, assignments, members].some((r) => r.error))
    throw new Error('Unable to load the review queue. Please try again.');
  const rows: StaffRow[] = (apps.data ?? []).map((a) => {
    const snapshot = a.snapshot as unknown as Submission;
    const w = workflows.data?.find((w) => w.application_id === a.id);
    const all = assignments.data?.filter((s) => s.application_id === a.id) ?? [];
    const active = all.filter((s) => s.state === 'active');
    const mine = active.find((s) => s.reviewer_id === ctx.user.id);
    return {
      id: a.id,
      name: snapshot.preferred_name,
      preferences: snapshot.preferences,
      submittedAt: a.submitted_at!,
      stage: w?.stage ?? 'screening',
      completed: all.filter((s) => s.completed_at).length,
      required: cycle.required_review_count,
      assigned: all.filter((s) => s.state === 'active' || s.completed_at).length,
      reviewers: active.map((s) => ({
        id: s.reviewer_id,
        name: members.data?.find((m) => m.user_id === s.reviewer_id)?.display_name ?? 'Reviewer',
      })),
      unlocked: !!w?.discussion_unlocked_at,
      myAssignment: mine?.id ?? null,
      myCompleted: !!mine?.completed_at,
    };
  });
  return { rows, staff: members.data ?? [] };
}
export async function reviewWorkspace(id: string, returnTo: string, org?: string, cycleId?: string) {
  const { db, user } = await requireIdentity(returnTo);
  // RLS excludes unassigned reviewers and applies ownership precedence even for leads.
  const { data: app, error } = await db
    .from('applications')
    .select('id,organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at')
    .eq('id', id)
    .eq('lifecycle', 'submitted')
    .maybeSingle();
  if (error) throw new Error('Unable to load this application.');
  if (!app || app.applicant_id === user.id) return null;
  if (org !== undefined && (app.organization_id !== org || app.cycle_id !== cycleId)) return null;
  const context = await staffCycleContext(app.organization_id, app.cycle_id);
  if (!context?.cycle || context.cycle.state === 'draft') return null;
  const { ctx, cycle } = context;
  const list = await staffApplications(ctx, cycle);
  const row = list.rows.find((r) => r.id === id);
  if (!row) return null;
  const [workflow, assignment, rubric] = await Promise.all([
    db
      .from('application_workflow')
      .select('discussion_unlocked_at,contributing_review_ids')
      .eq('application_id', id)
      .single(),
    db
      .from('review_assignments')
      .select('id,completed_at')
      .eq('application_id', id)
      .eq('reviewer_id', user.id)
      .eq('state', 'active')
      .maybeSingle(),
    db.from('cycle_rubrics').select('definition').eq('cycle_id', app.cycle_id).single(),
  ]);
  if (workflow.error || rubric.error || assignment.error)
    throw new Error('Unable to load the review workspace.');
  const own = assignment.data
    ? await db
        .from('reviews')
        .select('id,revision,status,content,submitted_at,author_name,updated_at')
        .eq('assignment_id', assignment.data.id)
        .maybeSingle()
    : { data: null, error: null };
  if (own.error) throw new Error('Unable to load your saved review.');
  // Deliberately never request peers until the persisted gate opens. RLS also enforces this.
  const peers = workflow.data.discussion_unlocked_at
    ? await db
        .from('reviews')
        .select('id,content,author_name,submitted_at')
        .in('id', workflow.data.contributing_review_ids)
        .eq('status', 'submitted')
    : { data: [], error: null };
  if (peers.error) throw new Error('Unable to load submitted evidence.');
  return {
    application: {
      id: app.id,
      snapshot: app.snapshot as unknown as Submission,
      submittedAt: app.submitted_at!,
    },
    org: ctx.org,
    cycle,
    isReviewer: ctx.membership.role === 'reviewer',
    row,
    rows: list.rows,
    assignmentId: assignment.data?.id ?? null,
    own: own.data ? { ...own.data, content: own.data.content as unknown as ReviewContent } : null,
    rubric: rubric.data.definition as unknown as Criterion[],
    unlockedAt: workflow.data.discussion_unlocked_at,
    peers: (peers.data ?? []).map((r) => ({
      ...r,
      content: r.content as unknown as ReviewContent,
    })),
  };
}
