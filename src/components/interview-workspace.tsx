'use client';

import { SpokenQuestions, type NotesController } from '@/components/spoken-questions';
import { useRef, useState, useTransition } from 'react';
import {
  assignInterview,
  completeInterview,
  saveInterview,
  waiveInterview,
} from '@/modules/interviews/actions';
import type { readInterview } from '@/modules/interviews/service';
import { emptyReview, recommendations, type Criterion } from '@/lib/domain';
import { InterviewSubmissions } from '@/components/interview-submissions';
import { CodingPromptDetails } from '@/components/coding-prompt';
import { RoomUpdates } from './room-updates';
import { staffRoomVersion } from '@/modules/coding/room-version';
import { releaseCodingQuestion } from '@/modules/coding/actions';
import { AssignCodingQuestion } from '@/components/assign-coding-question';
import { CloseAssignment } from '@/components/close-assignment';
import { RubricFields } from '@/components/cycle-definitions';
import { ReviewCriterion } from '@/components/review-criterion';
import { Button } from '@/components/ui/button';

type Interview = NonNullable<Awaited<ReturnType<typeof readInterview>>>;

const defaultRubric: Criterion[] = [
  {
    id: 'problem-solving',
    name: 'Problem solving',
    description:
      'Assess how the applicant explains their approach, weighs options, and responds to new information.',
    levels: [
      { value: '1', label: 'Limited', description: 'Needs prompting to explain their approach.' },
      {
        value: '2',
        label: 'Developing',
        description: 'Explains an approach with limited reasoning.',
      },
      {
        value: '3',
        label: 'Clear',
        description: 'Explains a reasoned approach and weighs alternatives.',
      },
      {
        value: '4',
        label: 'Strong',
        description: 'Explains tradeoffs and adapts the approach as new information emerges.',
      },
    ],
  },
];

