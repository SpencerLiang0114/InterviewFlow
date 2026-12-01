import { redirect } from 'next/navigation';
import Link from 'next/link';
import { staffApplications } from '@/modules/reviews/service';
import { staffCycleContext } from '@/modules/workspace/context';
import { WorkspaceShell } from '@/components/workspace-shell';
import { ApplicationTable } from '@/components/application-table';
import { Denied, Empty } from '@/components/states';
import { formatDate, type Subteam } from '@/lib/domain';
import { staffHref, type SearchParams } from '@/lib/queue';

export default async function Workspace({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const p = await searchParams;
  const href = staffHref('/workspace', p);
  const context = await staffCycleContext(p.org, p.cycle, href, p.tab === 'reviews');
  if (!context)
    return (
      <Denied message="This organization or cycle is unavailable to you. An active team membership is required to open a workspace." />
    );
  const { ctx, cycles, cycle } = context;
  const canManage = ctx.membership.role !== 'reviewer';
  const myReviews = p.tab === 'reviews' || !canManage;
  const tab = myReviews ? 'reviews' : undefined;
  if (
    p.org !== ctx.org.id ||
    p.cycle !== cycle?.id ||
    p.tab !== tab ||
    (myReviews && (p.reviewer !== undefined || p.view !== undefined))
  ) {
    redirect(
      staffHref('/workspace', {
        ...p,
        org: ctx.org.id,
        cycle: cycle?.id,
        tab,
        ...(myReviews && { reviewer: undefined, view: undefined }),
      }),
    );
  }
  const queue =
    cycle && cycle.state !== 'draft'
      ? await staffApplications(ctx, cycle.id, new URLSearchParams(href.split('?')[1]), myReviews)
      : null;
  if (cycle && cycle.state !== 'draft' && !queue)
    return <Denied message="This organization or cycle is unavailable to you." />;
  const managementLink = staffHref('/workspace/cycles', {
    org: ctx.org.id,
    cycle: cycle?.id ?? 'new',
  });
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycle={cycle?.title ?? 'No recruitment cycle'}
      cycleId={cycle?.id}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab={myReviews ? 'reviews' : 'applications'}
    >
      {cycles.length > 0 && (
        <nav className="org-switcher" aria-label="Recruitment cycles">
          {cycles.map((c) => (
            <Link
              key={c.id}
              href={staffHref('/workspace', { org: ctx.org.id, cycle: c.id, tab })}
              aria-current={c.id === cycle?.id ? 'page' : undefined}
            >
              {c.title} · {c.state}
            </Link>
          ))}
        </nav>
      )}
      {cycle && (
        <p className="small muted">Deadline {formatDate(cycle.deadline, cycle.timezone)}</p>
      )}
      {cycle && queue ? (
        <ApplicationTable
          key={`${cycle.id}:${tab ?? 'applications'}`}
          queue={queue}
          subteams={cycle.subteams as unknown as Subteam[]}
          orgId={ctx.org.id}
          cycleId={cycle.id}
          timezone={cycle.timezone}
          myReviews={myReviews}
          emptyMessage={
            myReviews ? (
              canManage ? (
                <Link href={staffHref('/workspace', { org: ctx.org.id, cycle: cycle.id })}>
                  View applications for this cycle
                </Link>
              ) : (
                'Ask your team lead about review assignments.'
              )
            ) : cycle.state === 'open' ? (
              <Link href={`/teams/${ctx.org.slug}/${cycle.slug}`}>Open the public cycle page</Link>
            ) : (
              'Choose another cycle to view its submissions.'
            )
          }
        />
      ) : (
        <Empty title={cycle ? 'Draft cycle' : 'No recruitment cycles available'}>
          {canManage ? (
            <Link href={managementLink}>
              {cycle ? 'Edit or publish draft' : 'Create a draft cycle'}
            </Link>
          ) : (
            'Ask your team lead when the next recruitment cycle will open.'
          )}
        </Empty>
      )}
    </WorkspaceShell>
  );
}
