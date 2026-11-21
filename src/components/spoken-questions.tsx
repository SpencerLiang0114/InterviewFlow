'use client';
import { useEffect, useRef, useState, useTransition, type RefObject } from 'react';
import { QuestionMarkdownEditor } from '@/components/question-markdown-editor';
import { MarkdownPrompt } from '@/components/markdown-prompt';
import { Button } from '@/components/ui/button';
import { saveInterviewNotes, saveSpokenQuestions } from '@/modules/interviews/actions';
import type { MarkdownQuestion } from '@/lib/question-markdown';

export type NotesController = { flush: () => Promise<number> };
type Snapshot = {
  spoken_questions: MarkdownQuestion[];
  spoken_questions_revision: number;
  spoken_notes: Record<string, string>;
  spoken_notes_revision: number;
  editable: boolean;
};
const same = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => a[key] === b[key]);

export function SpokenQuestions({
  applicationId,
  assignmentId,
  initial,
  initialRevision,
  initialNotes,
  initialNotesRevision,
  editable,
  disabled,
  controllerRef,
}: {
  applicationId: string;
  assignmentId: string;
  initial: MarkdownQuestion[];
  initialRevision: number;
  initialNotes: Record<string, string>;
  initialNotesRevision: number;
  editable: boolean;
  disabled: boolean;
  controllerRef: RefObject<NotesController | null>;
}) {
  const [questions, setQuestions] = useState(initial);
  const [prepared, setPrepared] = useState(initial);
  const [revision, setRevision] = useState(initialRevision);
  const [notes, setNotes] = useState(initialNotes);
  const [canEdit, setCanEdit] = useState(editable);
  const [unavailable, setUnavailable] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [pending, startTransition] = useTransition();
  const local = useRef(initialNotes);
  const synced = useRef(initialNotes);
  const notesRevision = useRef(initialNotesRevision);
  const questionsRevision = useRef(initialRevision);
  const sent = useRef<Record<string, string> | null>(null);
  const blocked = useRef(false);
  const active = useRef<Promise<number> | null>(null);

  useEffect(() => {
    let mounted = true;
    let recovering = false;
    async function sync() {
      const response = await fetch(`/api/interviews/${assignmentId}/notes`, { cache: 'no-store' });
      if (response.status === 403) {
        local.current = {};
        synced.current = {};
        notesRevision.current = -1;
        questionsRevision.current = -1;
        if (mounted) {
          setUnavailable(true);
          setNotes({});
          setQuestions([]);
        }
        throw new Error('Interview unavailable');
      }
      if (!response.ok) throw new Error('Notes have not synced. Retrying…');
      const remote: Snapshot = await response.json();
      if (!mounted) return notesRevision.current;
      setUnavailable(false);
      setCanEdit(editable && remote.editable);
      if (blocked.current)
        throw new Error('Revision conflict: reload interview notes before continuing.');
      if (editable && !remote.editable && !same(local.current, synced.current))
        throw new Error('The interview is no longer editable. Reload to view the submitted notes.');
      const dirty = !same(local.current, synced.current);
      if (
        remote.spoken_notes_revision !== notesRevision.current ||
        remote.spoken_questions_revision !== questionsRevision.current
      ) {
        if (dirty && !(sent.current && same(remote.spoken_notes, sent.current))) {
          blocked.current = true;
          setConflict(true);
          throw new Error('Revision conflict: reload interview notes before continuing.');
        }
        const questionsChanged = remote.spoken_questions_revision !== questionsRevision.current;
        notesRevision.current = remote.spoken_notes_revision;
        questionsRevision.current = remote.spoken_questions_revision;
        synced.current = remote.spoken_notes;
        if (!dirty) {
          local.current = remote.spoken_notes;
          setNotes(remote.spoken_notes);
        }
        if (questionsChanged) {
          setQuestions(remote.spoken_questions);
          setPrepared(remote.spoken_questions);
          setRevision(remote.spoken_questions_revision);
        }
      }
      if (editable && remote.editable && !same(local.current, synced.current)) {
        const saving = { ...local.current };
        sent.current = saving;
        const result = await saveInterviewNotes(
          assignmentId,
          notesRevision.current,
          questionsRevision.current,
          saving,
        );
        if (!result.ok) {
          if (/Revision conflict/.test(result.error)) {
            blocked.current = true;
            setConflict(true);
          }
          throw new Error(result.error);
        }
        notesRevision.current = result.revision;
        synced.current = saving;
        sent.current = null;
      }
      if (mounted && (dirty || recovering)) {
        setFailed(false);
        const noteStatus = same(local.current, synced.current) ? 'Notes synced.' : 'Syncing notes…';
        setMessage(dirty ? noteStatus : '');
      }
      recovering = false;
      return notesRevision.current;
    }
    const run = () => {
      if (active.current) return active.current;
      const task = sync()
        .catch((error: Error) => {
          if (mounted) {
            recovering = true;
            setFailed(true);
            setMessage(error.message || 'Notes have not synced. Retrying…');
          }
          throw error;
        })
        .finally(() => {
          active.current = null;
        });
      active.current = task;
      return task;
    };
    controllerRef.current = {
      flush: async () => {
        await run();
        while (!same(local.current, synced.current)) await run();
        return notesRevision.current;
      },
    };
    const tick = () => {
      void run().catch(() => {});
    };
    tick();
    const interval = setInterval(tick, 800);
    window.addEventListener('online', tick);
    return () => {
      mounted = false;
      clearInterval(interval);
      window.removeEventListener('online', tick);
      controllerRef.current = null;
    };
  }, [assignmentId, controllerRef, editable]);

  if (unavailable) return <p role="alert">Interview unavailable</p>;
  return (
    <section aria-label="Spoken interview questions">
      <h3>Spoken questions</h3>
      {canEdit && (
        <details open={initial.length === 0 ? true : undefined}>
          <summary>Edit spoken questions</summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => {
                try {
                  await controllerRef.current?.flush();
                  const result = await saveSpokenQuestions(
                    applicationId,
                    assignmentId,
                    revision,
                    prepared,
                  );
                  if (!result.ok) throw new Error(result.error);
                  // The next authorized poll applies the new ordering and pruned notes.
                  setFailed(false);
                  setMessage('Spoken questions saved.');
                } catch (error) {
                  setFailed(true);
                  setMessage((error as Error).message);
                }
              });
            }}
          >
            <QuestionMarkdownEditor
              label="Spoken questions Markdown"
              questions={prepared}
              onChange={setPrepared}
              create={() => ({ id: `q-${crypto.randomUUID()}`, label: '', hint: '' })}
            />
            <Button disabled={pending || disabled || conflict} type="submit">
              Save spoken questions
            </Button>
          </form>
        </details>
      )}
      <ol>
        {questions.map((question) => (
          <li key={question.id} data-question-id={question.id}>
            <MarkdownPrompt>{`### ${question.label}\n\n${question.hint}`}</MarkdownPrompt>
            <div className="field">
              <label htmlFor={`spoken-note-${assignmentId}-${question.id}`}>
                Notes for {question.label}
              </label>
              <textarea
                id={`spoken-note-${assignmentId}-${question.id}`}
                name={`note-${question.id}`}
                rows={3}
                maxLength={10000}
                readOnly={!canEdit || conflict}
                disabled={disabled || pending}
                value={notes[question.id] ?? ''}
                onChange={(event) => {
                  const next = { ...local.current, [question.id]: event.target.value };
                  local.current = next;
                  setNotes(next);
                  setMessage('Syncing notes…');
                }}
              />
            </div>
          </li>
        ))}
      </ol>
      {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
      {conflict && (
        <Button type="button" variant="outline" onClick={() => window.location.reload()}>
          Reload interview notes
        </Button>
      )}
    </section>
  );
}
