import Link from 'next/link';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { ownApplication } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { ApplicationForm } from '@/components/application-form';
import { ApplicationDocument } from '@/components/application-document';
import { Button } from '@/components/ui/button';
import { Denied } from '@/components/states';
import { Withdraw } from '@/components/withdraw';
import { acceptingApplications, formatDate, type Question, type Subteam } from '@/lib/domain';
import { decisionLabel } from '@/modules/decisions/model';
import { z } from 'zod';
export const metadata = { title: 'My application' };

export default async function Application({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return <Denied />;
  const app = await ownApplication(id);
  if (!app) return <Denied />;
  const acceptedSubteam = (app.cycle.subteams as unknown as Subteam[]).find(
    (team) => team.id === app.decision?.accepted_subteam,
  );
  return (
    <>
      <PublicHeader />
      <main id="main" className={app.lifecycle === 'draft' ? 'application-page' : 'receipt-page'}>
        <Link className="back-link" href="/dashboard">
          <ArrowLeft size={15} />
          My applications
        </Link>
        <div className="application-cycle-heading">
          <strong>{app.org?.name}</strong>
          <span className="muted">{app.cycle.title}</span>
          <Link className="guide-link" href="/interview-guide">
            <BookOpen size={16} aria-hidden="true" /> Interview Guide
          </Link>
        </div>
        {app.lifecycle === 'draft' ? (
          <ApplicationForm
            id={id}
            initial={app.draft}
            initialResumeId={app.resume_id}
            revision={app.revision}
            updatedAt={app.updated_at}
            timezone={app.cycle.timezone}
            questions={app.cycle.form_definition as unknown as Question[]}
            subteams={app.cycle.subteams as unknown as Subteam[]}
            email={app.email}
            accepting={acceptingApplications(app.cycle)}
          />
        ) : (
          <>
            <header className="receipt-header">
              {app.lifecycle === 'withdrawn' && <h1>Application withdrawn</h1>}
              {app.decision ? (
                <section className="published-result" aria-label="Decision">
                  <p className="cycle-edition">Decision</p>
                  {app.lifecycle === 'withdrawn' ? (
                    <h2>
                      {decisionLabel(app.decision.outcome)}
                      {acceptedSubteam && ` · ${acceptedSubteam.name}`}
                    </h2>
                  ) : (
                    <h1>
                      {decisionLabel(app.decision.outcome)}
                      {acceptedSubteam && ` · ${acceptedSubteam.name}`}
                    </h1>
                  )}
                  <p className="decision-preview-message">{app.decision.applicant_message}</p>
                </section>
              ) : (
                app.lifecycle !== 'withdrawn' && (
                  <h1>{app.roomId ? 'Your interview is open' : 'Your application is in'}</h1>
                )
              )}
              {app.lifecycle === 'withdrawn' && (
                <p>The team will no longer review this application.</p>
              )}
              {app.roomId && (
                <Button asChild>
                  <Link href={`/applications/${id}/coding`}>Enter interview room</Link>
                </Button>
              )}
              <p className="receipt-reference">
                Submitted {formatDate(app.submitted_at!, app.cycle.timezone)} · Receipt{' '}
                {id.slice(0, 8)}
              </p>
            </header>
            <ApplicationDocument snapshot={app.snapshot!} applicationId={id} heading="h2" />
            {app.lifecycle === 'submitted' && <Withdraw id={id} />}
          </>
        )}
      </main>
    </>
  );
}
