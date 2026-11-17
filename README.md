# InterviewFlow

A recruitment workspace for student teams. Milestone 1 connects real email OTP authentication, persistent applications, and two independent reviews. The included teams and applicants are fictional.

## Run locally

Requirements: Node.js 24+, pnpm 10.32.1, and a running Docker engine. No hosted credentials or real email delivery are needed for local development.

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm local:env
pnpm dev
```

Open [the application page](http://127.0.0.1:3000/teams/fieldwork/fall-2026). Sign in with an `example.test` address and read its actual OTP in [the local email inbox](http://127.0.0.1:54324). Local email stays in this inbox; it is not sent to recipients.

The generated `.env.local` and `.env.worker.local` are ignored. Ordinary application requests use only the publishable key plus the caller’s session. The database administrator connection is confined to fixture tests and the explicitly invoked bootstrap script. The worker reads privileged credentials from its separate environment.

## Try the whole first milestone

1. Sign in with a new fictional address such as `new-applicant@example.test`. Complete the form, review the full copy, and explicitly submit.
2. Sign in as `lead@example.test`, open **Applications**, select the new submission, and choose **Preview screening assignments**. Choose Nora Ellis and Eli Park for the two slots, then commit.
3. In separate browser profiles, sign in as each reviewer through the normal OTP flow. Open [My reviews](http://127.0.0.1:3000/workspace?tab=reviews). Each reviewer’s draft stays private until they submit it. Both submissions are required to finish screening.
4. Sign in as `lead@example.test` and open [Applications](http://127.0.0.1:3000/workspace). Search for the applicant and read the submitted screening evidence. The applicant portal continues to show only the submitted copy.

Other fixture accounts: `reviewer3@example.test` through `reviewer8@example.test`, `other-lead@example.test`, and `applicant1@example.test` through `applicant200@example.test`. There are 185 submitted, five withdrawn, and ten draft primary applications. Sixty have completed screening, fifty have one completed review, and the remaining submissions need reviews or assignments. One assignment is recused. Applicant 58 has a published waitlist result. Applicant 186 has a draft decision saved before withdrawal.

`pnpm db:reset` deletes the **local** database and restores the fixtures. IDs and fictional content are deterministic; the seeded deadline is 90 days after reset so the workflow remains runnable. Regenerate SQL after editing fixtures with `pnpm exec tsx scripts/generate-seed.ts`. Never point local fixture tooling at a real pilot database.

## Verify

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:integration
pnpm db:reset
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
```

Integration tests use separate real OTP sessions, direct Supabase APIs, and administrator-only fixture setup. They mutate memberships and assignments, so reset before browser testing or a clean demonstration. Browser tests cover switching organizations and cycles, staff invitation acceptance with email OTP, custom cycle preview and publication, submission, screening assignment and independent review, responsive layouts, stale-tab recovery, and a failed autosave. Screenshots are in `docs/screenshots`. GitHub Actions runs the same checks on a fresh local stack.

To run the Node production build locally: `pnpm build && pnpm start`. Stop an existing development server on port 3000 first. A hosted deployment needs a Supabase project, the migration, public URL/publishable key, and supported Supabase Auth SMTP settings using the OTP template. Runtime application code does not need a service-role secret.

## Bootstrap an organization

After its intended owner has signed in and verified their email, an administrator can run:

```sh
pnpm bootstrap organization my-team "My Team" owner@example.test
```

This uses `DATABASE_URL` to create the organization and owner transactionally, subject to the database’s applicant/staff conflict boundary. The owner can then open **Cycles & profile** to manage recruitment drafts and **Staff** to invite team members.

## Scope and next step

See [Product](docs/PRODUCT.md), [Design](docs/DESIGN.md), and [Plan and verification](docs/PLAN.md). The first milestone deliberately uses a frozen seeded form and rubric. Application receipts appear in the portal immediately and queue an email for the notification worker.

Before a real pilot, implement the remaining milestones, including retention/deletion, résumé authorization, rate limits, operational logs, provider setup, and backup/restore verification. The proposed retention default is deletion 12 months after cycle closure; it is not yet implemented. No hosted deployment or real applicant pilot has been verified.

## Manage cycles

