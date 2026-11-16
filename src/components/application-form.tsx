'use client';
import { useEffect, useState } from 'react';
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
import { saveApplication, submitApplication, loadApplicationDraft } from '@/app/actions';
import { useAutosave } from '@/hooks/use-autosave';
import { SaveStatus, Conflict } from '@/components/save-status';
import { ApplicationDocument } from '@/components/application-document';
import { Button } from '@/components/ui/button';
const steps = ['About you', 'Interests', 'Application answers', 'Review and submit'];
export function ApplicationForm({
  id,
  initial,
  revision,
  updatedAt,
  questions,
  subteams,
  email,
}: {
  id: string;
  initial: ApplicationDraft;
  revision: number;
  updatedAt: string;
  questions: Question[];
  subteams: Subteam[];
  email: string;
}) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copy, setCopy] = useState('');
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
  } = useForm<ApplicationDraft>({ defaultValues: initial, resolver: zodResolver(schema) });
  const saver = useAutosave(initial, revision, (r, v) => saveApplication(id, r, v), updatedAt);
  const { change } = saver;
  useEffect(() => {
    const subscription = watch((v) => change(v as ApplicationDraft));
    return () => subscription.unsubscribe();
  }, [watch, change]);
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
            onClick={() => setStep(i)}
            aria-current={step === i ? 'step' : undefined}
          >
            <span>{i + 1}</span>
            {label}
          </button>
        ))}
        <div className="stepper-note">
          <LockKeyhole size={16} />
          <p>Your draft is private until you submit.</p>
        </div>
      </nav>
      <div className="form-body">
        <div className="form-topline">
          <span className="muted small">Step {step + 1} of 4</span>
          <SaveStatus state={saver.state} retry={() => void saver.flush()} />
        </div>
        {saver.state.kind === 'conflict' && (
          <Conflict
            unsaved={JSON.stringify(getValues(), null, 2)}
            onReload={async () => {
              const result = await loadApplicationDraft(id);
              if (result.ok) {
                setCopy(JSON.stringify(getValues(), null, 2));
                const d = result.data.draft as unknown as ApplicationDraft;
                saver.reset(d, result.data.revision, result.data.updated_at);
                reset(d);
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
          onSubmit={handleSubmit(async () => {
            if (step !== 3) {
              setStep(3);
              return;
            }
            setBusy(true);
            setError('');
            if (!(await saver.flush())) {
              setBusy(false);
              return;
            }
            try {
              const result = await submitApplication(id, saver.revision());
              if (result.ok) router.refresh();
              else setError(result.error);
            } catch {
              setError('Submission was not confirmed. Try again to check and complete it.');
            } finally {
              setBusy(false);
            }
          })}
          onBlur={() => {
            void saver.flush();
          }}
          noValidate
        >
          {shownErrors.length > 0 && (
            <div className="error-summary" role="alert">
              <strong>Please check these fields</strong>
              <ul>
                {shownErrors.map((e, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => goToField(e.path.join('.'))}
                    >
                      {e.message}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <fieldset disabled={busy} className="plain-fieldset">
            <h1>{steps[step]}</h1>
            {step === 0 && (
              <>
                <p className="muted section-description">
                  A few details so the team can get to know you.
                </p>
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
                  <p className="field-hint">
                    This email will be included in your submitted application.
                  </p>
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
                      placeholder="2028"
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
                    <input
                      id="major"
                      {...register('major')}
                      maxLength={120}
                      placeholder="Undecided is welcome"
                    />
                  </div>
                </div>
              </>
            )}
            {step === 1 && (
              <>
                <p className="muted section-description">
                  What would you like to explore? Choose up to three different subteams, in order of
                  preference.
                </p>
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
                <p className="muted section-description">
                  Schoolwork, hobbies, and personal projects all count. Specific examples help us
                  understand your experience.
                </p>
                {questions.map((q) => (
                  <div className="field answer-field" key={q.id}>
                    <label htmlFor={`answers.${q.id}`}>
                      {q.label}
                      <span className={q.required ? 'required' : 'muted'}>
                        {q.required ? 'Required' : 'Optional'}
                      </span>
                    </label>
                    <p id={`hint-${q.id}`} className="field-hint">
                      {q.hint}
                    </p>
                    {q.type === 'long_text' ? (
                      <textarea
                        id={`answers.${q.id}`}
                        {...register(`answers.${q.id}`)}
                        rows={7}
                        maxLength={q.limit}
                        aria-describedby={`hint-${q.id}`}
                        aria-invalid={!!errors.answers?.[q.id]}
                      />
                    ) : q.type === 'single_select' ? (
                      <select id={`answers.${q.id}`} {...register(`answers.${q.id}`)}>
                        <option value="">Choose an option</option>
                        {q.options?.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    ) : q.type === 'multi_select' ? (
                      <div id={`answers.${q.id}`}>
                        {q.options?.map((o) => (
                          <label className="checkbox-label" key={o}>
                            <input type="checkbox" value={o} {...register(`answers.${q.id}`)} />
                            {o}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <input
                        id={`answers.${q.id}`}
                        {...register(`answers.${q.id}`)}
                        type={q.type === 'url' ? 'url' : 'text'}
                        maxLength={q.limit}
                        aria-describedby={`hint-${q.id}`}
                        aria-invalid={!!errors.answers?.[q.id]}
                      />
                    )}
                    {q.type !== 'multi_select' && q.type !== 'single_select' && (
                      <p className="character-count">
                        {String(data.answers[q.id] ?? '').length.toLocaleString()} /{' '}
                        {q.limit.toLocaleString()} characters
                      </p>
                    )}
                    {errors.answers?.[q.id] && (
                      <p className="error-text">{errors.answers[q.id]?.message}</p>
                    )}
                  </div>
                ))}
              </>
            )}
            {step === 3 && (
              <>
                <p className="notice">
                  Check your complete application below. Submitted answers cannot be edited. Your
                  submission will include your verified email and the information shown here.
                </p>
                <ApplicationDocument
                  snapshot={{
                    ...data,
                    email,
                    form_definition: questions,
                    subteams,
                    attachments: [],
                  }}
                />
                <p className="small muted">
                  The proposed retention period is 12 months after cycle closure. This fictional
                  pilot is for development; do not submit real personal materials.
                </p>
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
            <Button
              type="button"
              variant="outline"
              disabled={step === 0 || busy}
              onClick={() => setStep(step - 1)}
            >
              <ArrowLeft size={16} />
              Back
            </Button>
            {step < 2 ? (
              <Button type="button" onClick={() => setStep(step + 1)}>
                Continue
                <ArrowRight size={16} />
              </Button>
            ) : (
              <Button type="submit" disabled={busy || saver.state.kind === 'conflict'}>
                {busy ? 'Submitting…' : step === 2 ? 'Review application' : 'Submit application'}
                {step === 2 && <ArrowRight size={16} />}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
