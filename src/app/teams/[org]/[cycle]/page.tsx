import Link from 'next/link';
import { ArrowUpRight, CalendarDays, Mail, Sprout } from 'lucide-react';
import { publicCycle } from '@/modules/cycles/service';
import { ownCycleApplication } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { StartApplication } from '@/components/start-application';
import { formatDate } from '@/lib/domain';
export default async function CyclePage({
  params,
}: {
  params: Promise<{ org: string; cycle: string }>;
}) {
  const { org, cycle } = await params;
  const c = await publicCycle(org, cycle);
  const { signedIn: user, application: existing } = await ownCycleApplication(c.id);
  const open = c.state === 'open' && new Date(c.deadline) > new Date();
  return (
    <>
      <PublicHeader />
      <main id="main" className="public-layout">
        <div className="public-story">
          <div className="team-identity">
            <span className="team-symbol">
              <Sprout size={26} />
            </span>
            <span className="badge subtle">Fictional pilot team</span>
          </div>
          <h1>{c.org.name}</h1>
          <section>
            <div className="subteam-list">
              {c.subteams.map((s) => (
                <div key={s.id}>
                  <h2 className="subteam-name">
                    {s.name}
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </h2>
                </div>
              ))}
            </div>
          </section>
        </div>
        <aside className="application-callout">
          <div className="callout-head">
            <span className="status-dot" />
            <span>{open ? 'Applications open' : 'Applications closed'}</span>
          </div>
          <h2>{c.title}</h2>
          <div className="deadline">
            <CalendarDays size={18} />
            <div>
              <span className="muted small">Apply before</span>
              <strong>{formatDate(c.deadline, c.timezone)}</strong>
            </div>
          </div>
          {existing ? (
            <Link className="button" href={`/applications/${existing.id}`}>
              {existing.lifecycle === 'draft' ? 'Continue application' : 'View submission'}
            </Link>
          ) : open ? (
            user ? (
              <StartApplication cycleId={c.id} />
            ) : (
              <Link
                className="button"
                href={`/sign-in?next=${encodeURIComponent(`/teams/${org}/${cycle}/apply`)}`}
              >
                Start application
              </Link>
            )
          ) : (
            <p className="notice">The deadline for this cycle has passed.</p>
          )}
          <Link className="guide-link" href="/interview-guide">
            Interview Guide
          </Link>
          <div className="contact-block">
            <Mail size={18} />
            <div>
              <strong>Questions or accommodations?</strong>
              <a href={`mailto:${c.org.contact_email}`}>{c.org.contact_email}</a>
            </div>
          </div>
          <p className="small muted">
            We delete application records, including drafts and withdrawn applications, 12 months
            after the team closes the cycle. Contact the team to request earlier deletion.
          </p>
          <p className="small muted">
            This is a fictional development cycle. InterviewFlow is an independent product and is
            not affiliated with Cornell University.
          </p>
        </aside>
      </main>
      <footer className="public-footer">
        <span>InterviewFlow</span>
      </footer>
    </>
  );
}
