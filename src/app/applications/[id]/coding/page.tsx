import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { z } from 'zod';
import { ApplicantCodeEditor } from '@/components/applicant-code-editor';
import { CodingPromptDetails } from '@/components/coding-prompt';
import { PublicHeader } from '@/components/public-header';
import { Denied } from '@/components/states';
import { latestCodingRun } from '@/modules/coding/judge-service';
import { ownCodingQuestion } from '@/modules/coding/service';
import { requireIdentity } from '@/modules/identity/service';

export default async function CodingWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return <Denied />;
  const { db } = await requireIdentity(`/applications/${id}/coding`);
  const question = await ownCodingQuestion(db, id);
  if (!question) return <Denied message="This coding interview is unavailable." />;
  const latest = await latestCodingRun(db, question.assignment_id);
  return (
    <>
      <PublicHeader />
      <main id="main" className="coding-page">
        <Link className="back-link" href={`/applications/${id}`}>
          <ArrowLeft size={15} /> My application
        </Link>
        <div className="coding-layout">
          <article className="coding-problem">
            <p className="small muted">Interview question · Version {question.question_revision}</p>
            <CodingPromptDetails question={question} titleAs="h1" />
          </article>
          <ApplicantCodeEditor
            key={question.assignment_id}
            assignmentId={question.assignment_id}
            latest={latest}
          />
        </div>
      </main>
    </>
  );
}
