import Link from 'next/link';
import { RetryNotification } from '@/components/retry-notification';
import { Denied, Empty } from '@/components/states';
import { WorkspaceShell } from '@/components/workspace-shell';
import type { Database } from '@/lib/database.types';
import { staffHref, type SearchParams } from '@/lib/queue';
import { staffCycleContext } from '@/modules/workspace/context';

const path = '/workspace/notifications';
const pageSize = 50;
const kinds: Record<string, string> = {
  application_receipt: 'Application receipt',
  staff_invitation: 'Staff invitation',
  decision_published: 'Published decision',
};
const statuses: Record<string, string> = {
  pending: 'Queued',
  processing: 'Sending',
  accepted: 'Accepted for delivery',
  delivered: 'Delivered',
  bounced: 'Bounced',
  delivery_failed: 'Delivery failed',
  suppressed: 'Suppressed by provider',
  failed: 'Send failed',
  cancelled: 'Cancelled',
};
const failures: Record<string, string> = {
  provider_rejected: 'The email provider rejected the request.',
  provider_rate_limited: 'The email provider rate limit was reached.',
  provider_result_unknown: 'The provider response could not be confirmed.',
  lease_expired: 'The worker ran out of attempts.',
  deduplication_window_expired: 'The safe retry window has expired.',
};

type Notification = Database['public']['Functions']['list_notification_status']['Returns'][number];

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  const context = await staffCycleContext(p.org, p.cycle, staffHref(path, p));
  if (!context || context.ctx.membership.role === 'reviewer') return <Denied />;

  const { ctx, cycle, cycles } = context;
  const staff = p.scope === 'staff';
  const pageNumber = Number(p.page);
  const page =
    Number.isInteger(pageNumber) && pageNumber > 0 ? Math.min(pageNumber, 2_147_483_647) : 1;
  const canList = staff || (cycle && cycle.state !== 'draft');
  const scope = {
    org: ctx.org.id,
    cycle: staff ? undefined : cycle?.id,
    scope: staff ? 'staff' : undefined,
  };
  let rows: Notification[] = [];
  if (canList) {
    const { data, error } = await ctx.db.rpc('list_notification_status', {
      p_org_id: ctx.org.id,
      p_cycle_id: scope.cycle,
      p_page: page,
    });
    if (error) throw new Error('Unable to load notifications.');
    rows = data;
  }

  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycle={staff ? 'Staff invitations' : (cycle?.title ?? 'No recruitment cycle')}
      cycleId={cycle?.id}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="notifications"
    >
      <div className="cycle-management">
        <header className="management-heading">
          <h1>Notifications</h1>
        </header>
        <nav className="org-switcher" aria-label="Notification scope">
          {cycles
            .filter((item) => item.state !== 'draft')
            .map((item) => (
              <Link
                key={item.id}
                href={staffHref(path, { org: ctx.org.id, cycle: item.id })}
                aria-current={!staff && item.id === cycle?.id ? 'page' : undefined}
              >
                {item.title}
              </Link>
            ))}
          <Link
            href={staffHref(path, { org: ctx.org.id, scope: 'staff' })}
            aria-current={staff ? 'page' : undefined}
          >
            Staff invitations
          </Link>
        </nav>
        {rows.length ? (
          <ul className="decision-preview-list cycle-section">
            {rows.slice(0, pageSize).map((row) => {
              const labelId = `notification-${row.id}`;
              return (
                <li key={row.id}>
                  <h2 id={labelId} className="text-base">
                    {row.recipient}
                  </h2>
                  <p className="small muted">
                    {kinds[row.kind]}
                    {row.decision_version && ` · Version ${row.decision_version}`}
                  </p>
                  <p aria-live="polite">{statuses[row.status]}</p>
                  <p className="small muted">
                    Event ID <code>{row.id}</code>
                  </p>
                  {row.failure_summary && (
                    <p className="small muted">{failures[row.failure_summary]}</p>
                  )}
                  {row.can_retry && (
                    <RetryNotification
                      orgId={ctx.org.id}
                      cycleId={scope.cycle}
                      eventId={row.id}
                      labelId={labelId}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty
            title={
              canList ? 'No notifications on this page' : 'Choose a published recruitment cycle'
            }
          />
        )}
        {(page > 1 || rows.length > pageSize) && (
          <nav className="org-switcher" aria-label="Notification pages">
            {page > 1 && (
              <Link href={staffHref(path, { ...scope, page: String(page - 1) })}>Previous</Link>
            )}
            {rows.length > pageSize && (
              <Link href={staffHref(path, { ...scope, page: String(page + 1) })}>Next</Link>
            )}
          </nav>
        )}
      </div>
    </WorkspaceShell>
  );
}
