'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { commitScreening, previewScreening } from '@/modules/reviews/actions';
import type { ScreeningSnapshot } from '@/lib/screening-assignments';

export function ScreeningAssignments({
  orgId,
  cycleId,
  selectionCount,
  applicationId,
}: {
  orgId: string;
  cycleId: string;
  selectionCount?: number;
  applicationId?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [preview, setPreview] = useState<{
    applicationIds: string[];
    snapshot: ScreeningSnapshot;
    slots: Record<string, string[]>;
  } | null>(null);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [status, setStatus] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const hadPreview = useRef(false);
  const snapshot = preview?.snapshot;
  const committed = status.startsWith('Committed');

  useEffect(() => {
    if (pending) return;
    if (snapshot) heading.current?.focus();
    else if (hadPreview.current) (committed ? confirmation : trigger).current?.focus();
    hadPreview.current = Boolean(snapshot);
  }, [snapshot, pending, committed]);

  function loadPreview(applicationIds: string[]) {
    setStatus('');
    setError('');
    startTransition(async () => {
      const result = await previewScreening(orgId, cycleId, applicationIds).catch(() => null);
      if (!result) {
        setError('Unable to load the preview. Try again.');
        return;
      }
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPreview({ applicationIds, ...result.data });
      setStale(false);
      setStatus('Screening assignment preview ready.');
    });
  }

  const assignments = Object.entries(preview?.slots ?? {}).flatMap(([application_id, slots]) =>
    slots.filter(Boolean).map((reviewer_id) => ({ application_id, reviewer_id })),
  );
  const added = new Map<string, number>();
  for (const { reviewer_id } of assignments) {
    added.set(reviewer_id, (added.get(reviewer_id) ?? 0) + 1);
  }

  return (
    <section
      className="screening-assignments"
      aria-label="Screening assignments"
      aria-busy={pending}
    >
      {applicationId && !preview && (
        <button
          type="button"
          ref={trigger}
          className="button secondary"
          disabled={pending}
          onClick={() => loadPreview([applicationId])}
        >
          Preview screening assignments
        </button>
      )}
      {selectionCount !== undefined && (
        <form
          id="screening-selection"
          hidden={selectionCount === 0 && !preview}
          className="screening-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            loadPreview(new FormData(event.currentTarget).getAll('applicationId').map(String));
          }}
        >
          <span>{selectionCount} selected</span>
          <button
            ref={trigger}
            type="submit"
            className="button secondary"
            disabled={pending || !selectionCount}
          >
            Preview screening assignments
          </button>
        </form>
      )}
      <p
        className={pending || committed ? 'notice' : 'sr-only'}
        role="status"
        ref={confirmation}
        tabIndex={-1}
      >
        {pending ? 'Updating screening assignments…' : status}
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {preview && (
        <form
          className="screening-preview"
          aria-labelledby="screening-preview-heading"
          onSubmit={(event) => {
            event.preventDefault();
            setError('');
            setStatus('');
            startTransition(async () => {
              const result = await commitScreening(
                orgId,
                cycleId,
                preview.applicationIds,
                preview.snapshot.version,
                assignments,
              ).catch(() => null);
              if (!result) {
                setError(
                  'The commit could not be confirmed. Refresh the preview to see the latest assignments.',
                );
                setStale(true);
                return;
              }
              if (!result.ok) {
                setError(result.error);
                setStale(result.conflict);
                return;
              }
              setPreview(null);
              setStatus(
                `Committed ${result.data} screening ${result.data === 1 ? 'assignment' : 'assignments'}.`,
              );
              if (applicationId) router.refresh();
            });
          }}
        >
          <h2 id="screening-preview-heading" ref={heading} tabIndex={-1}>
            Screening assignment preview
          </h2>
          {preview.applicationIds.length > preview.snapshot.applications.length && (
            <p className="small muted">
              {preview.applicationIds.length - preview.snapshot.applications.length} selected with
              no eligible screening slots.
            </p>
          )}
          {preview.snapshot.applications.map(({ id, name, missing, candidates }) => {
            const slots = preview.slots[id];
            const unfilled = slots.filter((reviewer) => !reviewer).length;
            return (
              <fieldset className="screening-slots" key={id} disabled={pending || stale}>
                <legend>{name}</legend>
                {unfilled > 0 && (
                  <p className="small muted">
                    {unfilled} of {missing} missing slots will remain unfilled.
                    {candidates.length < missing &&
                      ' Too few eligible reviewers to fill every slot.'}
                  </p>
                )}
                <div>
                  {slots.map((reviewerId, index) => {
                    const field = `screening-${id}-${index}`;
                    return (
                      <div key={field}>
                        <label htmlFor={field}>Reviewer for slot {index + 1}</label>
                        <select
                          id={field}
                          name={field}
                          value={reviewerId}
                          onChange={(event) => {
                            const reviewer = event.target.value;
                            const updatedSlots = slots.map((value, i) =>
                              i === index ? reviewer : value,
                            );
                            setPreview({
                              ...preview,
                              slots: { ...preview.slots, [id]: updatedSlots },
                            });
                          }}
                        >
                          <option value="">Leave unfilled</option>
                          {preview.snapshot.reviewers
                            .filter(({ id }) => candidates.includes(id))
                            .map(({ id, name }) => (
                              <option
                                key={id}
                                value={id}
                                disabled={id !== reviewerId && slots.includes(id)}
                              >
                                {name}
                              </option>
                            ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
          <div
            className="table-scroll"
            role="region"
            aria-labelledby="screening-workload"
            tabIndex={0}
          >
            <table>
              <caption id="screening-workload">Pending review workload in this cycle</caption>
              <thead>
                <tr>
                  <th scope="col">Reviewer</th>
                  <th scope="col">Current</th>
                  <th scope="col">Added</th>
                  <th scope="col">After commit</th>
                </tr>
              </thead>
              <tbody>
                {preview.snapshot.reviewers.map(({ id, name, pending }) => (
                  <tr key={id}>
                    <th scope="row">{name}</th>
                    <td>{pending}</td>
                    <td>{added.get(id) ?? 0}</td>
                    <td>{pending + (added.get(id) ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="screening-toolbar">
            <button
              type="button"
              className="button secondary"
              disabled={pending}
              onClick={() => setPreview(null)}
            >
              Close preview
            </button>
            {stale ? (
              <button
                type="button"
                className="button"
                disabled={pending}
                onClick={() => loadPreview(preview.applicationIds)}
              >
                Refresh preview
              </button>
            ) : (
              <button type="submit" className="button" disabled={pending || !assignments.length}>
                Commit {assignments.length}{' '}
                {assignments.length === 1 ? 'assignment' : 'assignments'}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
