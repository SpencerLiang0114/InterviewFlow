import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ownDashboard } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { Empty } from '@/components/states';
import { signOut } from '@/modules/identity/actions';
import { decisionLabel } from '@/modules/decisions/model';

type DashboardApplication = Awaited<ReturnType<typeof ownDashboard>>['applications'][number];
function statusLabel(application: DashboardApplication) {
  if (application.lifecycle === 'withdrawn') return 'Withdrawn';
  if (application.lifecycle === 'draft')
    return application.accepting ? 'Draft' : 'Submissions closed';
  if (application.outcome) return decisionLabel(application.outcome);
  return application.interviewOpen ? 'Interview open' : 'Received';
}

function priority(application: DashboardApplication) {
  if (application.interviewOpen) return 0;
  if (application.lifecycle === 'draft' && application.accepting) return 1;
  return 2;
}

export const metadata = { title: 'My applications' };

export default async function Dashboard() {
  const data = await ownDashboard();
  return (
    <>
      <PublicHeader applicationsCurrent />
      <main id="main" className="dashboard">
        <header className="page-heading">
          <div>
            <h1>My applications</h1>
            <p className="heading-meta">{data.email}</p>
          </div>
          <form action={signOut}>
            <button className="text-button">Sign out</button>
          </form>
        </header>
        <div className="application-list">
          {data.applications.length ? (
            data.applications
              .toSorted((a, b) => priority(a) - priority(b))
              .map((a) => (
                <article key={a.id} className="application-list-row">
                  <Link href={`/applications/${a.id}`} className="application-summary">
                    <div>
                      <p>{a.organization}</p>
                      <h2>{a.title}</h2>
                    </div>
                    <span className={`badge ${a.interviewOpen || a.outcome ? 'green' : ''}`}>
                      {statusLabel(a)}
                    </span>
                    <span className="application-action">
                      {a.lifecycle === 'draft'
                        ? a.accepting
                          ? 'Continue draft'
                          : 'View draft'
                        : a.outcome
                          ? 'Read decision'
                          : 'View submission'}
                      <ChevronRight size={15} aria-hidden="true" />
                    </span>
                  </Link>
                  {a.interviewOpen && (
                    <Link className="button" href={`/applications/${a.id}/coding`}>
                      Enter interview room
                    </Link>
                  )}
                </article>
              ))
          ) : (
            <Empty title="No applications yet">
              Open your team’s recruitment link to start an application.
            </Empty>
          )}
        </div>
      </main>
    </>
  );
}
