import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { DecisionPublication } from '@/components/decision-publication';
import { Denied, Empty } from '@/components/states';
import { WorkspaceShell } from '@/components/workspace-shell';
import type { Subteam } from '@/lib/domain';
import { reviewHref, staffHref, type SearchParams } from '@/lib/queue';
import { decisionOutcomes } from '@/modules/decisions/model';
import { staffCycleContext } from '@/modules/workspace/context';

type PreviewRow = {
  application_id: string;
  name: string;
  email: string;
  revision: number | null;
  published_version: number;
  published_draft_revision: number | null;
  outcome: keyof typeof decisionOutcomes | null;
  accepted_subteam: string | null;
  applicant_message: string | null;
  errors: string[];
  withdrawn: boolean;
};

export const metadata = { title: 'Decision preview' };

export default async function DecisionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  const path = '/workspace/decisions';
  const context = await staffCycleContext(p.org, p.cycle, staffHref(path, p));
  if (!context || context.ctx.membership.role === 'reviewer')
    return <Denied message="An owner or lead membership is needed to preview decisions." />;
  const { ctx, cycle, cycles } = context;
  const scope = { org: ctx.org.id, cycle: cycle?.id };
  const subteams = (cycle?.subteams ?? []) as unknown as Subteam[];
  const outcome =
    typeof p.outcome === 'string' && Object.hasOwn(decisionOutcomes, p.outcome) ? p.outcome : '';
  const subteam = subteams.find((team) => team.id === p.subteam)?.id ?? '';
  const available = cycle && cycle.state !== 'draft';
  let rows: PreviewRow[] = [];
  if (available) {
    const { data, error } = await ctx.db.rpc('preview_draft_decisions', {
      p_cycle_id: cycle.id,
      p_outcome: outcome || undefined,
      p_accepted_subteam: subteam || undefined,
    });
    if (error?.message === 'Decision preview unavailable') return <Denied />;
    if (error) throw new Error('Unable to load the decision preview.');
    rows = data as PreviewRow[];
  }
  const ready = rows.filter(
    (row) => row.errors.length === 0 && row.revision !== row.published_draft_revision,
  );
  const published = rows.filter(
    (row) => row.errors.length === 0 && row.revision === row.published_draft_revision,
  );
  const blocked = rows.filter((row) => row.errors.length > 0);
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycle={cycle?.title ?? 'No recruitment cycle'}
      cycleId={cycle?.id}
      cycleOptions={cycles
        .filter((item) => item.state !== 'draft')
        .map((item) => ({
          value: item.id,
          label: item.title,
          href: staffHref(path, { org: ctx.org.id, cycle: item.id }),
        }))}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="decisions"
    >
      <div className="cycle-management">
        <header className="management-heading">
          <h1>Decision preview</h1>
        </header>

        {available ? (
          <>
            <search className="decision-filters" aria-label="Decision filters">
              <form action={path} method="get">
                <input type="hidden" name="org" value={ctx.org.id} />
                <input type="hidden" name="cycle" value={cycle.id} />
                <div className="decision-filter-fields">
                  <div className="field">
                    <label htmlFor="preview-outcome">Outcome</label>
                    <select id="preview-outcome" name="outcome" defaultValue={outcome}>
                      <option value="">All outcomes</option>
                      {Object.entries(decisionOutcomes).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="preview-subteam">Accepted subteam</label>
                    <select id="preview-subteam" name="subteam" defaultValue={subteam}>
                      <option value="">All subteams</option>
                      {subteams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <Button type="submit" variant="outline">
                  Apply filters
                </Button>
              </form>
            </search>
            {rows.length === 0 && (
              <Empty
                title={outcome || subteam ? 'No decisions match these filters' : 'No decisions yet'}
              >
                {outcome || subteam ? (
                  <Link className="text-button" href={staffHref(path, scope)}>
                    Clear filters
                  </Link>
                ) : (
                  'Decision drafts appear here when an application reaches the decision stage.'
                )}
              </Empty>
            )}
            {[
              { heading: 'Ready to publish', rows: ready, selectable: true },
              { heading: 'Needs attention', rows: blocked },
              { heading: 'Published', rows: published },
            ].map((group) => {
              if (!group.selectable && !group.rows.length) return null;
              const list = (
                <ul className="decision-preview-list">
                  {group.rows.map((row) => (
                    <li
                      id={`decision-${row.application_id}`}
                      key={`${row.application_id}:${row.revision}:${row.published_version}`}
                    >
                      <h3>
                        {row.withdrawn ? (
                          row.name
                        ) : (
                          <Link
                            href={
                              reviewHref(
                                row.application_id,
                                ctx.org.id,
                                cycle.id,
                                staffHref('/workspace', scope),
                              ) + '#decision'
                            }
                          >
                            {row.name}
                          </Link>
                        )}
                      </h3>
                      <p className="small muted">{row.email}</p>
                      {row.outcome && (
                        <p className="muted">
                          {decisionOutcomes[row.outcome]}
                          {row.accepted_subteam &&
                            ` · ${subteams.find((team) => team.id === row.accepted_subteam)?.name ?? row.accepted_subteam}`}
                        </p>
                      )}
                      {row.errors.length ? (
                        <ul>
                          {row.errors.map((error) => (
                            <li key={error}>{error}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="decision-preview-message">{row.applicant_message}</p>
                      )}
                      {group.selectable && (
                        <label className="decision-selection">
                          <input
                            type="checkbox"
                            name="decision"
                            value={`${row.application_id}:${row.revision}:${row.published_version}`}
                          />
                          {row.published_version
                            ? `Publish a new version for ${row.name}`
                            : `Publish for ${row.name}`}
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
              );
              if (group.selectable)
                return (
                  <DecisionPublication
                    key={`${cycle.id}:${outcome}:${subteam}`}
                    cycleId={cycle.id}
                    readyCount={ready.length}
                    reloadHref={staffHref(path, p)}
                  >
                    {list}
                  </DecisionPublication>
                );
              return (
                <section
                  className="cycle-section decision-preview"
                  key={group.heading}
                  aria-label={group.heading}
                >
                  <h2>
                    {group.heading} ({group.rows.length})
                  </h2>
                  {list}
                </section>
              );
            })}
          </>
        ) : (
          <Empty title="Choose a published recruitment cycle" />
        )}
      </div>
    </WorkspaceShell>
  );
}
