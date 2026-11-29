import 'server-only';
import type { MarkdownQuestion } from '@/lib/question-markdown';
import type { CodingPrompt } from '@/modules/coding/model';
import { readSubmission } from '@/modules/coding/judge-service';
import { listCodingQuestions } from '@/modules/coding/service';
import type { staffContext } from '@/modules/reviews/service';
import type { Criterion, ReviewContent } from '@/lib/domain';

type Staff = NonNullable<Awaited<ReturnType<typeof staffContext>>>;

export async function readInterview(
  db: Staff['db'],
  app: { id: string; organization_id: string; cycle_id: string },
  userId: string,
  canManage: boolean,
  stage: string,
) {
  if (stage === 'screening' || (!canManage && stage === 'deliberation')) return null;
  const [rubric, assignments] = await Promise.all([
    db.from('interview_rubrics').select('definition').eq('cycle_id', app.cycle_id).maybeSingle(),
    db
      .from('interview_assignments')
      .select(
        'id,interviewer_id,state,submitted_at,joined_at,spoken_questions,spoken_questions_revision,spoken_notes,spoken_notes_revision,memberships!inner(display_name)',
      )
      .eq('application_id', app.id),
  ]);
  if (rubric.error || assignments.error) throw new Error('Unable to load the interview.');
  const current = assignments.data.find((a) => a.state === 'active' || a.submitted_at);
  const own = current?.interviewer_id === userId && current?.state === 'active';
  if (!canManage && !own) return null;
  const [evaluation, members, assignedQuestions] = await Promise.all([
    current
      ? db
          .from('interview_evaluations')
          .select('revision,content,status,author_name,spoken_questions,spoken_notes')
          .eq('assignment_id', current.id)
          .maybeSingle()
      : { data: null, error: null },
    canManage && !current && (stage === 'deliberation' || stage === 'interview')
      ? db
          .from('memberships')
          .select('user_id,display_name')
          .eq('organization_id', app.organization_id)
          .eq('active', true)
          .order('display_name')
          .order('user_id')
      : { data: [], error: null },
    current
      ? db
          .from('interview_coding_questions')
          .select(
            'title,prompt,input_format,output_format,examples,question_revision,question_id,released_at',
          )
          .eq('assignment_id', current.id)
          .order('added_at')
          .order('question_id')
      : { data: [], error: null },
  ]);
  if (evaluation.error || members.error || assignedQuestions.error)
    throw new Error('Unable to load the interview.');
  const used = new Set(assignments.data.map((a) => a.interviewer_id));
  return {
    canManage,
    own,
    organizationId: app.organization_id,
    cycleId: app.cycle_id,
    assignedQuestions: await Promise.all(
      assignedQuestions.data.map(async (q) => ({
        ...q,
        examples: q.examples as CodingPrompt['examples'],
        submission:
          q.released_at && current ? await readSubmission(db, current.id, q.question_id) : null,
      })),
    ),
    questionBank:
      (own || canManage) && current && !current.submitted_at && stage === 'interview'
        ? await listCodingQuestions(db, app.organization_id)
        : [],
    rubric: rubric.data?.definition as Criterion[] | undefined,
    assignment: current
      ? {
          id: current.id,
          name: current.memberships.display_name,
          submittedAt: current.submitted_at,
          joinedAt: current.joined_at,
          spokenQuestions: (evaluation.data?.status === 'submitted'
            ? evaluation.data.spoken_questions
            : current.spoken_questions) as unknown as MarkdownQuestion[],
          spokenQuestionsRevision: current.spoken_questions_revision,
          spokenNotes: (evaluation.data?.status === 'submitted'
            ? evaluation.data.spoken_notes
            : current.spoken_notes) as Record<string, string>,
          spokenNotesRevision: current.spoken_notes_revision,
        }
      : null,
    evaluation: evaluation.data
      ? { ...evaluation.data, content: evaluation.data.content as unknown as ReviewContent }
      : null,
    eligible: members.data.filter((m) => !used.has(m.user_id)),
  };
}
