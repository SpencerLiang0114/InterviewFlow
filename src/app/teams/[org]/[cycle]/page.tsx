import Link from 'next/link';
import { ArrowUpRight, CalendarDays, Check, Mail, Sprout } from 'lucide-react';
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
            <div>
              <span className="badge subtle">Fictional pilot team</span>
              <p className="muted small">Student-led. Built together.</p>
            </div>
          </div>
          <h1>{c.org.name}</h1>
          <p className="lede">
            Make something useful.
            <br />
            Learn with people who care.
          </p>
          <p className="story-intro">{c.org.description}</p>
          <section>
            <h2>There’s more than one way to contribute</h2>
            <p className="muted">
              Choose up to three subteams in order of preference. Curiosity is a good starting
              point.
            </p>
            <div className="subteam-list">
              {c.subteams.map((s) => (
                <div key={s.id}>
                  <h3>
                    {s.name}
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </h3>
                  <p>{s.description}</p>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2>Bring your experience, whatever it looks like</h2>
            <p>{c.eligibility}</p>
            <p className="muted">
              Tell us about schoolwork, hobbies, personal projects, and the people you’ve worked
              with. We’re interested in how you think and learn.
            </p>
          </section>
          <section className="process-section">
            <h2>What happens after you apply</h2>
            <ol>
              <li>
                <strong>A copy for you</strong>
                <span>Your submitted answers and receipt stay in your portal.</span>
              </li>
              <li>
                <strong>Two independent perspectives</strong>
                <span>Reviewers read your application separately before discussing it.</span>
              </li>
              <li>
                <strong>Deliberate updates</strong>
                <span>Only updates deliberately published by the team appear in your portal.</span>
              </li>
            </ol>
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
              <span className="small muted">{c.timezone}</span>
            </div>
          </div>
          <ul className="check-list">
            <li>
              <Check size={16} />
              Save your progress as you go
            </li>
            <li>
              <Check size={16} />
              Review everything before submitting
            </li>
            <li>
              <Check size={16} />
              No previous team experience needed
            </li>
          </ul>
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
          <div className="contact-block">
            <Mail size={18} />
            <div>
              <strong>Questions or accommodations?</strong>
              <a href={`mailto:${c.org.contact_email}`}>{c.org.contact_email}</a>
            </div>
          </div>
          <p className="small muted">
            This is a fictional development cycle. InterviewFlow is an independent product and is
            not affiliated with Cornell University.
          </p>
        </aside>
      </main>
      <footer className="public-footer">
        Thoughtful applications. Independent perspectives.<span>InterviewFlow</span>
      </footer>
    </>
  );
}
