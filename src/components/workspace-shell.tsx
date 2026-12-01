import Link from 'next/link';
import {
  ClipboardCheck,
  BookOpen,
  Files,
  ArrowUpRight,
  LogOut,
  ListChecks,
  Mail,
  Users,
  History,
} from 'lucide-react';
import { Brand } from '@/components/brand';
import { signOut } from '@/modules/identity/actions';
import { staffHref } from '@/lib/queue';
export function WorkspaceShell({
  children,
  org,
  cycle,
  name,
  role,
  tab,
  orgId,
  organizations,
  cycleId,
}: {
  children: React.ReactNode;
  org: string;
  cycle: string;
  name: string;
  role: string;
  tab: string;
  orgId: string;
  organizations: { id: string; name: string; role: string; exportCycles: string[] }[];
  cycleId?: string;
}) {
  const scope = { org: orgId, cycle: cycleId };
  const canExport =
    role !== 'reviewer' ||
    (cycleId && organizations.find((o) => o.id === orgId)?.exportCycles.includes(cycleId));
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
          <strong>{org}</strong>
        </div>
        <nav aria-label="Workspace">
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'applications' ? 'page' : undefined}
              href={staffHref('/workspace', scope)}
            >
              <Files size={18} />
              Applications
            </Link>
          )}
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'decisions' ? 'page' : undefined}
              href={staffHref('/workspace/decisions', scope)}
            >
              <ListChecks size={18} />
              Decisions
            </Link>
          )}
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'notifications' ? 'page' : undefined}
              href={staffHref('/workspace/notifications', scope)}
            >
              <Mail size={18} />
              Notifications
            </Link>
          )}
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'cycles' ? 'page' : undefined}
              href={staffHref('/workspace/cycles', scope)}
            >
              <Files size={18} />
              Cycles & profile
            </Link>
          )}
          {role !== 'reviewer' && (
            <Link
              aria-current={tab === 'activity' ? 'page' : undefined}
              href={staffHref('/workspace/activity', scope)}
            >
              <History size={18} />
              Activity
            </Link>
          )}
          {canExport && (
            <Link
              aria-current={tab === 'decision-emails' ? 'page' : undefined}
              href={staffHref('/workspace/decision-emails', scope)}
            >
              <Mail size={18} />
              Decision emails
            </Link>
          )}
          <Link
            aria-current={tab === 'reviews' ? 'page' : undefined}
            href={staffHref('/workspace', { ...scope, tab: 'reviews' })}
          >
            <ClipboardCheck size={18} />
            My reviews
          </Link>
          <Link
            aria-current={tab === 'questions' ? 'page' : undefined}
            href={staffHref('/workspace/questions', scope)}
          >
            <BookOpen size={18} />
            Question bank
          </Link>
          <Link
            aria-current={tab === 'staff' ? 'page' : undefined}
            href={staffHref('/workspace/staff', scope)}
          >
            <Users size={18} />
            Staff
          </Link>
        </nav>
        <details className="mobile-account">
          <summary>
            {name} <span className="muted">({role})</span>
          </summary>
          <div>
            <Link href="/dashboard">Applicant portal</Link>
            <form action={signOut}>
              <button className="text-button">Sign out</button>
            </form>
          </div>
        </details>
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
          <div className="workspace-context">
            <strong>{org}</strong>
            <span>{cycle}</span>
          </div>
        </header>
        <main id="main">
          {organizations.length > 1 && (
            <nav className="org-switcher" aria-label="Your organizations">
              {organizations.map((organization) => (
                <Link
                  key={organization.id}
                  href={staffHref(
                    (tab === 'cycles' ||
                      tab === 'decisions' ||
                      tab === 'notifications' ||
                      tab === 'activity') &&
                      organization.role !== 'reviewer'
                      ? `/workspace/${tab}`
                      : tab === 'staff' ||
                          tab === 'questions' ||
                          (tab === 'decision-emails' &&
                            (organization.role !== 'reviewer' ||
                              organization.exportCycles.length > 0))
                        ? `/workspace/${tab}`
                        : '/workspace',
                    {
                      org: organization.id,
                      cycle: organization.id === orgId ? cycleId : undefined,
                      tab: tab === 'reviews' ? 'reviews' : undefined,
                    },
                  )}
                  aria-current={organization.id === orgId ? 'page' : undefined}
                >
                  {organization.name}
                </Link>
              ))}
            </nav>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
