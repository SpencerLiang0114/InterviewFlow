# Application retention and deletion

InterviewFlow deletes application data 12 calendar months after a team closes its recruitment cycle, calculated in UTC. This covers drafts, submitted and withdrawn applications, and every review and decision stage. Closing records a server timestamp. Archiving preserves that timestamp. The application deadline controls submissions, while the team’s explicit **Close** action starts retention. An open cycle with an expired deadline still needs to be closed. An expired deadline can be extended while the cycle is open. Closed and archived cycles cannot reopen, and a new cycle has its own timestamp. Existing closures use the earliest transition in the lifecycle audit. For older rows without a recorded transition, the clock starts at migration time.

The purge leaves the cycle and organization configuration, staff records, and shared sign-in and profile intact. Deleting an interview assignment also erases its question snapshot, applicant source code, and judge results. The reusable team question stays in the bank. Application-level audit records are erased. Delivery events already linked to the application are erased. A webhook that arrives after erasure may leave opaque provider event IDs, a delivery status, and a timestamp without an application or recipient link in InterviewFlow.

## Maintenance setup

Apply the migration and provision a dedicated PostgreSQL login. Grant it `interviewflow_retention` and set its password through your database credential workflow. Use a direct or session-mode connection with TLS in hosted environments. The role can call the bounded private maintenance functions. The app, public API, and notification worker credentials cannot run them.

Set these values in the maintenance runtime. Local testing can use an ignored `.env.retention.local` file.

| Variable | Purpose |
| --- | --- |
| `RETENTION_DATABASE_URL` | Connection string for the maintenance login |
| `RETENTION_SUPABASE_URL` | Supabase URL for the same database and Storage project |
| `RETENTION_STORAGE_SECRET_KEY` | Server secret for deleting private résumé objects via Storage |
| `RETENTION_LEDGER_PATH` | Absolute path to a ledger on encrypted, durable storage outside the database restore boundary |

Keep ledger files readable and writable only by the maintenance account. Use a dedicated ledger for each environment. Keep maintenance credentials out of application and notification-worker environments.

Run `pnpm retention preview` to report up to 25 eligible applications and 25 outstanding file cleanup jobs. Schedule `pnpm retention run` hourly in the maintenance runtime, or invoke it as a one-shot. Each run takes at most 25 applications and 25 cleanup jobs, removing up to 100 objects per job. Review the report and repeat or let the next run pick up remaining work. A busy application is deferred until a delivery or upload reservation expires. A failed run exits nonzero and leaves unfinished jobs available for retry.

## Verified applicant request

1. Confirm the requester controls the application's verified email using the team’s established verification process. Identify the matching Supabase user ID and the organization named in the request. Record the verification and organization scope in the restricted request record.
2. Run `pnpm retention request-preview <organization-uuid> <applicant-uuid>`. This looks across all cycles in that organization, including currently open ones.
3. Run `pnpm retention request <organization-uuid> <applicant-uuid>`. Repeat the scoped command until preview reports zero candidates and zero outstanding file jobs. Confirm completion after checking any copies the team previously exported and any external delivery records.
4. For recent messages already handed to Resend, locate affected email IDs before erasure if the request requires early removal. Resend handles individual message removal through support. Recipient mailbox copies remain with their recipients. Local email capture holds test data and should be cleared with the local test environment. [Resend retention and individual email removal](https://resend.com/security/gdpr)

The database transaction locks the application, waits by deferring if a dispatch or upload reservation is active, then removes queued and failed notifications and delivery data, application audit records, decisions, interview evaluations, discussion, reviews, assignments, workflow, and the application itself. The immutable review trigger permits deletion only through a privileged transaction with a matching cleanup record. The deletion ledger entry is flushed before the database transaction commits. The same transaction enqueues the full résumé prefix, covering selected and unreferenced files. The next phase removes objects via the Storage API and clears the job once the prefix is empty. A repeat run can complete storage work after a failure. [Supabase Storage deletion](https://supabase.com/docs/guides/storage/management/delete-objects)

## Backups and restoration

For the pilot, expire all restorable database snapshots, PITR history, and any separate résumé backup copies within 30 days. Verify the hosted plan and the expiry settings for manually exported copies before enabling the pilot. Supabase database backups contain résumé metadata. A separate object backup needs its own expiry. [Supabase database backups](https://supabase.com/docs/guides/platform/backups)

The encrypted ledger contains application, organization, and applicant UUIDs, a reason, and the recorded time. These UUIDs are sensitive because an older backup can link them to a person. Keep entries until every recovery point that could restore the corresponding data has expired. Rotate and expire ledger copies on that same basis. A ledger write can survive an interrupted database commit, so replay every applicable entry.

1. Restore in isolation with applicant and staff access, uploads, and outbound delivery disabled. Apply any missing migrations and re-establish maintenance login credentials.
2. Use the independent ledger to replay all removals that could be undone by the database or object-storage recovery points. For each entry run `pnpm retention replay <organization-uuid> <applicant-uuid> <application-uuid>` against the restored environment. Replay targets the recorded application and will also clear its résumé prefix if the database row is already gone. Repeat deferred or failed jobs.
3. Run `pnpm retention run` to catch up on closures and drain remaining file jobs. Check the ledger against the restored application rows and résumé prefixes before restoring access or enabling notifications.
