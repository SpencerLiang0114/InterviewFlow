# Hosted release runbook

Use this runbook for a future hosted rollout. For a release on one computer, follow the [local deployment guide](local-deployment.md). Prior staging results are in the [release history](PLAN.md#hosted-release-history-19).

## Environments and ownership

| Environment | Vercel project             | Supabase target                    | Data                                              |
| ----------- | -------------------------- | ---------------------------------- | ------------------------------------------------- |
| Staging     | `interviewflow-staging`    | Dedicated hosted staging project   | Fictional organizations and controlled mailboxes  |
| Production  | `interviewflow-production` | Separate hosted production project | Pilot organizations and applicants after sign-off |

Use the Production environment **within each Vercel project** for its stable HTTPS origin. Keep runtime credentials scoped to that project's Production environment. Use Node.js 24 and the repository's pnpm version. Release from a clean checkout of the selected SHA with an explicit Vercel project target. Keep automatic Git deployments disconnected if releasing through this procedure. Record the Vercel scope, project ID, stable origin, Supabase project ref, and sender addresses in the environment inventory.

The release operator owns CI, target selection, the deployment record, and rollback. The database operator owns migration credentials, backups, the retention login, and database recovery. The email operator owns DNS verification, SMTP, sender keys, and webhook delivery. The runtime operator owns the worker schedules, their logs, and the encrypted deletion ledger. Record a named owner and backup for each role in the release record before inviting pilot users.

## Provider and runtime setup

1. Set Supabase Auth's **Site URL** to that environment's stable HTTPS origin. Any required redirect entries should use the same exact origin and intended paths. Keep email Auth enabled with email confirmation and use the OTP template, dedicated SMTP sending key, 600-second expiry, and limits in the [delivery](notification-delivery.md#supabase-auth-otp) and [rate-limit](rate-limits.md#hosted-auth) runbooks. Next.js Server Actions use the same-origin default. Use the stable app hostname for browser actions and notification links.
2. Apply the migrations below. Verify `application-resumes` is private, its limit is 3 MiB, and its MIME allowlist is `application/pdf`. Set the app's server key and public credentials for this same project. [Résumé storage](resume-storage.md)
3. Verify the Resend sending domain, separate SMTP and outbox sending keys, and use distinct senders for staging and production. Deploy and configure the signature-verified `resend-delivery` Edge Function using the [delivery runbook](notification-delivery.md#hosted-setup). Test and record one signed delivery update for each environment before accepting real recipients.
4. Deploy the Node.js worker scripts from the same release SHA on a scheduler with durable storage. Use separate process credentials and environment files for staging and production. Use a dedicated `interviewflow_retention` login over verified TLS and a per-environment deletion ledger. [Retention runbook](retention.md#maintenance-setup)
5. For coding interviews, apply all current migrations and start the persistent judge with its dedicated PostgreSQL login. Verify example runs and submissions in C++20, Python 3 and Java against the same environment the web app uses. [Judge deployment](coding-judge.md#run-on-a-server)

| Runtime                        | Environment variables                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Next.js browser build          | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                                                   |
| Next.js server                 | `SUPABASE_RESUME_SECRET_KEY` in addition to the two public variables                                                                 |
| Coding judge                   | `JUDGE_DATABASE_URL` for the restricted judge login, `DOCKER_SOCKET_GID` for the dedicated host's socket                             |
| Notification worker            | `OUTBOX_TRANSPORT=resend`, `OUTBOX_APP_ORIGIN`, `OUTBOX_SUPABASE_URL`, `OUTBOX_SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `OUTBOX_FROM` |
| Retention runner               | `RETENTION_DATABASE_URL`, `RETENTION_SUPABASE_URL`, `RETENTION_STORAGE_SECRET_KEY`, `RETENTION_LEDGER_PATH`                          |
| Orphan résumé sweep            | `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_RESUME_SECRET_KEY`, bound to the maintenance runtime's storage key                          |
| Supabase Edge Function secrets | `RESEND_WEBHOOK_SECRET`, `RESEND_WEBHOOK_FROM`                                                                                       |
| Operator shell only            | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` for migrations or `DATABASE_URL` for organization bootstrap                          |

Issue a separate Supabase server key for each runtime that uses one so it can be rotated independently. Supabase secret keys still carry `service_role` privileges. Store them in the relevant runtime's secret store. Keep the Resend API key domain-scoped and sending-only. Keep the database administrator credential in the operator secret store and the worker and maintenance secrets outside Vercel. The only `NEXT_PUBLIC_` values are the Supabase URL and publishable key.

| Schedule           | Command                                          | Verification                                                                                                                                                                                          |
| ------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every minute       | `pnpm worker:once`                               | Two consecutive scheduled runs appear in restricted logs. A staging message advances through accepted and delivered.                                                                                  |
| Hourly             | `pnpm retention run`                             | Run `pnpm retention preview` first. Confirm a successful scheduled run, then verify that a fictional eligible application and its PDF are removed and that the encrypted ledger records the deletion. |
| Hourly             | `pnpm resumes:prune`                             | Confirm the sweep removes a stale unreferenced object and preserves the current PDF.                                                                                                                  |
| Every five minutes | Supabase Cron `expire-interviewflow-rate-limits` | Confirm the active job and a successful run in Supabase Cron after migration 019.                                                                                                                     |

Run each command from the deployed checkout with the frozen dependencies installed and runtime secrets injected by the scheduler. Serialize instances of each job per environment. Alert the runtime operator on missing runs, nonzero exits, an aging outbox, or repeated deferred cleanup. Keep Next.js, worker, maintenance, and Supabase logs restricted. Follow the [diagnostic runbook](activity-diagnostics.md) to correlate failures by reference or event ID.

## Migrate and release

1. Record the release SHA, green GitHub **Verify** run for that SHA, workstream owners, and the last known good deployment. Run `pnpm install --frozen-lockfile` in a clean checkout without local `.env` files. Set `SUPABASE_REF`, `VERCEL_SCOPE`, and `VERCEL_PROJECT` to the verified target names or IDs in the operator shell. Stop scheduled jobs for the target and let in-flight work finish. Record a recoverable database point and the associated object-storage recovery point for an existing environment.
2. With the operator's Supabase CLI credentials, inspect the migration history and dry run. On a fresh hosted staging database, compare the dry run with the full ordered list in `supabase/migrations/`, including the coding judge migration. For the upgrade rehearsal, use a separate staging-only database initialized from the previous release with fictional test data created through the app. Check that only the expected pending migrations appear and that existing applications and review evidence survive the upgrade. Use versioned migrations for both rehearsals. Keep `supabase/seed.sql`, `--include-seed`, and database resets confined to local verification.

   ```sh
   pnpm exec supabase migration list --remote="$SUPABASE_REF"
   pnpm exec supabase db push --remote="$SUPABASE_REF" --dry-run
   pnpm exec supabase db push --remote="$SUPABASE_REF" --yes
   pnpm exec supabase migration list --remote="$SUPABASE_REF"
   pnpm exec supabase functions deploy resend-delivery --remote="$SUPABASE_REF" --yes
   ```

3. Compare Vercel environment variable names and the configured Supabase project ref with the inventory. Deploy the staging SHA to the staging project's stable origin. Record the deployment ID and revision. Use the same commit after staging sign-off when repeating the sequence for production. Use `--skip-domain` for a production candidate while inspecting it, then promote its deployment ID explicitly. [Vercel deployments](https://vercel.com/docs/deployments)

   ```sh
   vercel env ls --scope "$VERCEL_SCOPE" --project "$VERCEL_PROJECT" --environment production
   DEPLOYMENT_URL=$(vercel deploy --scope "$VERCEL_SCOPE" --project "$VERCEL_PROJECT" --prod \
     --skip-domain --meta releaseSha="$(git rev-parse HEAD)")
   vercel inspect "$DEPLOYMENT_URL" --scope "$VERCEL_SCOPE"
   ```

   Check the public guide and sign-in page on the candidate URL. After verifying the target and commit, run `vercel promote "$DEPLOYMENT_URL" --scope "$VERCEL_SCOPE"`. Use the promoted staging origin for OTP and email links. [Vercel staged deployment](https://vercel.com/docs/cli/deploying-from-cli)

4. Resume jobs for the deployed SHA once the app and provider configuration are healthy. Confirm the first runs against the selected target. Perform the smoke checks below on staging and repeat a controlled login and operator health check on production before the pilot opens.

## Staging smoke and release evidence

- **Real OTP and staff invitation.** Verify signup and returning-user OTP delivery at `/sign-in` using controlled inboxes. With the target's `DATABASE_URL` injected into the operator shell, run `pnpm exec tsx scripts/bootstrap.ts organization "$TEAM_SLUG" "$TEAM_NAME" "$VERIFIED_OWNER_EMAIL"`. Create a fictional cycle and invite two controlled reviewer accounts. Open the email link, sign in, and redeem one invitation only once.
- **Application and private PDF.** Submit a fictional application with a PDF. Follow the real receipt email. Verify the applicant and authorized staff can download the PDF with `Cache-Control: private, no-store`. Verify a signed-out browser, another applicant, and a reviewer after revocation cannot download it. Verify the bucket blocks direct anonymous access.
- **Interview and communications.** Open the Interview Guide from the public cycle. Release a coding question, submit a solution, and check its language, source and verdict as the interviewer. After publication, have a designated reviewer copy each outcome’s Bcc list and compare it with the cycle’s latest published decisions.
- **Decision and delivery.** Submit two immutable screening reviews, mark the application decision-ready, then draft and publish a decision. Verify the applicant reads only the published outcome and message from the real email link. Confirm acceptance and signed delivery for the receipt, invitation, and decision. [Delivery smoke matrix](notification-delivery.md#staging-verification)
- **Limits and operations.** Verify provider and application rate limits using controlled sessions, confirm the rate-limit and maintenance jobs ran, and find a redacted diagnostic by correlation or event ID. [Rate-limit checks](rate-limits.md#verify-before-the-pilot)
- **Environment and browser assets.** Check the staging and production Supabase project refs, app origins, senders, and job credentials against the inventory. Scan browser assets from the staged build with `node scripts/check-client-bundle.mjs <downloaded-static-assets>` and inject the staging `SUPABASE_RESUME_SECRET_KEY` through the operator secret store. CI uses the same check with its local build key. Inspect deployment configuration to verify that worker, migration, and maintenance credentials are absent from the Next.js environment.

Record the SHA, CI run URL, Vercel deployment IDs and origins, staging migration lists, smoke results, and scheduled-job timestamps on [issue #19](https://github.com/SpencerLiang0114/InterviewFlow/issues/19). Redact credentials, OTPs, applicant details, and direct links to private files.

## Rollback and recovery

Pause affected jobs and close traffic to the affected environment if an incident threatens applicant data. For an application-only failure, roll back to the previous compatible deployment from Vercel and redeploy the matching scheduler code. Check environment settings and key validity for the rolled-back deployment. Keep applied database migrations intact. Use a forward corrective migration when older code cannot run against the current schema. [Vercel instant rollback](https://vercel.com/docs/instant-rollback)

For data loss or corruption, use the isolated database and object restore procedure in the [retention runbook](retention.md#backups-and-restoration). Replay the independent deletion ledger and reconcile notifications against provider acceptance before resuming sends. Resume traffic only after verifying permissions, PDFs, and the expected published decisions. The end-to-end database and object restore rehearsal is tracked in [issue #20](https://github.com/SpencerLiang0114/InterviewFlow/issues/20).
