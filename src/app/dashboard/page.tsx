import Link from 'next/link';
import { ArrowUpRight, FileText } from 'lucide-react';
import { ownDashboard } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { Empty } from '@/components/states';
import { signOut } from '@/app/actions';
export default async function Dashboard() {
  const data = await ownDashboard();
  return (
    <>
      <PublicHeader />
      <main id="main" className="dashboard">
        <div className="page-heading">
          <div>
            <p className="eyeline">Your portal</p>
            <h1>My applications</h1>
            <p className="muted">Saved drafts, submitted copies, and updates from your teams.</p>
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
                <span className={`badge ${a.lifecycle === 'submitted' ? 'green' : ''}`}>
                  {a.lifecycle === 'submitted'
                    ? 'Received'
                    : a.lifecycle === 'withdrawn'
                      ? 'Withdrawn'
                      : 'Draft'}
                </span>
                <ArrowUpRight size={18} />
              </Link>
            ))
          ) : (
            <Empty title="Your next chapter starts with an application">
              Open a team’s application link to begin. Your saved progress will appear here.
            </Empty>
          )}
        </div>
      </main>
    </>
  );
}
