'use client';

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import {
  codingLanguage,
  languageLabels,
  languageDefaults,
  languageOptions,
  type CodingLanguage,
} from '@/modules/coding/languages';
import type { ReleasedQuestion } from '@/modules/coding/offline-kit';
import { Code2, Play, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CodingFeedback } from '@/components/coding-feedback';
import { startCodingRun } from '@/modules/coding/judge-actions';
import type { CodingMode, CodingRun, CodingRunStatus } from '@/modules/coding/judge-model';

type Watch = Pick<CodingRun, 'id' | 'mode' | 'source' | 'language'>;

function subscribeStorage(notify: () => void) {
  window.addEventListener('storage', notify);
  return () => window.removeEventListener('storage', notify);
}
function subscribeConnection(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

export function ApplicantCodeEditor({
  userId,
  question,
  latest,
  otherSources,
}: {
  userId: string;
  question: ReleasedQuestion;
  latest: CodingRun | null;
  otherSources: Partial<Record<CodingLanguage, string>>;
}) {
  const options = languageOptions(question);
  const [language, setLanguage] = useState<CodingLanguage>(() =>
    latest && options[latest.language]
      ? latest.language
      : (Object.keys(options)[0] as CodingLanguage),
  );
  const legacyDraftKey = [
    'interview-code',
    userId,
    question.assignment_id,
    question.question_id,
  ].join('/');
  const draftKey = language === 'cpp' ? legacyDraftKey : `${legacyDraftKey}/${language}`;
  const [edited, setSource] = useState<Partial<Record<CodingLanguage, string>>>({});
  const stored = useSyncExternalStore(
    subscribeStorage,
    () => {
      try {
        return localStorage.getItem(draftKey);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const source =
    edited[language] ??
    stored ??
    (latest?.language === language ? latest.source : otherSources[language]) ??
    (options[language]?.starter_code || languageDefaults[language]);
  const [draftWarning, setDraftWarning] = useState('');
  const offline = useSyncExternalStore(
    subscribeConnection,
    () => !navigator.onLine,
    () => false,
  );
  const fileInput = useRef<HTMLInputElement>(null);
  function edit(value: string) {
    setSource((previous) => ({ ...previous, [language]: value }));
    try {
      localStorage.setItem(draftKey, value);
    } catch {
      setDraftWarning('Local draft storage is unavailable.');
    }
  }
  const gutter = useRef<HTMLPreElement>(null);
  const [run, setRun] = useState<(Watch & CodingRunStatus) | null>(latest);
  const [watch, setWatch] = useState<Watch | null>(
    latest && (latest.status === 'queued' || latest.status === 'running') ? latest : null,
  );
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!watch || readError) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function check(attempt: Watch) {
      try {
        const response = await fetch(`/api/coding-runs/${attempt.id}`, {
          cache: 'no-store',
          signal,
        });
        const body = await response.json();
        if (signal.aborted) return;
        if (!response.ok) {
          setReadError(body.error || 'Coding results unavailable. Try again.');
          return;
        }
        const status: CodingRunStatus = body;
        setRun({ ...attempt, ...status });
        if (status.status === 'queued' || status.status === 'running') {
          timer = setTimeout(() => void check(attempt), 1200);
        } else {
          setWatch(null);
        }
      } catch {
        if (!signal.aborted)
          setReadError('Could not check the result. Check your connection and try again.');
      }
    }
    void check(watch);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [watch, readError]);

  function start(mode: CodingMode) {
    setError('');
    startTransition(async () => {
      const response = await startCodingRun(
        question.assignment_id,
        question.question_id,
        mode,
        source,
        language,
      ).catch(() => null);
      if (!response?.ok) {
        setError(
          response?.error ?? 'Could not confirm the run. Check your connection and try again.',
        );
        return;
      }
      setRun(null);
      setReadError('');
      setWatch({ id: response.runId, mode, source, language });
    });
  }

  const blocked = offline || pending || Boolean(watch) || !source.trim();
  const lines = source.split('\n').length;
  return (
    <div className="coding-desk">
      <section className="coding-source-panel" aria-labelledby="source-heading">
        <header className="coding-panel-header">
          <h2 id="source-heading">
            <Code2 size={18} aria-hidden="true" />{' '}
            <label htmlFor="coding-source">Source code</label>
          </h2>
          <label className="small">
            Language{' '}
            <select
              name="language"
              value={language}
              onChange={(event) => {
                const selected = codingLanguage.parse(event.target.value);
                setLanguage(selected);
                setError('');
              }}
            >
              {(Object.keys(options) as CodingLanguage[]).map((value) => (
                <option key={value} value={value}>
                  {languageLabels[value]}
                </option>
              ))}
            </select>
          </label>
        </header>
        <div className="coding-source-body">
          <div className="coding-gutter" aria-hidden="true">
            <pre ref={gutter}>{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
          </div>
          <textarea
            id="coding-source"
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            maxLength={65536}
            value={source}
            onChange={(event) => edit(event.target.value)}
            onScroll={(event) => {
              if (gutter.current)
                gutter.current.style.transform = `translateY(-${event.currentTarget.scrollTop}px)`;
            }}
          />
        </div>
        <div className="coding-commands">
          <Button
            type="button"
            variant="outline"
            disabled={blocked}
            onClick={() => start('examples')}
          >
            <Play aria-hidden="true" />
            Run examples
          </Button>
          <Button type="button" disabled={blocked} onClick={() => start('submit')}>
            <Send aria-hidden="true" />
            Submit solution
          </Button>
        </div>
        <details className="offline-tools">
          <summary>Work offline</summary>
          <p className="small">
            Download your code and examples before disconnecting. Run <code>node check.mjs</code>{' '}
            with Node.js 22+ and{' '}
            {language === 'cpp'
              ? 'a C++20 compiler'
              : language === 'python3'
                ? 'Python 3'
                : 'Java 17+'}
            .
          </p>
          <div className="cycle-actions">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offline}
              onClick={async () => {
                try {
                  const { downloadKit } = await import('@/modules/coding/offline-kit');
                  await downloadKit(question, source, language);
                } catch {
                  setError('Could not download the offline kit. Try again while connected.');
                }
              }}
            >
              Download offline kit
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileInput.current?.click()}
            >
              Load {languageLabels[language]} file
            </Button>
            <input
              hidden
              type="file"
              ref={fileInput}
              accept={
                language === 'cpp' ? '.cpp,.cc,.cxx,.c++' : language === 'python3' ? '.py' : '.java'
              }
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 65536) {
                  setError('Choose a source file under 64 KiB.');
                  return;
                }
                try {
                  edit(await file.text());
                  setError('');
                } catch {
                  setError('Unable to read the source file.');
                }
              }}
            />
          </div>
        </details>
        {offline && (
          <p className="small" role="status">
            Offline · Reconnect to submit to the interviewer.
          </p>
        )}
        {draftWarning && (
          <p className="small" role="status">
            {draftWarning}
          </p>
        )}
      </section>
      <section className="coding-console" aria-labelledby="results-heading">
        <h2 id="results-heading">Results</h2>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        {readError && (
          <div>
            <p role="alert" className="error-text">
              {readError}
            </p>
            <Button variant="outline" onClick={() => setReadError('')}>
              Check result again
            </Button>
          </div>
        )}
        {pending && <p role="status">Sending code…</p>}
        {!pending &&
          !error &&
          !readError &&
          (run ? (
            <>
              <CodingFeedback run={run} />
              {(run.source !== source || run.language !== language) && (
                <p className="small muted">This result is for an earlier edit.</p>
              )}
            </>
          ) : watch ? (
            <p role="status">{watch.mode === 'examples' ? 'Example run' : 'Submission'} · Queued</p>
          ) : (
            <p className="muted">Run the examples to see your output.</p>
          ))}
      </section>
    </div>
  );
}
