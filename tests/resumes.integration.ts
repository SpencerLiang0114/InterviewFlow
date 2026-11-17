import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Sql } from 'postgres';
import { CYCLE, draft, ORG, OTHER_CYCLE } from '../scripts/fixtures';
import type { Database, Json } from '../src/lib/database.types';
import { RESUME_LIMIT_BYTES, RESUME_TYPE } from '../src/lib/resume';
import {
  pruneApplicationResumes,
  readResumeUpload,
  resumeBucket,
  resumeObjectName,
} from '../src/modules/applications/resumes';
import { login, url } from './auth';
import { resumePdf } from './resume-fixture';

function ok<T>(result: { data: T; error: unknown }): T {
  assert.equal(result.error, null, JSON.stringify(result.error));
  return result.data;
}

export async function testApplicationResumes(
  sql: Sql,
  lead: SupabaseClient<Database>,
  reviewer: Awaited<ReturnType<typeof login>>,
  foreignLead: SupabaseClient<Database>,
  unassigned: SupabaseClient<Database>,
  otherApplicant: Awaited<ReturnType<typeof login>>,
) {
  const pdf = resumePdf('first version');
  const checkUpload = (body: Buffer, mime = RESUME_TYPE, length?: number) =>
    readResumeUpload(
      new Request('http://localhost/resume', {
        method: 'POST',
        body: new Uint8Array(body),
        headers: {
          'Content-Type': mime,
          ...(length === undefined ? {} : { 'Content-Length': String(length) }),
        },
      }),
    );
  assert.deepEqual(await checkUpload(pdf), { bytes: pdf });
  assert.match(JSON.stringify(await checkUpload(pdf, 'image/png')), /415/);
  assert.match(JSON.stringify(await checkUpload(Buffer.from('%PDF-1.4\ntruncated'))), /415/);
  assert.match(
    JSON.stringify(await checkUpload(Buffer.from('%PDF-1.4\nstartxref\n1\n%%EOF'))),
    /415/,
  );
  assert.match(JSON.stringify(await checkUpload(pdf, RESUME_TYPE, RESUME_LIMIT_BYTES + 1)), /413/);
  assert.match(JSON.stringify(await checkUpload(Buffer.alloc(RESUME_LIMIT_BYTES + 1))), /413/);
  console.log('PASS résumé upload accepts a PDF, validates its bytes and enforces the body limit');

  const admin = createClient<Database>(url, process.env.SUPABASE_RESUME_SECRET_KEY!, {
    auth: { persistSession: false },
  });
  const files = admin.storage.from(resumeBucket);
  const owner = await login(`resume-${randomUUID()}@example.test`);
  const ownerId = owner.user.id;
  const app =
    ok(await owner.client.rpc('start_application', { p_cycle_id: CYCLE })) ??
    assert.fail('Missing application ID');
  const otherApp = ok(
    await otherApplicant.client.rpc('start_application', { p_cycle_id: OTHER_CYCLE }),
  );
  assert.ok(otherApp);
  const selected = (client: SupabaseClient<Database>) =>
    client
      .from('applications')
      .select('resume_id,snapshot,draft,revision')
      .eq('id', app)
      .maybeSingle();
  const attach = (resumeId?: string) =>
    admin.rpc('set_application_resume', {
      p_id: app,
      p_applicant_id: ownerId,
      ...(resumeId ? { p_resume_id: resumeId } : {}),
    });
  async function upload(bytes = pdf, applicationId = app, applicantId = ownerId) {
    const id = randomUUID();
    const name = resumeObjectName(applicantId, applicationId, id);
    ok(await files.upload(name, bytes, { contentType: RESUME_TYPE, upsert: false }));
    return { id, name, bytes };
  }
  const detach = await attach();
  assert.equal(detach.error, null);
  const first = await upload();
  const foreign = await upload(pdf, otherApp, otherApplicant.user.id);
  assert.ok((await owner.client.storage.from(resumeBucket).download(first.name)).error);
  assert.ok(
    (
      await otherApplicant.client.storage.from(resumeBucket).upload(first.name, pdf, {
        contentType: RESUME_TYPE,
        upsert: true,
      })
    ).error,
  );
  assert.ok((await foreignLead.storage.from(resumeBucket).createSignedUrl(first.name, 300)).error);
  assert.ok(
    (
      await owner.client.rpc('set_application_resume', {
        p_id: app,
        p_applicant_id: ownerId,
        p_resume_id: first.id,
      })
    ).error,
  );
  assert.ok((await foreignLead.rpc('orphaned_application_resumes')).error);
  assert.equal((await attach(foreign.id)).error?.code, 'IF003');
  assert.equal((await attach(randomUUID())).error?.code, 'IF003');
  assert.equal(
    (
      await admin.rpc('set_application_resume', {
        p_id: app,
        p_applicant_id: otherApplicant.user.id,
        p_resume_id: first.id,
      })
    ).error?.code,
    'IF002',
  );
  assert.equal(ok(await selected(lead)), null);
  assert.equal(ok(await selected(foreignLead)), null);
  assert.equal(ok(await selected(otherApplicant.client)), null);
  console.log(
    'PASS draft résumé paths are private and forged or cross-owner references are rejected',
  );

  const answers = draft(17);
  const saved = ok(
    await owner.client.rpc('save_application', {
      p_id: app,
      p_revision: 0,
      p_data: answers as Json,
    }),
  );
  assert.ok(saved);
  ok(await attach(first.id));
  assert.equal(ok(await selected(owner.client))?.resume_id, first.id);
  ok(await attach());
  assert.equal(ok(await selected(owner.client))?.resume_id, null);
  const replaced = await upload(resumePdf('replacement'));
  ok(await attach(replaced.id));
  assert.deepEqual(ok(await selected(owner.client))?.draft, answers);

  const submit = (resumeId: string) =>
    owner.client.rpc('submit_application', {
      p_id: app,
      p_revision: saved.revision,
      p_resume_id: resumeId,
    });
  assert.equal((await submit(first.id)).error?.code, 'IF001');
  const competitor = await upload(resumePdf('concurrent replacement'));
  const [submission, replacement] = await Promise.all([submit(replaced.id), attach(competitor.id)]);
  let frozen = replaced;
  let orphan = competitor;
  if (submission.error) {
    assert.equal(submission.error.code, 'IF001');
    assert.equal(replacement.error, null);
    frozen = competitor;
    orphan = replaced;
  } else {
    assert.equal(replacement.error?.code, 'IF002');
  }
  const receipt = ok(await submit(frozen.id));
  assert.ok(receipt);
  assert.deepEqual((receipt.snapshot as { attachments: string[] }).attachments, [frozen.id]);
  assert.equal((await attach()).error?.code, 'IF002');
  await assert.rejects(
    sql`update public.applications set resume_id=${first.id} where id=${app}`,
    /immutable/,
  );
  assert.equal(ok(await selected(lead))?.resume_id, frozen.id);
  assert.equal(ok(await selected(foreignLead)), null);
  assert.equal(ok(await selected(unassigned)), null);
  assert.equal(ok(await selected(reviewer.client)), null);

  await sql`insert into public.review_assignments(organization_id,application_id,reviewer_id)
    values(${ORG},${app},${reviewer.user.id})`;
  assert.equal(ok(await selected(reviewer.client))?.resume_id, frozen.id);
  await sql`update public.review_assignments set state='revoked'
    where application_id=${app} and reviewer_id=${reviewer.user.id}`;
  assert.equal(ok(await selected(reviewer.client)), null);
  ok(await owner.client.rpc('withdraw_application', { p_id: app }));
  assert.equal(ok(await selected(lead)), null);
  assert.equal(ok(await selected(owner.client))?.resume_id, frozen.id);
  console.log(
    'PASS résumé selection freezes on submit and staff access follows current assignments and withdrawal',
  );

  const recent = await upload();
  const attachedDraft = await upload(pdf, otherApp, otherApplicant.user.id);
  ok(
    await admin.rpc('set_application_resume', {
      p_id: otherApp,
      p_applicant_id: otherApplicant.user.id,
      p_resume_id: attachedDraft.id,
    }),
  );
  const old = [first.name, frozen.name, orphan.name, foreign.name, attachedDraft.name];
  // Advance object age without changing the body or object key in the storage backend.
  await sql`update storage.objects set created_at=now()-interval '2 hours'
    where bucket_id=${resumeBucket} and name=any(${old})`;
  assert.equal(
    (
      await admin.rpc('set_application_resume', {
        p_id: otherApp,
        p_applicant_id: otherApplicant.user.id,
        p_resume_id: foreign.id,
      })
    ).error?.code,
    'IF003',
  );
  assert.equal(await pruneApplicationResumes(admin), 3);
  for (const name of [first.name, orphan.name, foreign.name]) {
    assert.ok((await files.download(name)).error);
  }
  for (const object of [frozen, attachedDraft, recent]) {
    const file = ok(await files.download(object.name));
    assert.ok(file);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), object.bytes);
  }
  assert.equal(await pruneApplicationResumes(admin), 0);
  await sql`delete from public.applications where id=${otherApp}`;
  assert.equal(await pruneApplicationResumes(admin), 1);
  assert.ok((await files.download(attachedDraft.name)).error);
  assert.equal(await pruneApplicationResumes(admin), 0);
  console.log(
    'PASS cleanup retries safely, protects live references, and removes files after application deletion',
  );
}
