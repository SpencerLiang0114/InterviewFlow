import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { staffContext } from '@/modules/workspace/context';
import { WorkspaceShell } from '@/components/workspace-shell';
import { Denied } from '@/components/states';
import { CycleEditor, OrganizationEditor } from '@/components/cycle-editor';
import type { Criterion } from '@/lib/domain';
import { staffHref, type SearchParams } from '@/lib/queue';

export const metadata = { title: 'Cycles & public profile' };

export default async function CyclesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  if (p.org !== undefined && !z.uuid().safeParse(p.org).success) notFound();
  const ctx = await staffContext(p.org, staffHref('/workspace/cycles', p));
  if (!ctx || ctx.membership.role === 'reviewer')
    return <Denied message="An owner or lead membership is needed to manage cycles." />;
  const [cycles, profile] = await Promise.all([
    ctx.db
      .from('cycles')
      .select('*')
      .eq('organization_id', ctx.org.id)
      .order('deadline', { ascending: false }),
    ctx.db.from('organizations').select('*').eq('id', ctx.org.id).single(),
  ]);
  if (cycles.error || profile.error) throw new Error('Unable to load cycle management.');
  const selected = cycles.data.find((c) => c.id === p.cycle);
  if (p.cycle !== undefined && p.cycle !== 'new' && !selected) notFound();
  const rubric = selected
    ? await ctx.db
        .from('cycle_rubrics')
        .select('definition')
        .eq('cycle_id', selected.id)
        .maybeSingle()
    : null;
  if (rubric?.error) throw new Error('Unable to load the cycle rubric.');
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycle={selected?.title ?? (p.cycle === 'new' ? 'New draft' : 'Choose a cycle')}
      cycleId={selected?.id}
      cycleOptions={cycles.data.map((item) => ({
        value: item.id,
        label: `${item.title} (${item.state})`,
        href: staffHref('/workspace/cycles', { org: ctx.org.id, cycle: item.id }),
      }))}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="cycles"
    >
      <div className="cycle-management">
        <header className="management-heading management-section-heading">
          <h1>Cycles &amp; public profile</h1>
          {p.cycle !== 'new' && (
            <Link
              className="button"
              href={staffHref('/workspace/cycles', { org: ctx.org.id, cycle: 'new' })}
            >
              Create draft
            </Link>
          )}
        </header>

        {(selected || p.cycle === 'new') && (
          <CycleEditor
            key={selected?.id ?? 'new'}
            orgId={ctx.org.id}
            orgSlug={profile.data.slug}
            cycle={selected ?? null}
            rubric={(rubric?.data?.definition ?? []) as unknown as Criterion[]}
            initialPreview={p.preview === '1'}
          />
        )}
        <OrganizationEditor key={ctx.org.id} organization={profile.data} />
      </div>
    </WorkspaceShell>
  );
}
