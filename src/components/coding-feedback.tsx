import { languageLabels } from '@/modules/coding/languages';
import type { CodingRun, JudgeResult } from '@/modules/coding/judge-model';

const verdictLabel: Record<JudgeResult['verdict'], string> = {
  pass: 'Passed',
  wrong_answer: 'Wrong answer',
  compile_error: 'Compilation error',
  runtime_error: 'Runtime error',
  timeout: 'Time limit exceeded',
};

export function CodingFeedback({
  run,
}: {
  run: Pick<CodingRun, 'mode' | 'status' | 'result' | 'language'>;
}) {
  const result = run.result;
  const label = run.mode === 'examples' ? 'Example run' : 'Submission';
  const status = {
    queued: 'Queued',
    running: 'Running',
    completed: result && verdictLabel[result.verdict],
    unavailable: 'Runner unavailable',
  }[run.status];
  return (
    <div className="coding-feedback">
      <p role="status">
        <strong>
          {label} · {status}
        </strong>
      </p>
      <span className="small muted">{languageLabels[run.language]}</span>
      {run.status === 'unavailable' && <p>The runner could not finish this attempt.</p>}
      {result?.diagnostic && <pre className="coding-output">{result.diagnostic}</pre>}
      {result && result.cases.length > 0 && (
        <ul className="coding-case-results">
          {result.cases.map((item) => (
            <li key={`${item.kind}-${item.index}`}>
              <div>
                <span>
                  {item.kind === 'example' ? 'Example' : 'Private case'} {item.index}
                </span>
                <span>{verdictLabel[item.verdict]}</span>
              </div>
              {item.kind === 'example' && (
                <>
                  {item.diagnostic && <pre className="coding-output">{item.diagnostic}</pre>}
                  <details open={item.verdict !== 'pass'}>
                    <summary>Compare output</summary>
                    <dl className="coding-example">
                      <dt>Expected output</dt>
                      <dd>
                        <pre>{item.expected || '(empty)'}</pre>
                      </dd>
                      <dt>Actual output</dt>
                      <dd>
                        <pre>{item.actual || '(empty)'}</pre>
                      </dd>
                    </dl>
                  </details>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
