import type postgres from 'postgres';
import type { CodingMode, JudgeResult } from '../../src/modules/coding/judge-model';
import { judge } from './sandbox';

type DB = postgres.Sql | postgres.TransactionSql;
type Job = {
  id: string;
  source: string;
  mode: CodingMode;
  examples: { input: string; output: string }[];
  private_cases: { input: string; output: string }[];
};

// A new worker supersedes only an expired lease. Old work keeps its original worker ID.
export async function pulse(db: DB, instance: string) {
  const rows = await db`insert into private.coding_worker(singleton,instance_id,online_until)
    values(true,${instance},clock_timestamp() + interval '12 seconds') on conflict(singleton)
    do update set instance_id = excluded.instance_id, online_until = excluded.online_until
    where (coding_worker.instance_id = excluded.instance_id and coding_worker.online_until > clock_timestamp())
       or (coding_worker.instance_id <> excluded.instance_id and coding_worker.online_until <= clock_timestamp())
    returning singleton`;
  return rows.length > 0;
}

export async function processNext(db: DB, instance: string) {
  const [job] = await db<Job[]>`with next_job as (
      select r.id,q.examples,case when r.mode = 'submit' then q.private_cases else '[]'::jsonb end as private_cases
      from private.coding_runs r join private.live_coding_assignments l using(assignment_id)
      join public.interview_coding_questions q using(assignment_id)
      where r.worker_id = ${instance} and r.status = 'queued' and r.expires_at > clock_timestamp()
      and exists (select 1 from private.coding_worker w where w.instance_id = r.worker_id and w.online_until > clock_timestamp())
      order by r.created_at limit 1 for update of r skip locked
    ) update private.coding_runs r set status = 'running', expires_at = clock_timestamp() + interval '4 minutes'
    from next_job j where r.id = j.id returning r.id,r.source,r.mode,j.examples,j.private_cases`;
  if (!job) return false;
  let result: JudgeResult | null = null;
  try {
    result = await judge(job.source, job.mode, job.examples, job.private_cases);
  } catch {
    // Infrastructure failures are retryable. Docker and program diagnostics stay out of worker logs.
  }
  await db`update private.coding_runs r set status = ${result ? 'completed' : 'unavailable'},
      result = ${result ? db.json(result) : null}
    where r.id = ${job.id} and r.worker_id = ${instance} and r.status = 'running'
      and r.expires_at > clock_timestamp()
      and exists (select 1 from private.live_coding_assignments l where l.assignment_id = r.assignment_id)
      and exists (select 1 from private.coding_worker w where w.instance_id = r.worker_id and w.online_until > clock_timestamp())`;
  return true;
}
