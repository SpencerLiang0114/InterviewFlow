import Link from 'next/link';
import { ClipboardCheck, Files, ArrowUpRight, LogOut, Users } from 'lucide-react';
import { Brand } from '@/components/brand';
import { signOut } from '@/app/actions';
export function WorkspaceShell({
  children,
  org,
  cycle,
  name,
  role,
  tab,
  orgId,
}: {
  children: React.ReactNode;
  org: string;
  cycle: string;
  name: string;
  role: string;
  tab: string;
  orgId: string;
}) {
  return (
    <div className="workspace-shell">
      <aside className="global-sidebar">
        <Brand />
        <div className="workspace-team">
          <span className="team-monogram">
            {org
              .split(' ')
              .map((w) => w[0])
              .slice(0, 2)
              .join('')}
          </span>
          <div>
            <strong>{org}</strong>
            <span className="small muted">Fictional pilot workspace</span>
          </div>
        </div>
        <nav aria-label="Workspace">
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'applications' ? 'page' : undefined}
              href={`/workspace?org=${orgId}`}
            >
              <Files size={18} />
              Applications
            </Link>
          )}
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'cycles' ? 'page' : undefined}
              href={`/workspace/cycles?org=${orgId}`}
            >
              <Files size={18} />
              Cycles & profile
            </Link>
          )}
          <Link
            aria-current={tab === 'reviews' ? 'page' : undefined}
            href={`/workspace?org=${orgId}&tab=reviews`}
          >
            <ClipboardCheck size={18} />
            My reviews
          </Link>
          <Link
            aria-current={tab === 'staff' ? 'page' : undefined}
            href={`/workspace/staff?org=${orgId}`}
          >
            <Users size={18} />
            Staff
          </Link>
        </nav>
        <div className="sidebar-bottom">
          <Link href="/dashboard">
            Applicant portal
            <ArrowUpRight size={14} />
          </Link>
          <div className="staff-identity">
            <span className="avatar">
              {name
                .split(' ')
                .map((w) => w[0])
                .join('')}
            </span>
            <div>
              <strong>{name}</strong>
              <span>
                {role === 'owner' ? 'Team owner' : role === 'lead' ? 'Team lead' : 'Reviewer'}
              </span>
            </div>
            <form action={signOut}>
              <button aria-label="Sign out" className="icon-button">
                <LogOut size={16} />
              </button>
            </form>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar">
          <span>{cycle}</span>
          <span className="badge subtle">Private team workspace</span>
        </header>
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
