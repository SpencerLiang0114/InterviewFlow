'use client';
import { useEffect, useMemo, useOptimistic, useRef, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Search,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  CircleCheck,
} from 'lucide-react';
import { useReactTable, getCoreRowModel, flexRender, type ColumnDef } from '@tanstack/react-table';
import type { StaffQueue, StaffRow } from '@/modules/reviews/service';
import { readFilters, reviewHref, views } from '@/lib/queue';
import { formatDate, type Subteam } from '@/lib/domain';
import { Empty } from '@/components/states';
import { ScreeningAssignments } from '@/components/screening-assignments';
export function ApplicationTable({
  queue,
  subteams,
  orgId,
  cycleId,
  timezone,
  emptyMessage,
  myReviews = false,
}: {
  queue: StaffQueue;
  subteams: Subteam[];
  orgId: string;
  cycleId: string;
  timezone: string;
  emptyMessage: React.ReactNode;
  myReviews?: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams().toString();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [requested, setRequested] = useOptimistic(params);
  const search = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(null);
  const f = readFilters(new URLSearchParams(requested));
  const { rows: data, total, filtered, page, pages, pageSize } = queue;
  useEffect(() => {
    const restoreSearch = () => {
      if (timer.current) clearTimeout(timer.current);
      if (search.current)
        search.current.value = readFilters(new URLSearchParams(location.search)).q;
    };
    window.addEventListener('popstate', restoreSearch);
    return () => {
      window.removeEventListener('popstate', restoreSearch);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const set = (key: string, value: string) => {
    if (timer.current) clearTimeout(timer.current);
    const p = new URLSearchParams(requested);
    const searchValue = search.current?.value ?? '';
    const searchChanged = searchValue !== (p.get('q') ?? '');
    if (searchValue) p.set('q', searchValue);
    else p.delete('q');
    if (value) p.set(key, value);
    else p.delete(key);
    if (key !== 'page' || searchChanged) p.delete('page');
    startTransition(() => {
      setRequested(p.toString());
      router.replace(`${pathname}?${p}`, { scroll: false });
    });
  };
  const returnTo = `${pathname}?${params}`;
  const columns = useMemo<ColumnDef<StaffRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Applicant',
        cell: ({ row }) => (
          <Link
            className="applicant-cell"
            href={reviewHref(row.original.id, orgId, cycleId, returnTo)}
          >
            <span className="avatar">
              {row.original.name
                .split(' ')
                .map((w) => w[0])
                .join('')}
            </span>
            <strong>{row.original.name}</strong>
          </Link>
        ),
      },
      {
        accessorKey: 'preferences',
        header: 'Preferences',
        cell: ({ row }) => (
          <div className="table-preferences">
            {row.original.preferences.map((s, i) => (
              <span key={s}>
                {i + 1}. {subteams.find((t) => t.id === s)?.name ?? s}
              </span>
            ))}
          </div>
        ),
      },
      {
        accessorKey: 'submittedAt',
        header: 'Submitted',
        cell: ({ getValue }) => (
          <span className="small muted">{formatDate(getValue<string>(), timezone)}</span>
        ),
      },
      {
        accessorKey: 'stage',
        header: 'Internal stage',
        cell: ({ getValue }) => (
          <span className={`badge ${getValue() === 'deliberation' ? 'green' : 'subtle'}`}>
            {getValue() === 'deliberation'
              ? 'Deliberation'
              : getValue() === 'decision_ready'
                ? 'Decision ready'
                : getValue() === 'interview'
                  ? 'Interview'
                  : 'Screening'}
          </span>
        ),
      },
      {
        id: 'progress',
        header: 'Reviews',
        cell: ({ row }) => (
          <div className="review-progress">
            <span
              className={row.original.completed === row.original.required ? 'complete-text' : ''}
            >
              {row.original.completed} / {row.original.required}
            </span>
            <span className="progress-pips" aria-hidden="true">
              {Array.from({ length: row.original.required }, (_, i) => (
                <span key={i} className={i < row.original.completed ? 'filled' : ''} />
              ))}
            </span>
          </div>
        ),
      },
      {
        id: 'reviewers',
        header: 'Assigned reviewers',
        cell: ({ row }) => (
          <div className="reviewer-avatars">
            {row.original.reviewers.map((r) => (
              <span key={r.id} className="avatar small-avatar" title={r.name}>
                {r.name
                  .split(' ')
                  .map((w) => w[0])
                  .join('')}
              </span>
            ))}
            {!row.original.reviewers.length && <span className="muted small">Unassigned</span>}
          </div>
        ),
      },
      {
        id: 'next',
        header: 'Next action',
        cell: ({ row }) => (
          <Link className="row-action" href={reviewHref(row.original.id, orgId, cycleId, returnTo)}>
            {myReviews
              ? row.original.myCompleted
                ? 'View review'
                : 'Review application'
              : row.original.unlocked
                ? 'Read evidence'
                : 'View application'}
            <ArrowUpRight size={14} />
          </Link>
        ),
      },
    ],
    [returnTo, subteams, myReviews, orgId, cycleId, timezone],
  );
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    autoResetPageIndex: false,
  });
  const outstanding = total - queue.myCompleted;
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyeline">
            {myReviews ? 'Your independent perspective' : 'Recruitment workspace'}
          </p>
          <h1>
            {myReviews ? 'My reviews' : 'Applications'}
            <span className="title-count">{total}</span>
          </h1>
          <p className="muted">
            {myReviews
              ? 'Read closely. Ground your evaluation in the application.'
              : 'Keep every application moving, one thoughtful review at a time.'}
          </p>
        </div>
        {queue.continueId && (
          <Link className="button" href={reviewHref(queue.continueId, orgId, cycleId, returnTo)}>
            Continue reviewing
            <ArrowUpRight size={16} />
          </Link>
        )}
      </div>
      {myReviews ? (
        <div className="attention-line">
          <CircleCheck size={17} />
          <span>
            {queue.myCompleted} of {total} reviews submitted. {outstanding} remaining.
          </span>
        </div>
      ) : (
        <div className="view-tabs" role="navigation" aria-label="Application views">
          {views.map((v) => (
            <button
              key={v.id}
              aria-current={f.view === v.id ? 'page' : undefined}
              onClick={() => set('view', v.id)}
            >
              {v.label}
              <span>{queue.views[v.id]}</span>
            </button>
          ))}
        </div>
      )}
      <div className="table-controls">
        <label className="search-input">
          <Search size={17} />
          <span className="sr-only">Search applicants</span>
          <input
            placeholder="Search applicants…"
            defaultValue={f.q}
            ref={search}
            onChange={(e) => {
              if (timer.current) clearTimeout(timer.current);
              const value = e.target.value;
              timer.current = setTimeout(() => set('q', value), 250);
            }}
          />
        </label>
        <label>
          <span className="sr-only">Subteam</span>
          <select
            aria-label="Filter by subteam"
            value={f.subteam}
            onChange={(e) => set('subteam', e.target.value)}
          >
            <option value="">All subteams</option>
            {subteams.map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Reviewer</span>
          <select
            aria-label="Filter by reviewer"
            value={f.reviewer}
            onChange={(e) => set('reviewer', e.target.value)}
          >
            <option value="">All reviewers</option>
            {queue.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <details className="filter-menu">
          <summary>
            <SlidersHorizontal size={16} />
            More filters
          </summary>
          <div className="filter-panel">
            <label>
              Internal stage
              <select value={f.stage} onChange={(e) => set('stage', e.target.value)}>
                <option value="">All stages</option>
                <option value="screening">Screening</option>
                <option value="deliberation">Deliberation</option>
              </select>
            </label>
            <label>
              Review completion
              <select value={f.completion} onChange={(e) => set('completion', e.target.value)}>
                <option value="">All reviews</option>
                <option value="complete">Complete</option>
                <option value="incomplete">Incomplete</option>
              </select>
            </label>
          </div>
        </details>
        <label className="sort-control">
          <span className="sr-only">Sort applications</span>
          <select
            aria-label="Sort applications"
            value={f.sort}
            onChange={(e) => set('sort', e.target.value)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </label>
      </div>
      {!myReviews && total > 0 && (
        <ScreeningAssignments
          key={params}
          orgId={orgId}
          cycleId={cycleId}
          hasRows={data.length > 0}
        />
      )}
      {data.length ? (
        <div className="table-scroll" role="region" aria-label="Application queue" tabIndex={0}>
          <table>
            {table.getHeaderGroups().map((group) => (
              <thead key={group.id}>
                <tr>
                  {!myReviews && <th scope="col">Select</th>}
                  {group.headers.map((h) => (
                    <th key={h.id}>{flexRender(h.column.columnDef.header, h.getContext())}</th>
                  ))}
                </tr>
              </thead>
            ))}
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.original.id}>
                  {!myReviews && (
                    <td>
                      {!row.original.unlocked &&
                        row.original.reviewers.length < row.original.required && (
                          <label className="screening-select">
                            <input
                              type="checkbox"
                              form="screening-selection"
                              name="applicationId"
                              value={row.original.id}
                            />
                            <span className="sr-only">
                              Select {row.original.name} for screening
                            </span>
                          </label>
                        )}
                    </td>
                  )}
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title={total ? 'No applications match these filters' : 'No applications to review yet'}
        >
          {total ? (
            <>
              Try another name or{' '}
              <Link
                className="text-button"
                onClick={() => {
                  if (timer.current) clearTimeout(timer.current);
                  if (search.current) search.current.value = '';
                }}
                href={`${pathname}?${new URLSearchParams({ org: orgId, cycle: cycleId, ...(myReviews ? { tab: 'reviews' } : {}) })}`}
              >
                Clear filters
              </Link>
              .
            </>
          ) : (
            emptyMessage
          )}
        </Empty>
      )}
      <div className="table-footer">
        <span aria-live="polite">
          {filtered
            ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filtered)} of ${filtered} applications`
            : '0 applications'}
        </span>
        <div>
          <button
            className="icon-button"
            aria-label="Previous page"
            disabled={page === 1 || pending}
            onClick={() => set('page', String(page - 1))}
          >
            <ChevronLeft size={18} />
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            className="icon-button"
            aria-label="Next page"
            disabled={page === pages || pending}
            onClick={() => set('page', String(page + 1))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </>
  );
}