In the team workspace, select your organization and recruitment cycle by name. **Applications** and **My reviews** share that selection. The queue loads 50 rows at a time from PostgreSQL and reports matching results across the selected cycle. Review navigation crosses page boundaries, and returning to the queue restores the original filters, sort order, and page. A workspace opened without a cycle selects the open cycle with the latest deadline, then falls back to the latest published cycle. Owners and leads can open drafts from the workspace or **Cycles & profile**. Reviewers can select open, closed, and archived cycles to see their assignments. Deadlines and submission dates use the selected cycle’s timezone.

Owners and leads can create a private draft, return to it from **Cycles & profile**, and edit its slug, title, eligibility, deadline, display timezone, and subteams. Slugs are unique within an organization. Enter the deadline in UTC; public pages display it in the configured timezone. Draft deadlines must be in the future. Public organization description and contact email are editable on the same page.

Every save checks the caller’s active owner/lead membership and the saved revision in PostgreSQL. Conflicting saves leave the local form intact and offer a reload; copy unsaved changes before reloading. Reviewers can read their organization’s drafts but cannot modify configuration. Applicants, other organizations and anonymous visitors cannot read drafts. Configuration audit records are available only to owners/leads through the authenticated API.

New drafts start with an empty form and rubric. Add and reorder short text, long text, single select, multi select, and URL questions. Set required flags and character limits, and enter select options one per line. Question IDs stay the same when you edit or reorder the questions. Add rubric criteria with descriptions and labels and descriptions for levels 1–4. Reviewers can also choose **Not enough evidence** and explain what is missing.

Choose **Save and preview** to try the saved applicant form and reviewer rubric, then **Publish cycle** to open applications on the public cycle link. Publishing requires a future deadline, valid subteams, at least one question, and at least one complete rubric criterion. PostgreSQL validates the saved revision and freezes the slug, metadata, form, subteams, rubric, and two-review requirement in the same transaction that opens applications. Editing another draft leaves published cycles and submission snapshots intact.

Published deadlines can only be extended. Close an open cycle to stop applications and then archive it with a second save. Archive is terminal. Each cycle save records the actor and changes to the cycle row in the audit log.

Closing or archiving blocks new applications and new submissions. Existing applicants can still read their records, save unsubmitted drafts, and withdraw submitted applications. Submitted snapshots and review evidence remain immutable, and existing assignments can still be completed through the same review workflow. Archive does not delete data or revoke reviews. Cycle closure and application entry/submission are serialized in the database.

### Screening assignments

As an owner or lead, choose a published cycle and select applications on the current queue page. Use **Needs assignment** to find applications with missing slots. **Preview screening assignments** fills those slots starting with the oldest application, choosing the eligible reviewer with the fewest outstanding reviews in that cycle and including proposals already made in the preview. Equal workloads are resolved by reviewer ID.

Review each proposed reviewer and the projected workloads. You can choose a different eligible reviewer or leave a slot open. **Commit assignments** saves the selected reviewers and their tasks appear in **My reviews**. If assignments or eligibility change before commit, refresh the preview and review it again. Existing assignments and completed reviews continue to count, including completed reviews from revoked memberships.

To leave an unfinished task, open it from **My reviews**, choose **Recuse from review**, and confirm. The task disappears from your queue immediately. Leads and owners can open an application and revoke an unfinished task in **Manage screening assignments**. The panel shows how many slots are open and lets leads preview and commit replacements. Previous assignees are excluded from replacement choices. Two distinct submitted evaluations complete screening.

### Staff discussion

Owners, leads, and actively assigned staff can read the application’s discussion and add comments. Find it below the application on desktop or open **Discussion** on mobile. Comments are append-only plain text of up to 2,000 characters. Each shows the author’s name at posting time and a server timestamp in the cycle’s timezone. The submitted reviews remain separate, immutable evidence. If posting fails, the editor keeps the comment so you can retry.

## Manage staff access

Open **Staff** from the team workspace to see existing members, roles, and membership status. Active reviewers can view the directory. Owners can manage any membership, and leads can deactivate and reactivate reviewer memberships. Same-organization applications in draft or submitted status block role grants and reactivation.

Before deactivating a member, confirm the loss of workspace access and review assignments. Completed reviews still count and frozen discussion evidence stays available to authorized staff. Reactivation restores the member’s role and leaves revoked assignments closed. To step down or deactivate your own owner membership, first grant ownership to another active staff member. An active owner can restore your owner access from the directory.

Membership changes record the actor, affected member, and before and after values in the organization audit log. Owners and leads can read these events through the authenticated API.

