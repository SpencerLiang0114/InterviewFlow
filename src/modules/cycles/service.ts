import 'server-only';
import { notFound } from 'next/navigation';
import { database } from '@/lib/supabase/server';
import type { Question, Subteam } from '@/lib/domain';
export async function publicCycle(orgSlug: string, cycleSlug: string) {
  const db = await database();
  const { data: org, error: orgError } = await db
    .from('organizations')
    .select('id,slug,name,description,contact_email')
    .eq('slug', orgSlug)
    .maybeSingle();
  if (orgError) throw new Error('Unable to load the team. Please try again.');
  if (!org) notFound();
  const { data: c, error } = await db
    .from('cycles')
    .select('id,slug,title,state,deadline,timezone,eligibility,subteams,form_definition')
    .eq('organization_id', org.id)
    .eq('slug', cycleSlug)
    .neq('state', 'draft')
    .maybeSingle();
  if (error) throw new Error('Unable to load this cycle. Please try again.');
  if (!c) notFound();
  return {
    ...c,
    org,
    subteams: c.subteams as unknown as Subteam[],
    questions: c.form_definition as unknown as Question[],
  };
}
