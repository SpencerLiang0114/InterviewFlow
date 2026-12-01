import Link from 'next/link';
import { ArrowUpRight, FileText } from 'lucide-react';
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

export default async function Dashboard() {
  const data = await ownDashboard();
  return (
    <>
      <PublicHeader />
      <main id="main" className="dashboard">
        <div className="page-heading">
          <div>
            <h1>My applications</h1>
          </div>
          <form action={signOut}>
            <button className="text-button">Sign out</button>
          </form>
        </div>
        <p className="small muted">Signed in as {data.email}</p>
        <div className="application-list">
          {data.applications.length ? (
            data.applications.map((a) => (
              <div key={a.id} className="application-list-row">
                <Link href={`/applications/${a.id}`} className="application-summary">
                  <FileText size={22} />
                  <div>
                    <h2>{a.title}</h2>
                    <p className="muted">{a.organization}</p>
                  </div>
                  <span
                    className={`badge ${a.lifecycle === 'submitted' && (!a.outcome || a.outcome === 'accepted') ? 'green' : ''}`}
                  >
                    {statusLabel(a)}
                  </span>
                  <ArrowUpRight size={18} />
                </Link>
                {a.interviewOpen && (
                  <Link className="button secondary" href={`/applications/${a.id}/coding`}>
                    Enter interview room
                  </Link>
                )}
              </div>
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