Under **Staff invitations**, owners can invite owners, leads, and reviewers. Leads can invite reviewers. Enter the intended email and role, choose **Create invitation**, then copy and share the one-time link. The link is available immediately after creation. If it is lost, revoke the pending invitation and create a new one.

Invitees open the link, verify the invited email with an OTP in the same tab, and choose **Accept invitation** to enter the team workspace. Links expire after seven days. The invitations list shows pending, accepted, revoked, and expired entries. Owners can revoke any pending invitation, and leads can revoke pending reviewer invitations. Same-team draft or submitted applications still block staff access at acceptance.

Creating an invitation queues an email. You can also share the copyable link directly.

## Interviews

After two screening reviews are submitted, an owner or lead can open the application and assign an interviewer. On the first interview assignment, use **Edit interview rubric** to customize the starter rubric. Assigning that interview freezes the rubric for every interview in the cycle.

Interviewers open their tasks from **My reviews**. **Save interview draft** stores a private, editable draft. **Submit interview evaluation** locks it and makes it visible to owners and leads. The assigned interviewer can also read their submitted evaluation while their assignment and membership stay active.

Until submission, interviewers can recuse themselves and owners or leads can revoke an assignment. Membership deactivation revokes the assignment. Open the application and assign a different active team member to fill the vacancy. Once an evaluation is submitted, an owner or lead can choose **Mark decision-ready**. The screening progress and its two original contributions remain intact.

## Draft decisions

After screening is complete, an owner or lead can choose **Skip interview and mark ready** if the application has never had an interview assignment. Once an interview is assigned, a submitted evaluation is required, including when the original interviewer recuses or has their assignment revoked.

In **Draft decision** on the application, choose Accepted, Waitlisted, or Rejected. An accepted decision can include a cycle subteam. Save the internal rationale and applicant message in their respective fields. If someone saves a newer revision while your tab is open, copy any pending edits before reloading the application.

Open **Decisions** in the team workspace to preview the current cycle. Filter by outcome or accepted subteam. **Ready to publish** shows each recipient, outcome, and exact saved message. Select the decisions to release and choose **Confirm publication**. If a decision changes or an applicant withdraws before confirmation, reload the preview and select the batch again. **Needs attention** lists withdrawals and missing prerequisites.

Applicants see their latest published outcome in **My applications** and the message on their application page. To correct a result or promote a waitlisted applicant, edit the draft and publish its new revision. The previous version remains visible until the correction is published. A withdrawal preserves the submitted copy and any already published result. Each publication records an audit event and queues one notification.

## Notification worker

For local testing, submit a fictional application, create a staff invitation, or publish a decision. Run the worker after applying local migrations and generating the local environment.

```sh
pnpm local:env
pnpm worker:once
```

The command handles up to ten due events. Local capture writes one email per event to the ignored `.outbox-capture/` directory without contacting Resend. Treat the files as private because they contain recipient addresses and invitation links. Set `OUTBOX_CAPTURE_DIR` to use a different capture directory.

For hosted delivery, run the command from a separate scheduled worker with `OUTBOX_TRANSPORT=resend`, `OUTBOX_APP_ORIGIN` set to the public HTTPS origin, `OUTBOX_SUPABASE_URL`, `OUTBOX_SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, and `OUTBOX_FROM` set to a verified Resend sender. Keep those worker credentials out of the Next.js environment. Use the same Resend account, sender, and application origin for replays. The worker records Resend API acceptance as delivered.

Claims expire after one minute. An event gets up to five attempts, with delays of 1, 2, 4, and 8 minutes between attempts. An ambiguous send or a crash after dispatch starts is retried with the same event-based idempotency key. Resend retains keys for 24 hours. The worker stops replaying an unresolved send after 23 hours to leave a margin. [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

Inspect failed events from a privileged database session:

```sql
select id, kind, status, attempt_count, failure_summary, uncertain_since
from public.outbox_events where status = 'failed';
```

After addressing the failure, run `pnpm worker:retry <event-uuid>` to queue an eligible failed event for another five attempts with the same key. If an unresolved send has passed the cutoff, investigate the original request in Resend before any follow-up. The retry command refuses it, along with events whose source is no longer eligible.

The worker rechecks eligibility when it reserves a provider request. Receipts and decision notices require a submitted application whose verified email still matches the original recipient. A newer publication cancels earlier queued notices. Decision emails direct recipients to the portal. Invitations must still be pending, and accepting either the copied or emailed link consumes both. Deleting a source removes its outbox event. A provider request already reserved for dispatch can still finish if the source changes afterward.
