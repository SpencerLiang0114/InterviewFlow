'use client';
import { Check, CloudUpload, AlertCircle } from 'lucide-react';
import { cycleDateTime } from '@/lib/domain';
export function SaveStatus({
  state,
  timezone,
  retry,
}: {
  state: { kind: string; at?: string; message?: string };
  timezone: string;
  retry: () => void;
}) {
  const failed = state.kind === 'error' || state.kind === 'conflict' || state.kind === 'throttled';
  return (
    <div className={`save-status ${failed ? 'save-error' : ''}`} role="status" aria-live="polite">
      {failed ? (
        <AlertCircle size={15} />
      ) : state.kind === 'saved' ? (
        <Check size={15} />
      ) : (
        <CloudUpload size={15} />
      )}
      <span>
        {state.kind === 'saved'
          ? state.at
            ? `Saved at ${cycleDateTime(state.at, timezone).time}`
            : 'All changes saved'
          : state.kind === 'saving'
            ? 'Saving…'
            : state.kind === 'conflict'
              ? 'Another tab has newer changes'
              : state.kind === 'error'
                ? 'Not saved — retry'
                : (state.message ?? 'Changes waiting to save')}
      </span>
      {state.kind === 'error' && (
        <button type="button" className="text-button" onClick={retry}>
          Retry save
        </button>
      )}
    </div>
  );
}
export function Conflict({ unsaved, onReload }: { unsaved: string; onReload: () => void }) {
  return (
    <div className="conflict-box" role="alert">
      <strong>This draft changed in another tab.</strong>
      <p>Load the saved version to continue. Your unsaved text will stay below.</p>
      <details>
        <summary>View unsaved text to copy</summary>
        <textarea aria-label="Unsaved text to copy" readOnly value={unsaved} rows={8} />
      </details>
      <button type="button" className="button secondary" onClick={onReload}>
        Load saved version
      </button>
    </div>
  );
}
