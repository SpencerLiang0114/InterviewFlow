import { staffApplications } from '@/modules/reviews/service';
import { WorkspaceShell } from '@/components/workspace-shell';
import { ApplicationTable } from '@/components/application-table';
import { Denied, Empty } from '@/components/states';
import type { Subteam } from '@/lib/domain';
import Link from 'next/link';
export default async function Workspace({
  searchParams,
}: {
  searchParams: Promise<{ org?: string; tab?: string }>;
}) {
  const p = await searchParams;
  const data = await staffApplications(p.org);
  if (!data)
    return (
      <Denied message="An active team membership is needed to open a workspace. You can still access your own applications." />
    );
  const { ctx, cycle, rows, staff } = data;
  const myReviews = p.tab === 'reviews' || ctx.membership.role === 'reviewer';
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      cycle={cycle?.title ?? 'No published cycle'}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab={myReviews ? 'reviews' : 'applications'}
    >
      {ctx.memberships.length > 1 && (
        <nav className="org-switcher" aria-label="Your organizations">
          {ctx.memberships.map((m) => (
            <Link
              key={m.organization_id}
              href={`/workspace?org=${m.organization_id}`}
              aria-current={m.organization_id === ctx.org.id ? 'page' : undefined}
            >
              {m.organization_id === ctx.org.id ? ctx.org.name : 'Switch team workspace'}
            </Link>
          ))}
        </nav>
      )}
      {cycle ? (
        <ApplicationTable
          rows={rows}
          staff={staff}
          subteams={cycle.subteams as unknown as Subteam[]}
          myReviews={myReviews}
        />
      ) : (
        <Empty title="No published cycle">
          Your organization does not have a published recruitment cycle yet.
        </Empty>
      )}
    </WorkspaceShell>
  );
}
