import 'server-only';
import { requireIdentity } from '@/modules/identity/service';
import type { ApplicationDraft, Submission } from '@/lib/domain';
import { identity } from '@/modules/identity/service';
export async function ownCycleApplication(cycleId: string) {
  const { db, user } = await identity();
  if (!user) return { signedIn: false, application: null };
  const { data, error } = await db
    .from('applications')
    .select('id,lifecycle')
    .eq('cycle_id', cycleId)
    .eq('applicant_id', user.id)
    .maybeSingle();
  if (error) throw new Error('Unable to check your application.');
  return { signedIn: true, application: data };
}
export async function ownDashboard() {
  const { db, user } = await requireIdentity();
  const [apps, memberships] = await Promise.all([
    db
      .from('applications')
      .select('id,cycle_id,lifecycle,snapshot')
      .eq('applicant_id', user.id)
      .order('created_at', { ascending: false }),
    db.from('memberships').select('organization_id').eq('user_id', user.id).eq('active', true),
  ]);
  if (apps.error || memberships.error) throw new Error('Unable to load your dashboard.');
  const ids = [...new Set(apps.data.map((a) => a.cycle_id))];
  const cycles = ids.length
    ? await db.from('cycles').select('id,title').in('id', ids)
    : { data: [], error: null };
  if (cycles.error) throw new Error('Unable to load application details.');
  return {
    email: user.email,
    hasMembership: memberships.data.length > 0,
    applications: apps.data.map((a) => ({
      id: a.id,
      lifecycle: a.lifecycle,
      name: (a.snapshot as unknown as Submission)?.preferred_name ?? 'Your application',
      title: cycles.data?.find((c) => c.id === a.cycle_id)?.title ?? 'Recruitment cycle',
    })),
  };
}
export async function ownApplication(id: string) {
  const { db, user } = await requireIdentity(`/applications/${id}`);
  const { data, error } = await db
    .from('applications')
    .select('id,cycle_id,lifecycle,draft,revision,snapshot,submitted_at,updated_at')
    .eq('id', id)
    .eq('applicant_id', user.id)
    .maybeSingle();
  if (error) throw new Error('Unable to load your application. Please try again.');
  if (!data) return null;
  const { data: cycle } = await db
    .from('cycles')
    .select('id,title,deadline,timezone,subteams,form_definition,organization_id,slug')
    .eq('id', data.cycle_id)
    .single();
  if (!cycle) return null;
  const { data: org } = await db
    .from('organizations')
    .select('name,slug,contact_email')
    .eq('id', cycle.organization_id)
    .single();
  return {
    ...data,
    draft: data.draft as unknown as ApplicationDraft,
    snapshot: data.snapshot as unknown as Submission | null,
    cycle,
    org,
    email: user.email!,
  };
}
