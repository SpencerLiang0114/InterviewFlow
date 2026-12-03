'use client';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, LockKeyhole } from 'lucide-react';
import {
  applicationSchema,
  type ApplicationDraft,
  type Question,
  type Subteam,
} from '@/lib/domain';
import {
  saveApplication,
  submitApplication,
  loadApplicationDraft,
} from '@/modules/applications/actions';
import { useAutosave } from '@/hooks/use-autosave';
import { SaveStatus, Conflict } from '@/components/save-status';
import { ApplicationDocument } from '@/components/application-document';
import { ApplicationResume } from '@/components/application-resume';
import { MarkdownPrompt, MarkdownLabel } from '@/components/markdown-prompt';
import { Button } from '@/components/ui/button';
const steps = ['About you', 'Interests', 'Application answers', 'Review and submit'];
export function ApplicationForm({
  id,
  initial,
  initialResumeId = null,
  revision,
  updatedAt,
  timezone,
  questions,
  subteams,
  email,
  accepting = true,
}: {
  id: string | null;
  initial: ApplicationDraft;
  initialResumeId?: string | null;
  revision: number;
  updatedAt: string;
  timezone: string;
  questions: Question[];
  subteams: Subteam[];
  email: string;
  accepting?: boolean;
}) {
  const [step, setStep] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (step !== previousStep.current) headingRef.current?.focus();
    previousStep.current = step;
  }, [step]);
  const [busy, setBusy] = useState(false);
  const [resumePending, setResumePending] = useState(false);
  const [resumeId, setResumeId] = useState(initialResumeId);
  const [error, setError] = useState('');
  const [copy, setCopy] = useState('');
  const errorSummary = useRef<HTMLDivElement>(null);
  const StepHeading = id ? 'h1' : 'h4';
  const router = useRouter();
  const schema = applicationSchema(questions, subteams);
  const {
    register,
    watch,
    getValues,
    setValue,
    reset,
    handleSubmit,
    formState: { errors },
  } = useForm<ApplicationDraft>({
    defaultValues: initial,
    resolver: zodResolver(schema),
    shouldFocusError: false,
  });
  const saver = useAutosave(initial, revision, (r, v) => saveApplication(id!, r, v), updatedAt);
  const { change } = saver;
  useEffect(() => {
    if (!id) return;
    const subscription = watch((v) => change(v as ApplicationDraft));
    return () => subscription.unsubscribe();
  }, [id, watch, change]);
  const data = watch();
  const errorList = schema.safeParse(data);
  const shownErrors =
    Object.keys(errors).length && !errorList.success ? errorList.error.issues : [];
  const goToField = (path: string) => {
    setStep(path.startsWith('answers') ? 2 : path === 'preferences' ? 1 : 0);
    setTimeout(() => document.getElementById(path)?.focus(), 0);
  };
  return (
    <div className="application-form-layout">
      <nav className="form-stepper" aria-label="Application steps">
        {steps.map((label, i) => (
          <button
            key={label}
            type="button"
            disabled={resumePending}
            onClick={() => setStep(i)}
            aria-current={step === i ? 'step' : undefined}
          >
            <span>{i + 1}</span>
            {!accepting && i === 3 ? 'Review draft' : label}
          </button>
        ))}
        <div className="stepper-note">
          <LockKeyhole size={16} />
          <p>{id ? 'Your draft is private until you submit.' : 'Preview answers are temporary.'}</p>
        </div>
      </nav>
      <div className="form-body">
        {!accepting && (
          <p className="notice">Submissions are closed. Your saved draft is still private.</p>
        )}
        <div className="form-topline">
          <span className="muted small">Step {step + 1} of 4</span>
          {id && (
            <SaveStatus state={saver.state} timezone={timezone} retry={() => void saver.flush()} />
          )}
        </div>
        {id && saver.state.kind === 'conflict' && (
          <Conflict
            unsaved={JSON.stringify(getValues(), null, 2)}
            onReload={async () => {
              const result = await loadApplicationDraft(id);
              if (result.ok) {
                setCopy(JSON.stringify(getValues(), null, 2));
                const d = result.data.draft as unknown as ApplicationDraft;
                saver.reset(d, result.data.revision, result.data.updated_at);
                reset(d);
                setResumeId(result.data.resume_id);
              } else setError(result.error);
            }}
          />
        )}
        {copy && (
          <details className="notice">
            <summary>Your previous unsaved text</summary>
            <textarea aria-label="Previous unsaved application" readOnly value={copy} rows={8} />
          </details>
        )}
        <form
          aria-labelledby="application-step-heading"
          onSubmit={handleSubmit(
            async () => {
              if (step !== 3) {
                setStep(3);
                return;
              }
              if (!id || !accepting || resumePending) return;
              setBusy(true);
              setError('');
              if (!(await saver.flush())) {
                setBusy(false);
                return;
              }
              try {
                const result = await submitApplication(id, saver.revision(), resumeId);
                if (result.ok) router.refresh();
                else {
                  if ('resumeId' in result) setResumeId(result.resumeId);
                  setError(result.error);
                }
              } catch {
                setError('Submission was not confirmed. Try again to check and complete it.');
              } finally {
                setBusy(false);
              }
            },
            () => setTimeout(() => errorSummary.current?.focus(), 0),
          )}
          onBlur={() => {
            if (id) void saver.flush();
          }}
          noValidate
        >
          {shownErrors.length > 0 && (
            <div className="error-summary" role="alert" ref={errorSummary} tabIndex={-1}>
              <strong>Please check these fields</strong>
              <ul>
                {shownErrors.map((issue, i) => {
                  const question =
                    issue.path[0] === 'answers' && questions.find((q) => q.id === issue.path[1]);
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => goToField(issue.path.join('.'))}
                      >
                        {question && <MarkdownLabel links={false}>{question.label}</MarkdownLabel>}{' '}
                        {issue.message}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <fieldset disabled={busy} className="plain-fieldset">
            <StepHeading id="application-step-heading" ref={headingRef} tabIndex={-1}>
              {!accepting && step === 3 ? 'Review draft' : steps[step]}
            </StepHeading>
            {step === 0 && (
              <>
                <div className="field">
                  <label htmlFor="preferred_name">
                    Preferred name <span className="required">Required</span>
                  </label>
                  <input
                    id="preferred_name"
                    {...register('preferred_name')}
                    maxLength={100}
                    autoComplete="given-name"
                    aria-invalid={!!errors.preferred_name}
                  />
                  {errors.preferred_name && (
                    <p className="error-text">{errors.preferred_name.message}</p>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="contact_email">Verified email</label>
                  <input id="contact_email" value={email} readOnly />
                </div>
                <div className="field-grid">
                  <div className="field">
                    <label htmlFor="graduation_year">
                      Graduation year <span className="required">Required</span>
                    </label>
                    <input
                      id="graduation_year"
                      {...register('graduation_year')}
                      inputMode="numeric"
                      maxLength={4}
                      aria-invalid={!!errors.graduation_year}
                    />
                    {errors.graduation_year && (
                      <p className="error-text">{errors.graduation_year.message}</p>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="major">
                      Major <span className="muted">Optional</span>
                    </label>
                    <input id="major" {...register('major')} maxLength={120} />
                  </div>
                </div>
              </>
            )}
            {step === 1 && (
              <>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="field">
                    <label htmlFor={i === 0 ? 'preferences' : `preference-${i}`}>
                      {['First', 'Second', 'Third'][i]} preference{' '}
                      {i === 0 ? (
                        <span className="required">Required</span>
                      ) : (
                        <span className="muted">Optional</span>
                      )}
                    </label>
                    <select
                      id={i === 0 ? 'preferences' : `preference-${i}`}
                      value={data.preferences[i] ?? ''}
                      onChange={(e) => {
                        const next = [...getValues('preferences')];
                        next[i] = e.target.value;
                        setValue('preferences', next.filter(Boolean), { shouldValidate: true });
                      }}
                    >
                      <option value="">Choose a subteam</option>
                      {subteams.map((s) => (
                        <option
                          key={s.id}
                          value={s.id}
                          disabled={data.preferences.includes(s.id) && data.preferences[i] !== s.id}
                        >
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {data.preferences[i] && (
                      <p className="field-hint">
                        {subteams.find((s) => s.id === data.preferences[i])?.description}
                      </p>
                    )}
                  </div>
                ))}
                {errors.preferences && <p className="error-text">{errors.preferences.message}</p>}
              </>
            )}
            {step === 2 && (
              <>
                {questions.map((q) => (
                  <div className="field answer-field" key={q.id}>
                    <label
                      id={`label-${q.id}`}
                      htmlFor={q.type === 'multi_select' ? undefined : `answers.${q.id}`}
                    >
                      <MarkdownLabel>{q.label}</MarkdownLabel>{' '}
                      <span className={q.required ? 'required' : 'muted'}>
                        {q.required ? 'Required' : 'Optional'}
                      </span>
                    </label>
                    {q.hint ? (
                      <div id={`hint-${q.id}`} className="field-hint">
                        <MarkdownPrompt>{q.hint}</MarkdownPrompt>
                      </div>
                    ) : null}
                    {q.type === 'long_text' ? (
                      <textarea
                        id={`answers.${q.id}`}
                        {...register(`answers.${q.id}`)}
                        rows={7}
                        maxLength={q.limit}
                        required={q.required}
                        aria-describedby={q.hint ? `hint-${q.id}` : undefined}
                        aria-invalid={!!errors.answers?.[q.id]}
                      />
                    ) : q.type === 'single_select' ? (
                      <select
                        id={`answers.${q.id}`}
                        {...register(`answers.${q.id}`)}
                        required={q.required}
                        aria-describedby={q.hint ? `hint-${q.id}` : undefined}
                        aria-invalid={!!errors.answers?.[q.id]}
                      >
                        <option value="">Choose an option</option>
                        {q.options?.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : q.type === 'multi_select' ? (
                      <div
                        id={`answers.${q.id}`}
                        role="group"
                        tabIndex={-1}
                        aria-labelledby={`label-${q.id}`}
                        aria-describedby={
                          [
                            q.hint ? `hint-${q.id}` : '',
                            errors.answers?.[q.id] ? `error-${q.id}` : '',
                          ]
                            .filter(Boolean)
                            .join(' ') || undefined
                        }
                      >
                        {q.options?.map((o) => {
                          const answer = data.answers[q.id];
                          const selected = Array.isArray(answer) ? answer : [];
                          return (
                            <label className="checkbox-label" key={o}>
                              <input
                                type="checkbox"
                                checked={selected.includes(o)}
                                onChange={(event) =>
                                  setValue(
                                    `answers.${q.id}`,
                                    event.target.checked
                                      ? [...selected, o]
                                      : selected.filter((value) => value !== o),
                                    { shouldValidate: !!errors.answers?.[q.id] },
                                  )
                                }
                              />
                              {o}
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        id={`answers.${q.id}`}
                        {...register(`answers.${q.id}`)}
                        type={q.type === 'url' ? 'url' : 'text'}
                        maxLength={q.limit}
                        required={q.required}
                        aria-describedby={q.hint ? `hint-${q.id}` : undefined}
                        aria-invalid={!!errors.answers?.[q.id]}
                      />
                    )}
                    {q.type !== 'multi_select' && q.type !== 'single_select' && (
                      <p className="character-count">
                        {String(data.answers[q.id] ?? '').length.toLocaleString()} /{' '}
                        {q.limit.toLocaleString()}
                      </p>
                    )}
                    {errors.answers?.[q.id] && (
                      <p className="error-text" id={`error-${q.id}`}>
                        {errors.answers[q.id]?.message}
                      </p>
                    )}
                  </div>
                ))}
              </>
            )}
            {step === 3 && (
              <>
                {id && accepting && <p className="notice">Submitted answers cannot be edited.</p>}
                <ApplicationDocument
                  heading={id ? 'h2' : 'h5'}
                  snapshot={{
                    ...data,
                    email,
                    form_definition: questions,
                    subteams,
                    attachments: [],
                  }}
                />
                {id && (
                  <ApplicationResume
                    applicationId={id}
                    resumeId={resumeId}
                    pending={resumePending}
                    setPending={setResumePending}
                    onChange={setResumeId}
                  />
                )}
                {id && <p className="small muted">Fictional pilot. Use sample materials.</p>}
              </>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="error-summary">
              {error}
            </p>
          )}
          {saver.state.kind === 'error' && <p className="error-text">{saver.state.message}</p>}
          <div className="form-actions">
            {step > 0 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy || resumePending}
                onClick={() => setStep(step - 1)}
              >
                <ArrowLeft size={16} />
                Back
              </Button>
            )}
            {step < 2 ? (
              <Button key="continue" type="button" onClick={() => setStep(step + 1)}>
                Continue
                <ArrowRight size={16} />
              </Button>
            ) : (
              ((id && accepting) || step === 2) && (
                <Button
                  type="submit"
                  disabled={busy || resumePending || saver.state.kind === 'conflict'}
                >
                  {busy ? 'Submitting…' : step === 2 ? 'Review application' : 'Submit application'}
                  {step === 2 && <ArrowRight size={16} />}
                </Button>
              )
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
