import 'server-only';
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
      .select('id,interviewer_id,state,submitted_at,memberships!inner(display_name)')
      .eq('application_id', app.id),
  ]);
  if (rubric.error || assignments.error) throw new Error('Unable to load the interview.');
  const current = assignments.data.find((a) => a.state === 'active' || a.submitted_at);
  const own = current?.interviewer_id === userId && current?.state === 'active';
  if (!canManage && !own) return null;
  const [evaluation, members, assignedQuestion] = await Promise.all([
    current
      ? db
          .from('interview_evaluations')
          .select('revision,content,status,author_name')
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
          .select('title,prompt,input_format,output_format,examples,question_revision')
          .eq('assignment_id', current.id)
          .maybeSingle()
      : { data: null, error: null },
  ]);
  if (evaluation.error || members.error || assignedQuestion.error)
    throw new Error('Unable to load the interview.');
  const used = new Set(assignments.data.map((a) => a.interviewer_id));
  return {
    canManage,
    own,
    organizationId: app.organization_id,
    cycleId: app.cycle_id,
    submission: current && assignedQuestion.data ? await readSubmission(db, current.id) : null,
    assignedQuestion: assignedQuestion.data
      ? {
          ...assignedQuestion.data,
          examples: assignedQuestion.data.examples as CodingPrompt['examples'],
        }
      : null,
    questionBank:
      own && !current?.submitted_at && !assignedQuestion.data && stage === 'interview'
        ? await listCodingQuestions(db, app.organization_id)
        : [],
    rubric: rubric.data?.definition as Criterion[] | undefined,
    assignment: current
      ? {
          id: current.id,
          name: current.memberships.display_name,
          submittedAt: current.submitted_at,
        }
      : null,
    evaluation: evaluation.data
      ? { ...evaluation.data, content: evaluation.data.content as unknown as ReviewContent }
      : null,
    eligible: members.data.filter((m) => !used.has(m.user_id)),
  };
}
