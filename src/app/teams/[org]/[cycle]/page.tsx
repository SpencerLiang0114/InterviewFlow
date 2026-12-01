import Link from 'next/link';
import { CalendarDays, Mail, Sprout } from 'lucide-react';
import { publicCycle } from '@/modules/cycles/service';
import { ownCycleApplication } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { StartApplication } from '@/components/start-application';
import { acceptingApplications, formatDate } from '@/lib/domain';
export default async function CyclePage({
  params,
}: {
  params: Promise<{ org: string; cycle: string }>;
}) {
  const { org, cycle } = await params;
  const c = await publicCycle(org, cycle);
  const {
    signedIn,
    application: existing,
    workspaceHref,
  } = await ownCycleApplication(c.id, c.org.id);
  const open = acceptingApplications(c);
  return (
    <>
      <PublicHeader />
      <main id="main" className="public-layout">
        <div className="public-story">
          <header className="cycle-intro">
            <div className="team-identity">
              <span className="team-symbol">
                <Sprout size={26} />
              </span>
              <span className="badge subtle">Fictional pilot team</span>
            </div>
            <h1>{c.org.name}</h1>
            {c.org.description && <p>{c.org.description}</p>}
            {c.eligibility && (
              <section>
                <h2>Who can apply</h2>
                <p>{c.eligibility}</p>
              </section>
            )}
          </header>
          <section>
            <div className="subteam-list">
              {c.subteams.map((s) => (
                <div key={s.id}>
                  <h2 className="subteam-name">{s.name}</h2>
                  {s.description && <p>{s.description}</p>}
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
              {existing.lifecycle === 'draft'
                ? open
                  ? 'Continue application'
                  : 'View saved draft'
                : 'View submission'}
            </Link>
          ) : workspaceHref ? (
            <Link className="button" href={workspaceHref}>
              Open cycle workspace
            </Link>
          ) : open ? (
            signedIn ? (
              <StartApplication cycleId={c.id} />
            ) : (
              <Link
                className="button"
                href={`/sign-in?next=${encodeURIComponent(`/teams/${org}/${cycle}/apply`)}`}
              >
                Sign in to apply
              </Link>
            )
          ) : null}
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
