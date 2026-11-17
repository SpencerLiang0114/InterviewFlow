import 'server-only';
import { z } from 'zod';
import { requireIdentity } from '@/modules/identity/service';
import { readInterview } from '@/modules/interviews/service';
import type { Criterion, ReviewContent, Submission } from '@/lib/domain';
import type { Tables } from '@/lib/database.types';
import { readFilters, type views } from '@/lib/queue';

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
export type StaffRow = {
  id: string;
  name: string;
  preferences: string[];
  submittedAt: string;
  stage: string;
  completed: number;
  required: number;
  reviewers: { id: string; name: string }[];
  unlocked: boolean;
  myCompleted: boolean;
  myOpenInterview: boolean;
};
export type StaffQueue = {
  rows: StaffRow[];
  staff: StaffRow['reviewers'];
  total: number;
  myCompleted: number;
  views: Record<(typeof views)[number]['id'], number>;
  filtered: number;
  page: number;
  pages: number;
  pageSize: number;
  continueId: string | null;
};
type ReviewQueue = {
  row: Pick<StaffRow, 'stage' | 'completed' | 'required'>;
  rows: (Pick<StaffRow, 'id' | 'name' | 'myCompleted'> & {
    preference: string | null;
    myAssignment: boolean;
  })[];
  page: number;
  position: number;
  total: number;
  myAssigned: number;
  myCompleted: number;
  previousId: string | null;
  nextId: string | null;
  nextReviewId: string | null;
};
type StaffContext = NonNullable<Awaited<ReturnType<typeof staffContext>>>;
export type DiscussionPost = Pick<
  Tables<'discussion_posts'>,
  'id' | 'author_name' | 'created_at' | 'body'
>;

async function readDiscussion(db: StaffContext['db'], applicationId: string) {
  const posts: DiscussionPost[] = [];
  const pageSize = 1000; // PostgREST's row limit.
  for (let after = 0; ; after = posts[posts.length - 1].id) {
    const { data, error } = await db
      .from('discussion_posts')
      .select('id,author_name,created_at,body')
      .eq('application_id', applicationId)
      .gt('id', after)
      .order('id')
      .limit(pageSize);
    if (error) return null;
    posts.push(...data);
    if (data.length < pageSize) return posts;
  }
}

async function queryQueue(
  ctx: StaffContext,
  cycleId: string,
  params: URLSearchParams,
  myReviews: boolean,
  applicationId?: string,
) {
  const { page, ...filters } = readFilters(params);
  const { data, error } = await ctx.db.rpc('staff_queue', {
    p_org_id: ctx.org.id,
    p_cycle_id: cycleId,
    p_filters: filters,
    p_my_reviews: myReviews,
    p_page: page,
    p_application_id: applicationId,
  });
  if (error) throw new Error('Unable to load the review queue. Please try again.');
  return data;
}

export async function staffApplications(
  ctx: StaffContext,
  cycleId: string,
  params: URLSearchParams,
  myReviews: boolean,
) {
  return (await queryQueue(ctx, cycleId, params, myReviews)) as StaffQueue | null;
}

export async function reviewWorkspace(
  id: string,
  returnTo: string,
  queueParams: URLSearchParams,
  org?: string,
  cycleId?: string,
) {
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
  const myReviews = ctx.membership.role === 'reviewer' || queueParams.get('tab') === 'reviews';
  const canManage = ctx.membership.role === 'owner' || ctx.membership.role === 'lead';
  const [queueData, workflow, assignment, rubric, occupied, decision] = await Promise.all([
    queryQueue(ctx, cycle.id, queueParams, myReviews, id),
    db
      .from('application_workflow')
      .select('discussion_unlocked_at')
      .eq('application_id', id)
      .maybeSingle(),
    db
      .from('review_assignments')
      .select('id,completed_at')
      .eq('application_id', id)
      .eq('reviewer_id', user.id)
      .eq('state', 'active')
      .maybeSingle(),
    db.from('cycle_rubrics').select('definition').eq('cycle_id', app.cycle_id).maybeSingle(),
    canManage
      ? db
          .from('review_assignments')
          .select('id,completed_at,memberships!inner(display_name)')
          .eq('application_id', id)
          .or('state.eq.active,completed_at.not.is.null')
          .order('created_at')
      : { data: null, error: null },
    canManage
      ? db.from('draft_decisions').select('*').eq('application_id', id).maybeSingle()
      : { data: null, error: null },
  ]);
  const queue = queueData as ReviewQueue | null;
  if (!queue) return null;
  if (workflow.error || rubric.error || assignment.error || occupied.error || decision.error)
    throw new Error('Unable to load the review workspace.');
  if (!workflow.data || !rubric.data) return null;
  const interview = await readInterview(db, app, user.id, canManage, queue.row.stage);
  if (!canManage && !assignment.data && !interview?.own) return null;
  const own = assignment.data
    ? await db
        .from('reviews')
        .select('id,revision,status,content,submitted_at,author_name,updated_at')
        .eq('assignment_id', assignment.data.id)
        .maybeSingle()
    : { data: null, error: null };
  if (own.error) throw new Error('Unable to load your saved review.');
  const [peers, discussionPosts] = await Promise.all([
    db
      .from('reviews')
      .select('id,content,author_name,submitted_at')
      .eq('application_id', id)
      .eq('status', 'submitted')
      .order('submitted_at')
      .order('id'),
    readDiscussion(db, id),
  ]);
  if (peers.error) throw new Error('Unable to load submitted evidence.');
  return {
    application: {
      id: app.id,
      snapshot: app.snapshot as unknown as Submission,
      submittedAt: app.submitted_at!,
    },
    org: ctx.org,
    cycle,
    myReviews,
    queue,
    assignmentId: assignment.data?.id ?? null,
    screening: occupied.data?.map(({ id, completed_at, memberships }) => ({
      id,
      completed: !!completed_at,
      name: memberships.display_name,
    })),
    own: own.data ? { ...own.data, content: own.data.content as unknown as ReviewContent } : null,
    rubric: rubric.data.definition as unknown as Criterion[],
    unlockedAt: workflow.data.discussion_unlocked_at,
    interview,
    decision: canManage ? decision.data : undefined,
    discussionPosts,
    peers: (peers.data ?? []).map((r) => ({
      ...r,
      content: r.content as unknown as ReviewContent,
    })),
  };
}
