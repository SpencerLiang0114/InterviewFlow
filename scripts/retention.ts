import { createClient } from '@supabase/supabase-js';
import { open } from 'node:fs/promises';
import postgres from 'postgres';
import { z } from 'zod';
import type { Database } from '../src/lib/database.types';
import { resumeBucket } from '../src/modules/applications/resumes';

type Application = { application_id: string; organization_id: string; applicant_id: string };

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the maintenance environment.`);
  return value;
}

async function recordDeletion(application: Application, reason: string) {
  const file = await open(required('RETENTION_LEDGER_PATH'), 'a', 0o600);
  try {
    if ((await file.stat()).mode & 0o077)
      throw new Error('Restrict access to the deletion ledger.');
    await file.writeFile(
      JSON.stringify({ ...application, reason, recorded_at: new Date() }) + '\n',
    );
    await file.sync();
  } finally {
    await file.close();
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const request = command === 'request' || command === 'request-preview';
  const replay = command === 'replay';
  const preview = command === 'preview' || command === 'request-preview';
  if (
    (!request && !replay && !preview && command !== 'run') ||
    args.length !== (replay ? 3 : request ? 2 : 0) ||
    args.some((id) => !z.uuid().safeParse(id).success)
  ) {
    throw new Error(
      'Use pnpm retention preview, run, request-preview <org> <applicant>, request <org> <applicant>, or replay <org> <applicant> <application>.',
    );
  }
  const [organizationId = null, applicantId = null, applicationId = null] = args;
  const mode = replay ? 'replay' : request ? 'request' : 'expired';
  const sql = postgres(required('RETENTION_DATABASE_URL'), {
    max: 1,
    connect_timeout: 10,
    connection: { statement_timeout: 15_000, lock_timeout: 5_000 },
  });
  try {
    const candidates =
      replay && applicationId && organizationId && applicantId
        ? [
            {
              application_id: applicationId,
              organization_id: organizationId,
              applicant_id: applicantId,
            },
          ]
        : await sql<
            Application[]
          >`select * from private.retention_candidates(${organizationId}, ${applicantId})`;
    const pending = () => sql<Application[]>`
      select application_id, organization_id, applicant_id
      from private.retention_pending(${organizationId}, ${applicantId}, ${applicationId})
    `;
    if (preview) {
      console.log({
        candidates: candidates.length,
        pendingFiles: (await pending()).length,
        limit: 25,
      });
      return;
    }

    const storage = createClient<Database>(
      required('RETENTION_SUPABASE_URL'),
      required('RETENTION_STORAGE_SECRET_KEY'),
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(30_000) }),
        },
      },
    ).storage.from(resumeBucket);
    const report = { deleted: 0, deferred: 0, cleanupCompleted: 0, cleanupDeferred: 0, failed: 0 };
    for (const application of candidates) {
      try {
        const result = await sql.begin(async (tx) => {
          const [{ status }] = await tx<{ status: string }[]>`
            select private.erase_application(
              ${application.application_id}, ${application.organization_id},
              ${application.applicant_id}, ${mode}
            ) as status
          `;
          if (status === 'deleted' && !replay) await recordDeletion(application, mode);
          return status;
        });
        if (result === 'deleted') report.deleted++;
        if (result === 'busy') report.deferred++;
      } catch {
        report.failed++;
      }
    }

    for (const { application_id } of await pending()) {
      try {
        const files = await sql<{ name: string }[]>`
          select name from private.retention_objects(${application_id})
        `;
        if (files.length) {
          const { error } = await storage.remove(files.map(({ name }) => name));
          if (error) throw new Error('Storage removal failed.');
        }
        const [{ cleared }] = await sql<{ cleared: boolean }[]>`
          select private.finish_retention_cleanup(${application_id}) as cleared
        `;
        if (cleared) report.cleanupCompleted++;
        else report.cleanupDeferred++;
      } catch {
        report.failed++;
      }
    }
    console.log(report);
    if (report.failed)
      throw new Error('Some deletions failed. Check maintenance configuration and retry.');
  } finally {
    await sql.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error && error.constructor === Error
      ? error.message
      : 'Retention command failed. Check maintenance credentials and connectivity.',
  );
  process.exitCode = 1;
});
