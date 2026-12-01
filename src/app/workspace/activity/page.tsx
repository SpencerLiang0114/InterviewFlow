import { ActivityTimeline } from '@/components/activity-timeline';
import { Denied } from '@/components/states';
import { WorkspaceShell } from '@/components/workspace-shell';
import { staffHref, type SearchParams } from '@/lib/queue';
import { activityPage, readActivity } from '@/modules/reviews/activity';
import { staffCycleContext } from '@/modules/workspace/context';

const path = '/workspace/activity';

export const metadata = { title: 'Organization activity' };

export default async function OrganizationActivity({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  const context = await staffCycleContext(p.org, p.cycle, staffHref(path, p));
  if (!context || context.ctx.membership.role === 'reviewer') return <Denied />;
  const { ctx, cycle } = context;
  const page = activityPage(p.page);
  const events = await readActivity(ctx.db, ctx.org.id, page);
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycleId={cycle?.id}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="activity"
    >
      <div className="cycle-management">
        <header className="management-heading">
          <h1>Organization activity</h1>
        </header>
        <ActivityTimeline
          events={events}
          page={page}
          pageHref={(n) => staffHref(path, { org: ctx.org.id, cycle: cycle?.id, page: String(n) })}
          timezone="UTC"
        />
      </div>
    </WorkspaceShell>
  );
}
