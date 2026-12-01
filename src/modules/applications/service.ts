import 'server-only';
import { activeMemberships, identity, requireIdentity } from '@/modules/identity/service';
import { acceptingApplications, type ApplicationDraft, type Submission } from '@/lib/domain';
import { staffHref } from '@/lib/queue';

export async function ownCycleApplication(cycleId: string, orgId: string) {
  const { db, user } = await identity();
  if (!user) return { signedIn: false, application: null, workspaceHref: null };
  const [{ data, error }, memberships] = await Promise.all([
    db
      .from('applications')
      .select('id,lifecycle')
      .eq('cycle_id', cycleId)
      .eq('applicant_id', user.id)
      .maybeSingle(),
    activeMemberships(),
  ]);
  if (error) throw new Error('Unable to check your application.');
  const member = memberships.find((m) => m.organization_id === orgId);
  const workspaceHref = member
    ? staffHref('/workspace', {
        org: orgId,
        cycle: cycleId,
        tab: member.role === 'reviewer' ? 'reviews' : undefined,
      })
    : null;
  return { signedIn: true, application: data, workspaceHref };
}
export async function ownDashboard() {
  const { db, user } = await requireIdentity();
  const [apps, decisions, rooms] = await Promise.all([
    db
      .from('applications')
      .select('id,lifecycle,cycles!inner(title,state,deadline,organizations!inner(name))')
      .eq('applicant_id', user.id)
      .order('created_at', { ascending: false }),
    db.rpc('own_published_decisions').select('application_id,outcome'),
    db.rpc('own_open_interviews'),
  ]);
  if (apps.error || decisions.error || rooms.error)
    throw new Error('Unable to load your dashboard.');
  const outcomes = new Map(
    decisions.data.map((decision) => [decision.application_id, decision.outcome]),
  );
  const interviews = new Set(rooms.data.map((room) => room.application_id));
  return {
    email: user.email,
    applications: apps.data.map((a) => ({
      id: a.id,
      lifecycle: a.lifecycle,
      outcome: outcomes.get(a.id),
      interviewOpen: a.lifecycle === 'submitted' && interviews.has(a.id),
      accepting: acceptingApplications(a.cycles),
      organization: a.cycles.organizations.name,
      title: a.cycles.title,
    })),
  };
}
export async function ownApplication(id: string) {
  const { db, user } = await requireIdentity(`/applications/${id}`);
  const { data, error } = await db
    .from('applications')
    .select('id,cycle_id,lifecycle,draft,revision,resume_id,snapshot,submitted_at,updated_at')
    .eq('id', id)
    .eq('applicant_id', user.id)
    .maybeSingle();
  if (error) throw new Error('Unable to load your application. Please try again.');
  if (!data) return null;
  const { data: cycle } = await db
    .from('cycles')
    .select('id,title,state,deadline,timezone,subteams,form_definition,organization_id,slug')
    .eq('id', data.cycle_id)
    .single();
  if (!cycle) return null;
  const [{ data: org }, decision, room] = await Promise.all([
    db
      .from('organizations')
      .select('name,slug,contact_email')
      .eq('id', cycle.organization_id)
      .single(),
    db.rpc('own_published_decisions', { p_application_id: id }).maybeSingle(),
    data.lifecycle === 'submitted'
      ? db.rpc('own_interview_room', { p_application_id: id })
      : { data: null, error: null },
  ]);
  if (room.error) throw new Error('Unable to load your interview room.');
  if (decision.error) throw new Error('Unable to load your published decision. Please try again.');
  return {
    ...data,
    draft: data.draft as unknown as ApplicationDraft,
    snapshot: data.snapshot as unknown as Submission | null,
    cycle,
    org,
    decision: decision.data,
    roomId: room.data,
    email: user.email!,
  };
}
