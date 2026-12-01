import Link from 'next/link';
import { ArrowUpRight, FileText } from 'lucide-react';
import { ownDashboard } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { Empty } from '@/components/states';
import { signOut } from '@/modules/identity/actions';
import { decisionLabel } from '@/modules/decisions/model';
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
        {data.hasMembership ? (
          <Link className="workspace-link" href="/workspace">
            Open your team workspace <ArrowUpRight size={18} />
          </Link>
        ) : null}
        <div className="application-list">
          {data.applications.length ? (
            data.applications.map((a) => (
              <Link href={`/applications/${a.id}`} key={a.id} className="application-list-row">
                <FileText size={22} />
                <div>
                  <h2>{a.title}</h2>
                  <p className="muted">{a.name}</p>
                </div>
                <span
                  className={`badge ${a.lifecycle === 'submitted' && (!a.outcome || a.outcome === 'accepted') ? 'green' : ''}`}
                >
                  {a.lifecycle === 'submitted'
                    ? a.outcome
                      ? decisionLabel(a.outcome)
                      : 'Received'
                    : a.lifecycle === 'withdrawn'
                      ? 'Withdrawn'
                      : 'Draft'}
                </span>
                <ArrowUpRight size={18} />
              </Link>
            ))
          ) : (
            <Empty title="No applications yet" />
          )}
        </div>
      </main>
    </>
  );
}
