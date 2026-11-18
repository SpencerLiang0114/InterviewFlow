'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Code2, Play, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CodingFeedback } from '@/components/coding-feedback';
import { getCodingRun, startCodingRun } from '@/modules/coding/judge-actions';
import type { CodingMode, CodingRun } from '@/modules/coding/judge-model';

const starter = '#include <iostream>\n\nint main() {\n    \n    return 0;\n}\n';
type Watch = Pick<CodingRun, 'id' | 'mode'>;

export function ApplicantCodeEditor({
  assignmentId,
  latest,
}: {
  assignmentId: string;
  latest: CodingRun | null;
}) {
  const [source, setSource] = useState(latest?.source ?? starter);
  const gutter = useRef<HTMLPreElement>(null);
  const [run, setRun] = useState(latest);
  const [watch, setWatch] = useState<Watch | null>(
    latest && (latest.status === 'queued' || latest.status === 'running') ? latest : null,
  );
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!watch || readError) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check(id: string) {
      const response = await getCodingRun(id).catch(() => null);
      if (cancelled) return;
      if (!response?.ok) {
        setReadError(
          response?.error ?? 'Could not check the result. Check your connection and try again.',
        );
        return;
      }
      setRun(response.run);
      if (response.run.status === 'queued' || response.run.status === 'running') {
        timer = setTimeout(() => void check(id), 1200);
      } else {
        setWatch(null);
      }
    }
    void check(watch.id);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [watch, readError]);

  function start(mode: CodingMode) {
    setError('');
    startTransition(async () => {
      const response = await startCodingRun(assignmentId, mode, source).catch(() => null);
      if (!response?.ok) {
        setError(
          response?.error ?? 'Could not confirm the run. Check your connection and try again.',
        );
        return;
      }
      setRun(null);
      setReadError('');
      setWatch({ id: response.runId, mode });
    });
  }

  const blocked = pending || Boolean(watch) || !source.trim();
  const lines = source.split('\n').length;
  return (
    <div className="coding-desk">
      <section className="coding-source-panel" aria-labelledby="source-heading">
        <header className="coding-panel-header">
          <h2 id="source-heading">
            <Code2 size={18} aria-hidden="true" />{' '}
            <label htmlFor="coding-source">Source code</label>
          </h2>
          <span className="small">C++20</span>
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
            onChange={(event) => setSource(event.target.value)}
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
              {run.source !== source && (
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
