import type { StaffRow } from '@/modules/reviews/service';
export type SearchParams = Record<string, string | string[] | undefined>;

export function staffHref(path: string, params: SearchParams) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) query.append(key, item);
    } else if (value !== undefined) {
      query.set(key, value);
    }
  }
  return query.size ? `${path}?${query}` : path;
}

export function reviewHref(id: string, org: string, cycle: string, from: string) {
  return staffHref(`/review/${id}`, { org, cycle, from });
}

export type Filters = {
  view: string;
  q: string;
  subteam: string;
  stage: string;
  reviewer: string;
  completion: string;
  sort: string;
  page: number;
};
export function readFilters(params: URLSearchParams): Filters {
  const page = Number(params.get('page') ?? 1);
  return {
    view: params.get('view') ?? 'all',
    q: params.get('q') ?? '',
    subteam: params.get('subteam') ?? '',
    stage: params.get('stage') ?? '',
    reviewer: params.get('reviewer') ?? '',
    completion: params.get('completion') ?? '',
    sort: params.get('sort') ?? 'newest',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}
export const views = [
  { id: 'all', label: 'All submitted' },
  { id: 'unassigned', label: 'Needs assignment' },
  { id: 'awaiting', label: 'Awaiting reviews' },
  { id: 'ready', label: 'Ready to discuss' },
  { id: 'pending', label: 'Decision pending' },
];
export function inView(row: StaffRow, view: string) {
  if (view === 'unassigned') return row.assigned < row.required;
  if (view === 'awaiting') return row.assigned === row.required && row.completed < row.required;
  if (view === 'ready') return row.unlocked && row.stage === 'deliberation';
  if (view === 'pending') return row.stage === 'decision_ready';
  return true;
}
export function filterRows(rows: StaffRow[], f: Filters) {
  return rows
    .filter(
      (r) =>
        inView(r, f.view) &&
        r.name.toLowerCase().includes(f.q.toLowerCase()) &&
        (!f.subteam || r.preferences.includes(f.subteam)) &&
        (!f.stage || r.stage === f.stage) &&
        (!f.reviewer || r.reviewers.some((m) => m.id === f.reviewer)) &&
        (!f.completion ||
          (f.completion === 'complete' ? r.completed === r.required : r.completed < r.required)),
    )
    .sort((a, b) =>
      f.sort === 'name'
        ? a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
        : (f.sort === 'oldest'
            ? a.submittedAt.localeCompare(b.submittedAt)
            : b.submittedAt.localeCompare(a.submittedAt)) || a.id.localeCompare(b.id),
    );
}
