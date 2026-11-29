import type postgres from 'postgres';
import type {
  CodingLanguage,
  CodingMode,
  JudgeResult,
} from '../../src/modules/coding/judge-model.js';
import { judge } from './sandbox.js';

type DB = postgres.Sql | postgres.TransactionSql;
type Job = {
  id: string;
  source: string;
  language: CodingLanguage;
  mode: CodingMode;
  driver_code: string;
  comparison: string;
  examples: { input: string; output: string }[];
  private_cases: { input: string; output: string }[];
};

// A new worker supersedes only an expired lease. Old work keeps its original worker ID.
export async function pulse(db: DB, instance: string) {
  const [row] = await db`select private.judge_pulse(${instance}) as held`;
  return row.held === true;
}

export async function processNext(db: DB, instance: string) {
  const [job] = await db<Job[]>`select * from private.judge_claim(${instance})`;
  if (!job) return false;
  let result: JudgeResult | null = null;
  try {
    result = await judge(
      job.source,
      job.mode,
      job.examples,
      job.private_cases,
      job.driver_code,
      job.comparison,
      job.language,
    );
  } catch {
    // Infrastructure failures are retryable. Docker and program diagnostics stay out of worker logs.
  }
  await db`select private.judge_finish(${instance}, ${job.id}, ${result ? db.json(result) : null})`;
  return true;
}
