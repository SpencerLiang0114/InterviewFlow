import { staffCycleContext } from '@/modules/reviews/service';
import { WorkspaceShell } from '@/components/workspace-shell';
import { MembershipControls } from '@/components/membership-controls';
import { StaffInvitations } from '@/components/staff-invitations';
import { Denied } from '@/components/states';
import { listStaffInvitations } from '@/modules/identity/invitations';
import { staffHref, type SearchParams } from '@/lib/queue';

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const p = await searchParams;
  const context = await staffCycleContext(p.org, p.cycle, staffHref('/workspace/staff', p));
  if (!context)
    return <Denied message="The staff directory is unavailable for this organization or cycle." />;
  const { ctx, cycle } = context;

  const { data: members, error } = await ctx.db
    .from('memberships')
    .select('organization_id,user_id,display_name,role,active,revision')
    .eq('organization_id', ctx.org.id)
    .order('active', { ascending: false })
    .order('display_name')
    .order('user_id');
  if (error) throw new Error('Unable to load the staff directory.');
  const owner = ctx.membership.role === 'owner';
  const canInvite = owner || ctx.membership.role === 'lead';
  const invitations = canInvite ? await listStaffInvitations(ctx.db, ctx.org.id) : null;
  const activeOwners = members.filter((member) => member.active && member.role === 'owner').length;
  return (
    <WorkspaceShell
      org={ctx.org.name}
      orgId={ctx.org.id}
      organizations={ctx.organizations}
      cycle={cycle?.title ?? 'Staff management'}
      cycleId={cycle?.id}
      name={ctx.membership.display_name}
      role={ctx.membership.role}
      tab="staff"
    >
      <section className="staff-directory">
        <header className="management-heading">
          <h1>Staff directory</h1>
          <p className="muted">
            {owner
              ? 'Manage team access and invite the people who will review applications.'
              : canInvite
                ? 'Invite reviewers and manage their access. An owner manages lead and owner roles.'
                : 'Your team’s staff. Ask an owner or lead to update access.'}
          </p>
        </header>
        {invitations && (
          <StaffInvitations
            key={ctx.org.id}
            orgId={ctx.org.id}
            owner={owner}
            invitations={invitations}
          />
        )}
        <section className="staff-roster" aria-labelledby="roster-heading">
          <div className="management-section-heading">
            <h2 id="roster-heading">Team members</h2>
            <span className="small muted">
              {members.filter((member) => member.active).length} active / {members.length} total
            </span>
          </div>
          <ul className="staff-list">
            {members.map((member) => {
              const canManage =
                owner || (ctx.membership.role === 'lead' && member.role === 'reviewer');
              const lastOwner = member.active && member.role === 'owner' && activeOwners === 1;
              const ownMembership = member.user_id === ctx.user.id;
              return (
                <li
                  key={member.user_id}
                  id={`staff-${member.user_id}`}
                  tabIndex={-1}
                  className="staff-member"
                >
                  <h3>
                    {member.display_name}
                    {ownMembership && <span className="small muted"> (you)</span>}
                  </h3>
                  <p className="staff-member-status" aria-live="polite">
                    {member.role} · {member.active ? 'Active' : 'Inactive'}
                  </p>
                  {canManage &&
                    (lastOwner ? (
                      <p className="small muted">
                        Assign another active owner before changing this membership.
                      </p>
                    ) : (
                      <MembershipControls
                        key={member.revision}
                        member={member}
                        canChangeRole={owner}
                        ownMembership={ownMembership}
                      />
                    ))}
                </li>
              );
            })}
          </ul>
        </section>
      </section>
    </WorkspaceShell>
  );
}
