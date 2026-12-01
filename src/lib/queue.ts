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

export function stageLabel(stage: string, published: boolean) {
  if (published) return 'Published';
  if (stage === 'decision_ready') return 'Decision ready';
  if (stage === 'interview') return 'Interview';
  if (stage === 'deliberation') return 'Screening complete';
  return 'Screening';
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
    page: Number.isInteger(page) && page > 0 ? Math.min(page, 2_147_483_647) : 1,
  };
}
export const views = [
  { id: 'all', label: 'All submitted' },
  { id: 'unassigned', label: 'Needs assignment' },
  { id: 'awaiting', label: 'Awaiting reviews' },
  { id: 'ready', label: 'Screening complete' },
  { id: 'interview', label: 'Interviews' },
  { id: 'pending', label: 'Decision pending' },
  { id: 'published', label: 'Published' },
] as const;
