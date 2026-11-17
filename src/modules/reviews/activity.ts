import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

export const activityPageSize = 25;

export function activityPage(value: string | string[] | undefined) {
  return typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value)
    ? Math.min(Number(value), 2_147_483_647)
    : 1;
}

export async function readActivity(
  db: SupabaseClient<Database>,
  orgId: string,
  page: number,
  applicationId?: string,
) {
  const { data, error } = await db.rpc('activity_timeline', {
    p_org_id: orgId,
    p_application_id: applicationId,
    p_page: page,
  });
  if (error) throw new Error('Unable to load activity.');
  return data;
}
