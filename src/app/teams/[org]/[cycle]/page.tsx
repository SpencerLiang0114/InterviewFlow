import Link from 'next/link';
import { BookOpen, Mail } from 'lucide-react';
import { publicCycle } from '@/modules/cycles/service';
import { ownCycleApplication } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { StartApplication } from '@/components/start-application';
import { acceptingApplications, cycleDateTime } from '@/lib/domain';

export const metadata = { title: 'Team recruitment' };

export default async function CyclePage({
  params,
}: {
  params: Promise<{ org: string; cycle: string }>;
}) {
  const { org, cycle } = await params;
  const c = await publicCycle(org, cycle);
  const { signedIn, application, workspaceHref } = await ownCycleApplication(c.id, c.org.id);
  const open = acceptingApplications(c);
  const { date, time } = cycleDateTime(c.deadline, c.timezone, 'long');

  return (
    <>
      <PublicHeader />
      <main id="main" className="public-layout">
        <header className="cycle-intro">
          <p className="cycle-edition">{c.title}</p>
          <h1>{c.org.name}</h1>
          {c.org.description && <p className="team-description">{c.org.description}</p>}
        </header>
        <aside className="application-callout" aria-labelledby="deadline-heading">
          <div className="callout-head">
            <span className={open ? 'status-dot open' : 'status-dot'} aria-hidden="true" />
            {open ? 'Applications open' : 'Applications closed'}
          </div>
          <h2 id="deadline-heading">Application deadline</h2>
          <time dateTime={c.deadline}>
            <span>{date}</span>
            <span>{time}</span>
          </time>
          {application ? (
            <Link className="button" href={`/applications/${application.id}`}>
              {application.lifecycle === 'draft'
                ? open
                  ? 'Continue application'
                  : 'View saved draft'
                : 'View submission'}
            </Link>
          ) : workspaceHref ? (
            <Link className="button" href={workspaceHref}>
              Open cycle workspace
            </Link>
          ) : (
            open &&
            (signedIn ? (
              <StartApplication cycleId={c.id} />
            ) : (
              <Link
                className="button"
                href={`/sign-in?next=${encodeURIComponent(`/teams/${org}/${cycle}/apply`)}`}
              >
                Sign in to apply
              </Link>
            ))
          )}
        </aside>
        <div className="team-details">
          {c.eligibility && (
            <section>
              <h2>Who can apply</h2>
              <p>{c.eligibility}</p>
            </section>
          )}
          {c.subteams.length > 0 && (
            <section>
              <h2>Subteams</h2>
              <dl className="subteam-list">
                {c.subteams.map((s) => (
                  <div key={s.id}>
                    <dt>{s.name}</dt>
                    <dd>{s.description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
        <aside className="recruitment-resources" aria-label="Applicant resources">
          <Link className="resource-link" href="/interview-guide">
            <BookOpen size={19} /> Interview Guide
          </Link>
          <div className="contact-block">
            <Mail size={19} />
            <div>
              <h2>Questions or accommodations?</h2>
              <a href={`mailto:${c.org.contact_email}`}>{c.org.contact_email}</a>
            </div>
          </div>
          <details className="retention-note">
            <summary>Application privacy</summary>
            <p>
              We delete application records, including drafts and withdrawals, 12 months after the
              team closes the cycle. Contact the team to request earlier deletion.
            </p>
          </details>
        </aside>
      </main>
      {org === 'fieldwork' && (
        <footer className="public-footer">
          Fieldwork Collective is a fictional pilot team. InterviewFlow is independent of Cornell
          University.
        </footer>
      )}
    </>
  );
}
