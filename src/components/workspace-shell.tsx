import Link from 'next/link';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Files,
  History,
  ListChecks,
  LogOut,
  Mail,
  Menu,
  Users,
} from 'lucide-react';
import { Brand } from '@/components/brand';
import { WorkspaceScope, type ScopeOption } from '@/components/workspace-scope';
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
  cycleOptions,
  scopeValue = cycleId ?? '',
  scopeLabel = 'Recruitment cycle',
}: {
  children: React.ReactNode;
  org: string;
  cycle?: string;
  name: string;
  role: string;
  tab: string;
  orgId: string;
  organizations: { id: string; name: string; role: string; exportCycles: string[] }[];
  cycleId?: string;
  cycleOptions?: ScopeOption[];
  scopeValue?: string;
  scopeLabel?: string;
}) {
  const scope = { org: orgId, cycle: cycleId };
  const manage = role !== 'reviewer';
  const canExport =
    manage ||
    (cycleId && organizations.find((o) => o.id === orgId)?.exportCycles.includes(cycleId));
  const groups = [
    {
      label: 'Recruitment',
      items: [
        { id: 'applications', label: 'Applications', icon: Files, show: manage },
        { id: 'reviews', label: 'My reviews', icon: ClipboardCheck, show: true },
        { id: 'decisions', label: 'Decisions', icon: ListChecks, show: manage },
        { id: 'decision-emails', label: 'Decision emails', icon: Mail, show: canExport },
      ],
    },
    {
      label: 'Team',
      items: [
        { id: 'questions', label: 'Question bank', icon: BookOpen, show: true },
        { id: 'cycles', label: 'Cycles & profile', icon: CalendarDays, show: manage },
        { id: 'staff', label: 'Staff', icon: Users, show: true },
        { id: 'notifications', label: 'Notifications', icon: Bell, show: manage },
        { id: 'activity', label: 'Activity', icon: History, show: manage },
      ],
    },
  ];
  const nav = (
    <nav className="workspace-links" aria-label="Workspace">
      {groups.map((group) => (
        <div key={group.label}>
          <p>{group.label}</p>
          {group.items
            .filter((item) => item.show)
            .map((item) => (
              <Link
                key={item.id}
                aria-current={tab === item.id ? 'page' : undefined}
                href={
                  item.id === 'reviews'
                    ? staffHref('/workspace', { ...scope, tab: 'reviews' })
                    : staffHref(
                        item.id === 'applications' ? '/workspace' : `/workspace/${item.id}`,
                        scope,
                      )
                }
              >
                <item.icon size={17} aria-hidden="true" />
                {item.label}
              </Link>
            ))}
        </div>
      ))}
    </nav>
  );
  const account = (
    <div className="sidebar-bottom">
      <Link href="/dashboard">
        Applicant portal <ArrowUpRight size={15} />
      </Link>
      <div className="staff-identity">
        <span className="avatar" aria-hidden="true">
          {name
            .split(' ')
            .slice(0, 2)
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
          <button title="Sign out" aria-label="Sign out" className="icon-button">
            <LogOut size={16} />
          </button>
        </form>
      </div>
    </div>
  );
  return (
    <div className="workspace-shell">
      <aside className="global-sidebar">
        <Brand />
        <div className="desktop-navigation">
          {nav}
          {account}
        </div>
        <details className="mobile-account" key={tab + orgId + scopeValue}>
          <summary>
            <Menu size={18} aria-hidden="true" /> Menu
          </summary>
          <div className="mobile-navigation">
            {nav}
            {account}
          </div>
        </details>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar">
          <div className="workspace-context">
            {organizations.length > 1 ? (
              <WorkspaceScope
                label="Organization"
                value={orgId}
                options={organizations.map((organization) => {
                  const managesOrg = organization.role !== 'reviewer';
                  const samePage =
                    ['staff', 'questions'].includes(tab) ||
                    (tab === 'decision-emails' &&
                      (managesOrg || organization.exportCycles.length > 0)) ||
                    (managesOrg &&
                      ['cycles', 'decisions', 'notifications', 'activity'].includes(tab));
                  return {
                    value: organization.id,
                    label: organization.name,
                    href: staffHref(samePage ? `/workspace/${tab}` : '/workspace', {
                      org: organization.id,
                      cycle: organization.id === orgId ? cycleId : undefined,
                      tab: tab === 'reviews' ? 'reviews' : undefined,
                    }),
                  };
                })}
              />
            ) : (
              <strong>{org}</strong>
            )}
            {cycleOptions?.length ? (
              <WorkspaceScope
                label={scopeLabel}
                value={scopeValue}
                options={cycleOptions}
                placeholder={cycleOptions.some((o) => o.value === scopeValue) ? undefined : cycle}
              />
            ) : cycle ? (
              <span>{cycle}</span>
            ) : null}
          </div>
        </header>
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
