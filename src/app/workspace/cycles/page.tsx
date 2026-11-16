import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { staffContext } from '@/modules/reviews/service';
import { WorkspaceShell } from '@/components/workspace-shell';
import { Denied } from '@/components/states';
import { CycleEditor, OrganizationEditor } from '@/components/cycle-editor';

export default async function CyclesPage({
  searchParams,
}: {
  searchParams: Promise<{ org?: string; cycle?: string }>;
}) {
  const p = await searchParams;
  if (p.org && !z.uuid().safeParse(p.org).success) notFound();
  const ctx = await staffContext(p.org);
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
  if (p.cycle && p.cycle !== 'new' && !selected) notFound();
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      cycle="Cycle management"
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="cycles"
    >
      <div className="cycle-management">
        <h1>Cycles &amp; public profile</h1>
        <nav className="org-switcher" aria-label="Recruitment cycles">
          <Link href={`/workspace/cycles?org=${ctx.org.id}&cycle=new`}>Create draft</Link>
          {cycles.data.map((c) => (
            <Link
              key={c.id}
              href={`/workspace/cycles?org=${ctx.org.id}&cycle=${c.id}`}
              aria-current={selected?.id === c.id ? 'page' : undefined}
            >
              {c.title} · {c.state}
            </Link>
          ))}
        </nav>
        {(selected || p.cycle === 'new') && (
          <CycleEditor key={selected?.id ?? 'new'} orgId={ctx.org.id} cycle={selected ?? null} />
        )}
        {!p.cycle && (
          <p className="section-description">
            Choose a saved cycle to manage it, or create a private draft.
          </p>
        )}
        <OrganizationEditor key={ctx.org.id} organization={profile.data} />
      </div>
    </WorkspaceShell>
  );
}