export function InterviewWorkspace({
  data,
  applicationId,
  stage,
  returnTo,
}: {
  data: Interview;
  applicationId: string;
  stage: string;
  returnTo: string;
}) {
  const { assignment, evaluation, canManage, own } = data;
  const [rubric, setRubric] = useState(defaultRubric);
  const [editingRubric, setEditingRubric] = useState(false);
  const [content, setContent] = useState(evaluation?.content ?? emptyReview);
  const [revision, setRevision] = useState(evaluation?.revision ?? 0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const notesController = useRef<NotesController | null>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError('');
    setNotice('');
    startTransition(async () => {
      const result = await action().catch(() => null);
      if (!result?.ok) {
        setError(result?.error ?? 'The change could not be confirmed. Try again or reload.');
        alert.current?.focus();
      }
    });
  }

  const waived = !assignment && stage === 'decision_ready';

  return (
    <section
      className="screening-management interview-workspace"
      aria-labelledby="interview-heading"
    >
      <h2 id="interview-heading">Interview</h2>
      {waived && <p role="status">Waived</p>}
      {canManage && !assignment && !waived && (
        <form
          aria-label="Assign interview"
          onSubmit={(event) => {
            event.preventDefault();
            const interviewerId = String(new FormData(event.currentTarget).get('interviewer'));
            run(() =>
              assignInterview({
                applicationId,
                interviewerId,
                rubric: data.rubric ? undefined : rubric,
              }),
            );
          }}
        >
          {data.eligible.length ? (
            <>
              <div className="field">
                <label htmlFor="interviewer">Interviewer</label>
                <select id="interviewer" name="interviewer" required defaultValue="">
                  <option value="" disabled>
                    Choose an interviewer
                  </option>
                  {data.eligible.map((m) => (
                    <option value={m.user_id} key={m.user_id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </div>
              {!data.rubric && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    aria-expanded={editingRubric}
                    aria-controls="interview-rubric-fields"
                    onClick={() => setEditingRubric(!editingRubric)}
                  >
                    Edit interview rubric
                  </Button>
                  <div id="interview-rubric-fields" hidden={!editingRubric}>
                    {editingRubric && <RubricFields rubric={rubric} setRubric={setRubric} />}
                  </div>
                  <p className="small muted">
                    The first assignment freezes this rubric for the cycle.
                  </p>
                </>
              )}
              <Button type="submit" disabled={pending}>
                {stage === 'interview' ? 'Assign replacement' : 'Assign interviewer'}
              </Button>
            </>
          ) : (
            <p className="muted">No eligible interviewers are available.</p>
          )}
        </form>
      )}
      {canManage && !assignment && stage === 'deliberation' && (
        <div className="cycle-actions">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => waiveInterview(applicationId))}
          >
            Skip interview and mark ready
          </Button>
        </div>
      )}
      {assignment && (
        <>
          <p>
            {assignment.name} ·{' '}
            {assignment.submittedAt ? 'Evaluation submitted' : 'Evaluation pending'}
          </p>
          {!assignment.submittedAt && stage === 'interview' && (
            <>
              <RoomUpdates
                staff
                applicationId={applicationId}
                version={staffRoomVersion(
                  assignment.id,
                  assignment.joinedAt,
                  data.assignedQuestions,
                )}
              />
              <p aria-live="polite">
                {assignment.joinedAt
                  ? 'Applicant has joined the room'
                  : 'Waiting for applicant to join'}
              </p>
            </>
          )}
          <SpokenQuestions
            key={assignment.id}
            applicationId={applicationId}
            assignmentId={assignment.id}
            initial={assignment.spokenQuestions}
            initialRevision={assignment.spokenQuestionsRevision}
            initialNotes={assignment.spokenNotes}
            initialNotesRevision={assignment.spokenNotesRevision}
            controllerRef={notesController}
            disabled={pending}
            editable={own && !assignment.submittedAt && stage === 'interview'}
          />
          {data.assignedQuestions.map((q) => (
            <section key={q.question_id} aria-label={q.title} className="room-question">
              <details className="coding-assignment">
                <summary>
                  {q.title} · v{q.question_revision}
                </summary>
                <CodingPromptDetails question={q} />
              </details>
              {q.released_at ? (
                <>
                  <p className="small muted">Released to applicant</p>
                  <InterviewSubmissions
                    assignmentId={assignment.id}
                    questionId={q.question_id}
                    initial={q.submission}
                  />
                </>
              ) : (
                !assignment.submittedAt &&
                stage === 'interview' && (
                  <Button
                    disabled={pending}
                    type="button"
                    onClick={() => run(() => releaseCodingQuestion(assignment.id, q.question_id))}
                  >
                    Release question
                  </Button>
                )
              )}
            </section>
          ))}
          {(own || canManage) && !assignment.submittedAt && stage === 'interview' && (
            <AssignCodingQuestion
              key={assignment.id}
              assignmentId={assignment.id}
              organizationId={data.organizationId}
              cycleId={data.cycleId}
              bank={data.questionBank.filter(
                (q) => !data.assignedQuestions.some((assigned) => assigned.question_id === q.id),
              )}
            />
          )}
          {canManage && !assignment.submittedAt && (
            <CloseAssignment
              kind="interview"
              action="revoke"
              assignmentId={assignment.id}
              reviewerName={assignment.name}
              disabled={pending}
            />
          )}
          {own && !assignment.submittedAt && data.rubric && (
            <>
              <form
                aria-label="Interview evaluation"
                onSubmit={(event) => {
                  event.preventDefault();
                  const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
                  const submit = button?.value === 'submit';
                  run(async () => {
                    const notesRevision = await notesController.current?.flush();
                    const result = await saveInterview(
                      applicationId,
                      assignment.id,
                      revision,
                      content,
                      submit,
                      notesRevision,
                    );
                    if (result.ok) {
                      setRevision(result.revision);
                      setNotice(submit ? 'Evaluation submitted.' : 'Draft saved.');
                    }
                    return result;
                  });
                }}
              >
                {data.rubric.map((criterion, index) => (
                  <div key={criterion.id}>
                    <ReviewCriterion
                      idPrefix="interview-"
                      criterion={criterion}
                      index={index}
                      required
                      value={content.criteria[criterion.id]}
                      onChange={(value) =>
                        setContent({
                          ...content,
                          criteria: { ...content.criteria, [criterion.id]: value },
                        })
                      }
                    />
                    <details>
                      <summary>Assessment guide for {criterion.name}</summary>
                      <p>{criterion.description}</p>
                      <dl>
                        {criterion.levels.map((level) => (
                          <div key={level.value}>
                            <dt>{level.label}</dt>
                            <dd>{level.description}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  </div>
                ))}
                <div className="field">
                  <label htmlFor="interview-recommendation">Interview recommendation</label>
                  <select
                    id="interview-recommendation"
                    name="recommendation"
                    required
                    value={content.recommendation}
                    onChange={(event) =>
                      setContent({
                        ...content,
                        recommendation: event.target.value as typeof content.recommendation,
                      })
                    }
                  >
                    <option value="">Choose a recommendation</option>
                    {Object.entries(recommendations).map(([value, label]) => (
                      <option value={value} key={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="small muted">
                  Submitted evaluations are locked and visible to cycle leads.
                </p>
                <div className="cycle-actions">
                  <Button
                    type="submit"
                    value="draft"
                    formNoValidate
                    variant="outline"
                    disabled={pending}
                  >
                    Save interview draft
                  </Button>
                  <Button type="submit" value="submit" disabled={pending}>
                    Submit interview evaluation
                  </Button>
                </div>
              </form>
              <CloseAssignment
                kind="interview"
                action="recuse"
                assignmentId={assignment.id}
                returnTo={returnTo}
                disabled={pending}
              />
            </>
          )}
          {evaluation?.status === 'submitted' && (
            <article className="peer-review">
              <h3>Submitted evaluation</h3>
              <p>
                {evaluation.author_name} · {recommendations[evaluation.content.recommendation]}
              </p>
              {data.rubric?.map((criterion) => {
                const assessment = evaluation.content.criteria[criterion.id];
                return (
                  <section key={criterion.id}>
                    <h4>{criterion.name}</h4>
                    <p>
                      {assessment.level === 'not_enough_evidence'
                        ? 'Not enough evidence'
                        : criterion.levels.find((level) => level.value === assessment.level)?.label}
                    </p>
                    {assessment.note && <p>{assessment.note}</p>}
                  </section>
                );
              })}
            </article>
          )}
          {canManage && assignment.submittedAt && stage === 'interview' && (
            <Button
              type="button"
              disabled={pending}
              onClick={() => run(() => completeInterview(applicationId))}
            >
              Mark decision-ready
            </Button>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      <p ref={alert} role="alert" tabIndex={-1} className="error-text interview-error">
        {error}
      </p>
      {/Revision conflict/.test(error) && (
        <Button type="button" variant="outline" onClick={() => window.location.reload()}>
          Reload application
        </Button>
      )}
    </section>
  );
}
