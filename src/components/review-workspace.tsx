'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  Check,
  MessageSquare,
  ClipboardCheck,
  FileText,
} from 'lucide-react';
import type { reviewWorkspace } from '@/modules/reviews/service';
import {
  emptyReview,
  formatDate,
  recommendations,
  validateReview,
  type ReviewContent,
  type Subteam,
} from '@/lib/domain';
import { reviewHref, staffHref, stageLabel } from '@/lib/queue';
import { saveReview, loadReviewDraft } from '@/modules/reviews/actions';
import { useAutosave } from '@/hooks/use-autosave';
import { SaveStatus, Conflict } from '@/components/save-status';
import { ReviewCriterion } from '@/components/review-criterion';
import { ApplicationDocument } from '@/components/application-document';
import { CloseAssignment } from '@/components/close-assignment';
import { InterviewWorkspace } from '@/components/interview-workspace';
import { DraftDecision } from '@/components/draft-decision';
import { DiscussionThread } from '@/components/discussion-thread';
import { ScreeningAssignments } from '@/components/screening-assignments';
import { Button } from '@/components/ui/button';
type Workspace = NonNullable<Awaited<ReturnType<typeof reviewWorkspace>>>;
export function ReviewWorkspace({
  data,
  returnTo,
  activity,
}: {
  data: Workspace;
  returnTo: string;
  activity: ReactNode;
}) {
  const router = useRouter();
  const [content, setContent] = useState<ReviewContent>(data.own?.content ?? emptyReview);
  const [tab, setTab] = useState('application');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [copy, setCopy] = useState('');
  const locked = data.own?.status === 'submitted';
  const canReview = !!data.assignmentId;
  const { timezone } = data.cycle;
  const saver = useAutosave(
    content,
    data.own?.revision ?? 0,
    (r, v) => saveReview(data.assignmentId!, r, v),
    data.own?.updated_at,
  );
  const { queue, myReviews: isMyQueue } = data;
  const missing = Math.max(0, queue.row.required - (data.screening?.length ?? 0));
  const { previousId, nextId, nextReviewId } = queue;
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = rail.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (list && current && current.offsetTop + current.offsetHeight > list.clientHeight) {
      list.scrollTop = current.offsetTop - list.clientHeight / 2;
    }
  }, [data.application.id]);

  const navigate = async (id: string | null) => {
    if (!id || busy) return;
    if (canReview && !locked && !(await saver.flush())) return;
    router.push(reviewHref(id, data.org.id, data.cycle.id, returnTo));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        target.closest('input,textarea,select,button,a,[contenteditable="true"]')
      )
        return;
      if (e.key === '[' && previousId) {
        e.preventDefault();
        void navigate(previousId);
      }
      if (e.key === ']' && nextId) {
        e.preventDefault();
        void navigate(nextId);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const change = (v: ReviewContent) => {
    setContent(v);
    saver.change(v);
  };
  const manageScreening = data.screening && !data.unlockedAt && queue.row.stage === 'screening';
  const recordLinks = (
    <nav className="record-index" aria-label="Application sections">
      <h2>In this application</h2>
      <a href="#application-answers">Responses</a>
      {manageScreening && <a href="#manage-screening">Screening assignments</a>}
      {data.interview && <a href="#interview-heading">Interview</a>}
      {data.decision !== undefined && <a href="#decision">Draft decision</a>}
      <a className="discussion-shortcut" href="#application-discussion">
        Discussion
      </a>
      <a href="#application-activity">Application activity</a>
    </nav>
  );
  const evaluation = (
    <section className="evaluation-panel" aria-label="My review">
      <div className="evaluation-heading">
        <div className="panel-heading">
          <ClipboardCheck size={18} />
          <h2>{locked ? 'Submitted review' : 'Independent review'}</h2>
        </div>
      </div>
      {canReview ? (
        <>
          {locked ? (
            <div className="locked-review">
              <LockKeyhole size={16} />
              <span>
                Submitted {formatDate(data.own!.submitted_at!, timezone)}
                <br />
                by {data.own!.author_name}
              </span>
            </div>
          ) : (
            <SaveStatus state={saver.state} timezone={timezone} retry={() => void saver.flush()} />
          )}
          <form
            id="review-form"
            onBlur={() => {
              if (!locked) void saver.flush();
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              const invalid = validateReview(content, data.rubric);
              setErrors(invalid);
              if (invalid.length) return;
              setBusy(true);
              if (!(await saver.flush())) {
                setBusy(false);
                return;
              }
              try {
                const result = await saveReview(
                  data.assignmentId!,
                  saver.revision(),
                  content,
                  true,
                );
                if (!result.ok) {
                  setErrors([result.error]);
                  return;
                }
                if (nextReviewId)
                  router.push(reviewHref(nextReviewId, data.org.id, data.cycle.id, returnTo));
                else router.refresh();
              } catch {
                setErrors([
                  'Submission was not confirmed. Your review remains open; retry to check its status.',
                ]);
              } finally {
                setBusy(false);
              }
            }}
          >
            {saver.state.kind === 'conflict' && (
              <Conflict
                unsaved={JSON.stringify(content, null, 2)}
                onReload={async () => {
                  const r = await loadReviewDraft(data.assignmentId!);
                  if (r.ok) {
                    setCopy(JSON.stringify(content, null, 2));
                    const v = r.data.content as unknown as ReviewContent;
                    saver.reset(v, r.data.revision, r.data.updated_at);
                    setContent(v);
                  } else setErrors([r.error]);
                }}
              />
            )}
            {copy && (
              <details>
                <summary>Previous unsaved review</summary>
                <textarea aria-label="Previous unsaved review" readOnly value={copy} />
              </details>
            )}
            {errors.length > 0 && (
              <div className="error-summary" role="alert">
                <strong>Before you submit</strong>
                <ul>
                  {errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            <fieldset disabled={busy || locked} className="plain-fieldset">
              {data.rubric.map((c, i) => (
                <ReviewCriterion
                  key={c.id}
                  criterion={c}
                  index={i}
                  value={content.criteria[c.id]}
                  onChange={(value) =>
                    change({ ...content, criteria: { ...content.criteria, [c.id]: value } })
                  }
                />
              ))}
              <div className="recommendation">
                <label htmlFor="recommendation">Overall recommendation</label>
                <select
                  id="recommendation"
                  value={content.recommendation}
                  onChange={(e) =>
                    change({
                      ...content,
                      recommendation: e.target.value as ReviewContent['recommendation'],
                    })
                  }
                >
                  <option value="">Choose a recommendation</option>
                  {Object.entries(recommendations).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </fieldset>
          </form>
          {!locked && (
            <div className="review-footer">
              <div className="review-actions">
                <Button
                  form="review-form"
                  type="submit"
                  className="review-submit-button"
                  disabled={busy || saver.state.kind === 'conflict'}
                >
                  {busy ? 'Submitting…' : 'Submit'}
                  <Check size={16} />
                </Button>
                <CloseAssignment
                  assignmentId={data.assignmentId!}
                  action="recuse"
                  returnTo={returnTo}
                  disabled={busy}
                />
              </div>
              {saver.state.kind === 'error' && (
                <p role="alert" className="error-text">
                  {saver.state.message}
                </p>
              )}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
  const discussion = (
    <section className="discussion-panel" id="application-discussion" aria-label="Discussion">
      <div className="panel-heading">
        <MessageSquare size={18} />
        <h2>Submitted screening reviews</h2>
      </div>
      {data.peers.length ? (
        <div className="peer-grid">
          {data.peers.map((peer) => (
            <article className="peer-review" key={peer.id}>
              <div className="peer-heading">
                <span className="avatar">
                  {peer.author_name
                    ?.split(' ')
                    .map((w) => w[0])
                    .join('')}
                </span>
                <div>
                  <strong>{peer.author_name}</strong>
                  <p className="small muted">{formatDate(peer.submitted_at!, timezone)}</p>
                </div>
              </div>
              <span className="badge green">{recommendations[peer.content.recommendation]}</span>
              {data.rubric.map((c) => (
                <section key={c.id}>
                  <h3>{c.name}</h3>
                  <p className="assessment-label">
                    {peer.content.criteria[c.id]?.level === 'not_enough_evidence'
                      ? 'Not enough evidence'
                      : c.levels.find((l) => l.value === peer.content.criteria[c.id]?.level)?.label}
                  </p>
                  <p>{peer.content.criteria[c.id]?.note}</p>
                </section>
              ))}
            </article>
          ))}
        </div>
      ) : (
        <p className="muted">No submitted reviews yet.</p>
      )}
      <DiscussionThread
        applicationId={data.application.id}
        posts={data.discussionPosts}
        timezone={timezone}
      />
    </section>
  );
  return (
    <div className="focus-workspace">
      <header className="focus-topbar">
        <button
          className="back-link"
          onClick={async () => {
            if (canReview && !locked && !(await saver.flush())) return;
            router.push(returnTo);
          }}
        >
          <ArrowLeft size={17} />
          <span>Back to {isMyQueue ? 'my reviews' : 'applications'}</span>
        </button>
        <div className="focus-cycle">
          <strong>{data.org.name}</strong>
          <span>{data.cycle.title}</span>
        </div>
        <div className="queue-navigation">
          <span>
            {queue.position} of {queue.total}
          </span>
          <button
            className="icon-button"
            disabled={!previousId || busy}
            aria-label="Previous applicant"
            title="Previous applicant ["
            onClick={() => void navigate(previousId)}
          >
            <ChevronLeft size={19} />
          </button>
          <button
            className="icon-button"
            disabled={!nextId || busy}
            aria-label="Next applicant"
            title="Next applicant ]"
            onClick={() => void navigate(nextId)}
          >
            <ChevronRight size={19} />
          </button>
        </div>
      </header>
      <section className="mobile-review-controls" aria-label="Queue and save status">
        <label>
          Application queue
          <select value={data.application.id} onChange={(e) => void navigate(e.target.value)}>
            {queue.rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.myCompleted ? ' · Submitted' : ''}
              </option>
            ))}
          </select>
        </label>
        {canReview && !locked && (
          <SaveStatus state={saver.state} timezone={timezone} retry={() => void saver.flush()} />
        )}
      </section>
      <nav className="focus-tabs" aria-label="Review sections">
        {[
          { id: 'application', label: 'Application', icon: FileText },
          ...(canReview ? [{ id: 'review', label: 'My review', icon: ClipboardCheck }] : []),
          { id: 'discussion', label: 'Discussion', icon: MessageSquare },
        ].map((t) => (
          <button
            key={t.id}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            <t.icon size={16} />
            {t.label}
          </button>
        ))}
      </nav>
      <main
        id="main"
        tabIndex={-1}
        className={`focus-grid tab-${tab} ${canReview ? 'with-evaluation' : 'with-index'}`}
      >
        {tab !== 'application' && (
          <h1 className="mobile-section-title sr-only">
            {tab === 'review' ? 'Review' : 'Discussion'} for{' '}
            {data.application.snapshot.preferred_name}
          </h1>
        )}
        <aside className="assignment-rail" aria-label="Application queue">
          <div className="rail-heading">
            <h2>{isMyQueue ? 'My queue' : 'Applications'}</h2>
            <p>
              {isMyQueue
                ? `Work submitted for ${queue.myCompleted} of ${queue.myAssigned} applications`
                : `${queue.row.completed} of ${queue.row.required} screening reviews submitted`}
            </p>
          </div>
          <div className="rail-list" ref={rail}>
            {queue.rows.map((r) => (
              <button
                key={r.id}
                className={r.id === data.application.id ? 'selected' : ''}
                aria-current={r.id === data.application.id ? 'page' : undefined}
                onClick={() => void navigate(r.id)}
              >
                <span className="queue-name">
                  {r.name}
                  {r.myCompleted && <Check size={14} />}
                </span>
                <span className="queue-meta">
                  {data.application.snapshot.subteams.find((s) => s.id === r.preference)?.name ??
                    r.preference}
                  {isMyQueue && <span>{r.myCompleted ? 'Submitted' : 'To do'}</span>}
                </span>
              </button>
            ))}
          </div>
          <Link className="small muted rail-home" href="/dashboard">
            My account
          </Link>
        </aside>
        <div className="reading-column">
          <div className="document-topline">
            <span className="badge subtle">
              {stageLabel(queue.row.stage, queue.row.decisionStatus === 'published')}
            </span>
            <span>Submitted {formatDate(data.application.submittedAt, timezone)}</span>
          </div>
          <ApplicationDocument
            snapshot={data.application.snapshot}
            applicationId={data.application.id}
          >
            {recordLinks}
          </ApplicationDocument>
          {manageScreening && data.screening && (
            <section className="screening-management" aria-labelledby="manage-screening">
              <h2 id="manage-screening">Manage screening assignments</h2>
              <p role="status">
                {missing} open screening {missing === 1 ? 'slot' : 'slots'}
              </p>
              {data.screening.length > 0 && (
                <ul>
                  {data.screening.map(({ id, name, completed }) => (
                    <li key={id}>
                      <span>{name}</span>
                      {completed ? (
                        <span className="small muted">Submitted</span>
                      ) : (
                        <CloseAssignment
                          assignmentId={id}
                          action="revoke"
                          reviewerName={name}
                          disabled={busy}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {missing > 0 && (
                <ScreeningAssignments
                  orgId={data.org.id}
                  cycleId={data.cycle.id}
                  applicationId={data.application.id}
                />
              )}
            </section>
          )}
          {data.interview && (
            <InterviewWorkspace
              key={data.interview.assignment?.id ?? data.application.id}
              data={data.interview}
              applicationId={data.application.id}
              stage={queue.row.stage}
              returnTo={returnTo}
            />
          )}
          {data.decision !== undefined && (
            <DraftDecision
              applicationId={data.application.id}
              draft={data.decision}
              published={queue.row.decisionStatus === 'published'}
              subteams={data.cycle.subteams as unknown as Subteam[]}
              previewHref={
                staffHref('/workspace/decisions', {
                  org: data.org.id,
                  cycle: data.cycle.id,
                }) +
                (data.decision || queue.row.stage === 'decision_ready'
                  ? '#decision-' + data.application.id
                  : '')
              }
            />
          )}
          {activity}
          <div className="discussion-column">{discussion}</div>
        </div>
        {canReview ? (
          <div className="evaluation-column">{evaluation}</div>
        ) : (
          <div className="record-rail">{recordLinks}</div>
        )}
      </main>
    </div>
  );
}
