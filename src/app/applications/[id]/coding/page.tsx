import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { z } from 'zod';
import { ApplicantCodeEditor } from '@/components/applicant-code-editor';
import { CodingPromptDetails } from '@/components/coding-prompt';
import { PublicHeader } from '@/components/public-header';
import { RoomUpdates } from '@/components/room-updates';
import { Denied } from '@/components/states';
import { languageOptions } from '@/modules/coding/languages';
import { readEditorHistory } from '@/modules/coding/judge-service';
import { ownCodingQuestions } from '@/modules/coding/service';
import { applicantRoomVersion } from '@/modules/coding/room-version';
import { requireIdentity } from '@/modules/identity/service';

export default async function CodingWorkspace({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ question?: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return <Denied />;
  const path = `/applications/${id}/coding`;
  const { db, user } = await requireIdentity(path);
  const [room, questions, query] = await Promise.all([
    db.rpc('own_interview_room', { p_application_id: id }),
    ownCodingQuestions(db, id),
    searchParams,
  ]);
  if (room.error) throw new Error('Unable to load your interview.');
  if (!room.data) return <Denied message="This coding interview is unavailable." />;
  const q = questions.find((item) => item.question_id === query.question) ?? questions[0];
  const { latest, otherSources } = q
    ? await readEditorHistory(db, q.assignment_id, q.question_id, languageOptions(q))
    : { latest: null, otherSources: {} };
  return (
    <>
      <PublicHeader />
      <main id="main" className="coding-page">
        <Link className="back-link" href={`/applications/${id}`}>
          <ArrowLeft size={15} /> My application
        </Link>
        <RoomUpdates
          key={room.data}
          applicationId={id}
          version={applicantRoomVersion(room.data, questions)}
        />
        {!q ? (
          <section className="cycle-section">
            <h1>Interview room</h1>
            <p role="status">Waiting for your interviewer to release a question.</p>
          </section>
        ) : (
          <>
            {questions.length > 1 && (
              <nav aria-label="Released questions" className="room-tabs">
                {questions.map((item) => (
                  <Link
                    key={item.question_id}
                    href={`${path}?question=${item.question_id}`}
                    aria-current={item === q ? 'page' : undefined}
                  >
                    {item.title}
                  </Link>
                ))}
              </nav>
            )}
            <div className="coding-layout">
              <article className="coding-problem">
                <p className="small muted">Interview question · Version {q.question_revision}</p>
                <CodingPromptDetails question={q} titleAs="h1" />
              </article>
              <ApplicantCodeEditor
                key={q.assignment_id + q.question_id}
                userId={user.id}
                question={q}
                latest={latest}
                otherSources={otherSources}
              />
            </div>
          </>
        )}
      </main>
    </>
  );
}
