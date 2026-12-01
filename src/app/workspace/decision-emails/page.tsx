import Link from 'next/link';
import { DecisionEmails, DecisionEmailAccess } from '@/components/decision-emails';
import { Denied, Empty } from '@/components/states';
import { WorkspaceShell } from '@/components/workspace-shell';
import { staffHref, type SearchParams } from '@/lib/queue';
import { staffCycleContext } from '@/modules/workspace/context';
import type { EmailGroup } from '@/modules/decisions/email-actions';

const path = '/workspace/decision-emails';
export default async function DecisionEmailsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  const context = await staffCycleContext(p.org, p.cycle, staffHref(path, p));
  if (!context) return <Denied />;
  const { ctx, cycles } = context;
  const manage = ctx.membership.role !== 'reviewer';
  const exportCycles = cycles.filter(
    (item) =>
      item.state !== 'draft' &&
      (manage ||
        ctx.membership.decision_email_exporters.some((grant) => grant.cycle_id === item.id)),
  );
  const cycle = !manage && !p.cycle ? exportCycles[0] : context.cycle;
  if (!manage && !exportCycles.some((item) => item.id === cycle?.id)) {
    return <Denied message="Your team lead manages decision email access for this cycle." />;
  }
  const available = cycle && cycle.state !== 'draft';
  const grants =
    available && manage
      ? await ctx.db
          .from('decision_email_exporters')
          .select('user_id')
          .eq('cycle_id', cycle.id)
          .eq('organization_id', ctx.org.id)
      : { data: [], error: null };
  if (grants.error) throw new Error('Unable to load reviewer access.');
  const group = available
    ? await ctx.db.rpc('export_decision_emails', {
        p_org_id: ctx.org.id,
        p_cycle_id: cycle.id,
        p_outcome: 'accepted',
      })
    : null;
  if (group?.error) {
    if (group.error.message === 'Decision email export unavailable') {
      return <Denied message="Your team lead manages decision email access for this cycle." />;
    }
    throw new Error('Unable to load decision email recipients.');
  }
  const members =
    available && manage
      ? await ctx.db
          .from('memberships')
          .select('user_id,display_name')
          .eq('organization_id', ctx.org.id)
          .eq('active', true)
          .eq('role', 'reviewer')
          .order('display_name')
          .order('user_id')
      : { data: [], error: null };
  if (members.error) throw new Error('Unable to load reviewers.');
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycle={cycle?.title ?? 'No recruitment cycle'}
      cycleId={cycle?.id}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="decision-emails"
    >
      <div className="cycle-management">
        <header className="management-heading">
          <h1>Decision emails</h1>
        </header>
        <nav className="org-switcher" aria-label="Recruitment cycles">
          {exportCycles.map((item) => (
            <Link
              key={item.id}
              href={staffHref(path, { org: ctx.org.id, cycle: item.id })}
              aria-current={item.id === cycle?.id ? 'page' : undefined}
            >
              {item.title}
            </Link>
          ))}
        </nav>
        {available && group ? (
          <>
            <DecisionEmails
              key={cycle.id}
              orgId={ctx.org.id}
              cycleId={cycle.id}
              initialCount={(group.data as EmailGroup).count}
            />
            {manage && (
              <DecisionEmailAccess
                key={`${cycle.id}:${grants.data
                  .map((grant) => grant.user_id)
                  .sort()
                  .join(',')}`}
                orgId={ctx.org.id}
                cycleId={cycle.id}
                reviewers={members.data.map((member) => ({
                  id: member.user_id,
                  name: member.display_name,
                  enabled: grants.data.some((grant) => grant.user_id === member.user_id),
                }))}
              />
            )}
          </>
        ) : (
          <Empty title="No published recruitment cycle" />
        )}
      </div>
    </WorkspaceShell>
  );
}
