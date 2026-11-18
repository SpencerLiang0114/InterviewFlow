import Link from 'next/link';
import { CheckCircle2, ArrowLeft } from 'lucide-react';
import { ownApplication } from '@/modules/applications/service';
import { PublicHeader } from '@/components/public-header';
import { ApplicationForm } from '@/components/application-form';
import { ApplicationDocument } from '@/components/application-document';
import { Button } from '@/components/ui/button';
import { Denied } from '@/components/states';
import { Withdraw } from '@/components/withdraw';
import { formatDate, type Question, type Subteam } from '@/lib/domain';
import { decisionLabel } from '@/modules/decisions/model';
import { z } from 'zod';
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
        </div>
        {app.lifecycle === 'draft' ? (
          <ApplicationForm
            id={id}
            initial={app.draft}
            initialResumeId={app.resume_id}
            revision={app.revision}
            updatedAt={app.updated_at}
            questions={app.cycle.form_definition as unknown as Question[]}
            subteams={app.cycle.subteams as unknown as Subteam[]}
            email={app.email}
          />
        ) : (
          <>
            <div className={`receipt-banner ${app.lifecycle === 'withdrawn' ? 'withdrawn' : ''}`}>
              <CheckCircle2 size={24} />
              <div>
                <h1>
                  {app.lifecycle === 'withdrawn'
                    ? 'Application withdrawn'
                    : 'Your application is in'}
                </h1>
                {app.lifecycle === 'withdrawn' && (
                  <p>The team will no longer review this application.</p>
                )}
                <p className="small">
                  Submitted {formatDate(app.submitted_at!, app.cycle.timezone)} · Receipt{' '}
                  {id.slice(0, 8)}
                </p>
              </div>
            </div>
            {app.codingQuestion && (
              <section className="cycle-section" aria-labelledby="coding-heading">
                <h2 id="coding-heading">Coding interview</h2>
                <p>
                  {app.codingQuestion.title} · Version {app.codingQuestion.question_revision}
                </p>
                <Button asChild className="mt-3">
                  <Link href={`/applications/${id}/coding`}>Open coding workspace</Link>
                </Button>
              </section>
            )}
            {app.decision && (
              <section className="cycle-section published-result" aria-labelledby="decision-result">
                <h2 id="decision-result">Decision</h2>
                <p>
                  <strong>{decisionLabel(app.decision.outcome)}</strong>
                  {acceptedSubteam && ` · ${acceptedSubteam.name}`}
                </p>
                <p className="decision-preview-message">{app.decision.applicant_message}</p>
              </section>
            )}
            <ApplicationDocument snapshot={app.snapshot!} applicationId={id} />
            {app.lifecycle === 'submitted' && <Withdraw id={id} />}
          </>
        )}
      </main>
    </>
  );
}
