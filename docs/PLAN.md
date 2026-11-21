# Build status

## Current roadmap

M4 targets a complete recruitment cycle on localhost. The team question bank, applicant coding room, local C++20 judge, and reviewer submission view are implemented. [Question bank #49](https://github.com/SpencerLiang0114/InterviewFlow/issues/49) · [Local judge #50](https://github.com/SpencerLiang0114/InterviewFlow/issues/50) · [Coding workspace #51](https://github.com/SpencerLiang0114/InterviewFlow/issues/51)

The following work remains in M4.

- Publish the team’s applicant-facing Interview Guide and let authorized staff copy recipient lists by published decision. [Guide #47](https://github.com/SpencerLiang0114/InterviewFlow/issues/47) · [Email lists #48](https://github.com/SpencerLiang0114/InterviewFlow/issues/48)
- Let the assigned interviewer take notes beneath each spoken question and share those edits live with other staff authorized to view the same interview. [#53](https://github.com/SpencerLiang0114/InterviewFlow/issues/53)
- Use a Markdown editor in both the application form builder and spoken interview preparation. Split a complete document into ordered questions, preview the split, and display separate answer or note fields. [#54](https://github.com/SpencerLiang0114/InterviewFlow/issues/54)
- Add Python 3 and Java alongside C++20 across question setup, example runs, offline kits, graded submissions, and the reviewer’s view of each submission. [#55](https://github.com/SpencerLiang0114/InterviewFlow/issues/55)
- Verify the full local cycle, including Markdown-authored applications, a second staff session seeing notes as the interviewer types, and a graded submission in each language. [Local acceptance #21](https://github.com/SpencerLiang0114/InterviewFlow/issues/21) · [M4 issues](https://github.com/SpencerLiang0114/InterviewFlow/milestone/3)

M5 follows local acceptance. It covers live mailbox delivery, the remaining hosted staging and production work, and a database and private-file restore rehearsal. [M5 issues](https://github.com/SpencerLiang0114/InterviewFlow/milestone/4) · [Roadmap #22](https://github.com/SpencerLiang0114/InterviewFlow/issues/22)

## Milestone 1 — complete locally

Completed and verified on November 16, 2026. The M1 boundary is submission → two independent reviews → unlocked evidence. Milestone 2 now implements cycle configuration, invitations, assignment preview/commit, recusal/replacement, and discussion posting; its workflow refinement pass is recorded below.

## Architecture

Next.js App Router / React / TypeScript / pnpm, Tailwind and the official shadcn button, React Hook Form + Zod, TanStack Table. Supabase provides PostgreSQL and email OTP with cookie-aware SSR. Server-only module services use the caller's credentials; RLS applies to direct API traffic too. Public cycle fields and private rubrics are physically separated. Protected writes use narrowly granted functions with pinned search paths and explicit identity checks. No ORM or general service-role request client.

Migration 001 establishes organizations, live membership, frozen cycles, versioned applications, workflow gates, assignments, immutable reviews, audit and receipt outbox events. Submission, review completion and assignment changes serialize on the application row. Completed revoked assignments still count; unfinished revoked tasks do not. Membership changes serialize on the organization row to enforce the inverse applicant/staff conflict boundary.

Trade-offs: freeze a usable form/rubric in this milestone; defer builders to M2. Defer PDF upload to M4 as explicitly permitted; no upload UI. Store receipt notification intent transactionally now; delivery worker/provider integration is M3. Seed only implemented states; waitlist fixtures arrive with M3 rather than introducing premature decision tables. Anonymous reads return only deliberately public org/cycle fields. Local database administrator tooling is separate from application code.

Dependency choices: Next 16.4.6 and React 19.3.1, with supported TypeScript 5.9 and ESLint 9 peer ranges for the installed Next lint tooling. ESLint 9 is deprecated upstream; upgrade with compatible lint plugins before a real pilot. TanStack Table 8 supplies the small table API used here. All resolutions are recorded in the lockfile. The shadcn CLI registry request failed twice; its button was retrieved from the official registry and adapted to the installed standalone Radix Slot package.

The staff queue uses URL filters and database pagination with 50-row pages. View badges and My reviews progress count all authorized applications in the selected cycle. The table footer reports the total for the active filters. Successful saves invalidate the affected route to preserve acknowledged drafts on browser Back. Next development Server Function argument logging is disabled so OTPs, answers and review notes are not recorded by it.

## Verification

- [x] Local Supabase/PostgreSQL 17 starts; migration and seed repeatedly reset successfully. Database TypeScript types generated from the running schema.
- [x] `pnpm typecheck`, `pnpm lint` (zero warnings), `pnpm test` (4 tests), and `pnpm build`.
- [x] `pnpm test:integration`: 11 scenarios with real, separately authenticated email OTP sessions. Verified direct API tenant/assignment/ownership isolation; private drafts and pre-gate submitted reviews; stale and null revisions; duplicate concurrent submission with one receipt/outbox event; immutable snapshots and reviews; concurrent final reviews; membership and assignment revocation; completed revoked contributions; replacement after recusal; frozen form/rubric; server deadline enforcement; and withdrawal.
- [x] `pnpm test:e2e`: 4 Playwright tests. Verified public page, real OTP application and persistent receipt, two independent reviewers, pre-gate HTML/response payload exclusion, lead evidence, applicant denied private review, autosave failure/retry, stale-tab copy preservation, failed review submission remaining open, keyboard queue navigation and acknowledged draft recovery with browser Back.
- [x] 390px and 1440px layouts checked. Axe scans: zero violations for public mobile, staff table, desktop review, and mobile evaluation. Screenshots inspected in `docs/screenshots`. No manual screen-reader certification claimed.

At M1 sign-off on November 16, the production Node build and local runtime smoke checks passed. Public pages loaded with private/no-store headers and anonymous workspace access reached sign-in. CI, hosting, live email, private file delivery, decision publication, and a real pilot were still unverified at that point. [Later CI and staging evidence](#hosted-release-history-19)

The tests revealed and fixed non-RFC fixture UUIDs, a TanStack pagination-reset loop, stale client navigation after a saved review, and mobile landmark/heading omissions. These are protected by the current browser suite.

## Primary references checked at setup

- https://nextjs.org/docs/app/guides/data-security — server-only DAL and authorization on every mutation.
- https://supabase.com/docs/guides/auth/server-side/creating-a-client — SSR cookie clients, verified claims/user identity.
- https://supabase.com/docs/guides/auth/auth-email-passwordless — request and verify email OTP.
- https://supabase.com/docs/guides/database/postgres/row-level-security — row policies and caller-preserving views.
- https://supabase.com/docs/guides/database/functions — restricted execution and empty search paths for privileged transitions.

## Scope

The optional coding interview uses InterviewFlow’s question bank and runs on the local pilot stack. Calendar scheduling, third-party assessment integrations, AI ranking, and marketplace discovery remain outside the roadmap.

## Milestone 2 — issue #1

Migration 002 and `/workspace/cycles` added owner/lead draft management and public organization profile editing with optimistic revisions, tenant/role checks, metadata validation and before/after configuration audits. The published cycle lifecycle is open → closed → archived (terminal), and deadlines only extend. Closure blocks application entry/submission while preserving draft saves, withdrawals, submitted evidence and ongoing reviews. Application entry/submission lock the cycle against concurrent closure.

Verification adds direct-API cycle integration coverage and browser creation/reopening/editing without administrative cycle setup, including stale-tab copy preservation and mobile accessibility. Existing M1 privacy and immutable-evidence tests remain in the suite.

Verified locally on November 16, 2026: fresh migration/seed reset, typecheck, lint, 4 unit tests, 11 preserved M1 integration scenarios plus 4 cycle-management groups, all 6 browser tests, and production build. The new management screen passes a 390px overflow check and an axe scan with zero violations. Hosted rollout remains unverified.

## Milestone 2 — issue #2

Migration 003 and the cycle editor add question and rubric configuration. **Save and preview** uses the same components as the applicant and reviewer workflows. Leads and owners publish the saved revision through `publish_cycle`. The database validates the deadline, form, subteams, rubric, and two-review requirement under the cycle lock before exposing the cycle publicly. Published definitions continue to govern review and application validation. Submitted applications retain their own immutable form and subteam snapshots.

Coverage includes definition and answer validation, direct API publication attempts, concurrent publication, post-publication changes, draft isolation, and a browser flow that creates and previews a cycle, publishes it, submits answers to all five question types, and completes an independent review. The browser test uses an administrator fixture to assign the reviewer. Staff-facing assignment management is covered by a later M2 issue.

## Milestone 2 — issue #3

Migration 004 and `/workspace/staff` add the organization roster and authenticated membership transitions. The database checks the actor’s live role and the target’s revision under the organization lock. The membership trigger protects the last active owner and applies the same-organization applicant conflict rule to role grants and reactivation. Deactivation revokes assignments in the same transaction as the membership and audit updates. Completed reviews and frozen gate records are preserved.

Direct API tests use real OTP sessions to verify role and tenant boundaries, self-escalation, competing last-owner transitions, applicant conflicts, revocation, and audit access. The browser suite covers the confirmation, a reviewer submitting from an open tab after revocation, and another owner restoring access.

## Milestone 2 — issue #4

Migration 005 adds staff invitations and one private outbox intent per successful issuance. The outbox links directly to the invitation, which supplies the recipient and lifecycle. PostgreSQL stores only the SHA-256 hash of the 256-bit copy-link token.

Acceptance checks the current verified email, link, invitation status, and membership boundary under the organization lock. It consumes the invitation and grants membership atomically. The link carries the secret in the URL fragment. The browser removes it from the address bar and keeps it in tab-scoped session storage through OTP sign-in. Invitation audit events record actor, invitation ID, and role.

Direct API tests cover role grants, organization isolation, token and email binding, concurrent issuance and single use, the applicant boundary, and the private outbox. The browser test copies the link, redeems it after real email OTP, checks the resulting reviewer workspace, and verifies invitation status updates in the staff directory.

## Milestone 2 — issue #5

The staff queue and review detail URLs carry the organization and cycle UUIDs. The workspace checks the pair against active membership and the cycle’s organization. Owners and leads can select drafts and continue to cycle management. Reviewers can select published cycles and see their assigned applications. Review navigation uses the selected cycle and retains queue filters when returning to the list. Deadlines, receipts, and review timestamps use the configured cycle timezone.

Browser coverage exercises two organizations with overlapping applicant names, open through archived cycles, role-specific empty states, denied scope, queue filters, and Back navigation. Tokyo fixtures verify that dates show the correct local day and year. This change uses the existing schema and row policies.


## Milestone 2 — issue #6

Migration 006 adds the caller-authorized `staff_queue` query. PostgreSQL selects the cycle, applies queue filters, and returns exact counts and one page in a single snapshot. View badges and My reviews progress cover the cycle. The reviewer filter lists active assignees visible in the selected queue. Progress includes completed revoked assignments and excludes unfinished inactive assignments. The query uses assignment and workflow metadata and leaves peer review evidence behind the existing discussion gate.

Review detail computes the applicant's position, neighboring IDs, and next outstanding review across the filtered queue. It returns up to 50 names and statuses for the review rail. Back preserves the source filters and page, and a direct link without queue context returns to the page containing the application.

Integration fixtures cover one 1,052-applicant cycle and two 200-applicant cycles in the same organization. Browser coverage exercises literal searches, combined filters, deep pages, direct links, and navigation across a page boundary. Local `EXPLAIN (ANALYZE, BUFFERS)` under authenticated RLS used the cycle index on applications, the workflow primary key, and the assignment index on application ID for filtered lead and reviewer queues and deep detail. The existing indexes covered those access paths.

### Screening assignment preview and commit

Migration 007 adds lead and owner RPCs for selected applications in a published cycle. Preview includes the cycle workload and eligible reviewers for each missing slot. The queue lets staff adjust and explicitly commit their proposals. Commit locks the organization and selected applications in ID order, recalculates the preview version, and checks candidates and slot counts before saving assignments and one audit event per new reviewer. Existing completed contributions still occupy slots, including after membership revocation.

Integration coverage includes uneven workloads, shortages, authorization, invalid choices, concurrent commits, stale previews after revocation or withdrawal, and preservation of completed and frozen screening. The OTP browser workflow uses the assignment controls and checks that the new task appears in My reviews before completing independent reviews.

### Recusal, revocation, and replacement

Migration 008 lets an active assignee recuse and lets an active lead or owner revoke an unfinished screening assignment. The operation checks live membership under the organization lock, then checks the assignment and application under the application lock. Each successful closure records the actor, assignment, reviewer, and cycle. The application detail shows open slots and uses the same preview and commit as the queue for replacements. Prior assignees remain excluded, and completed reviews and frozen contributor IDs are preserved.

The direct API checks transition authorization, review visibility, audit records, and races with final submission, membership removal, and withdrawal. The OTP browser workflow covers confirmation, loss of task access, selection of eligible replacements, and the conflict shown when a lead tries to revoke a task after the last reviewer submits.

### Staff discussion

Migration 009 adds an append-only thread alongside frozen review evidence. The read policy and posting function use the persisted gate and live staff access. Posting serializes with assignment changes and withdrawal under the application lock, and with membership changes under the organization lock. A caller-supplied request UUID is scoped to one author and application. Retrying the same comment returns the existing post ID. PostgreSQL records the author's display name and the timestamp on insert.

Direct API tests cover pre-gate and unauthorized payload exclusion, concurrent retries, validation, revoked access, and blocked direct writes. The OTP browser workflow tests mobile keyboard posting, plain-text rendering, a lost response followed by a deduplicated retry, and denial from an open tab after revocation.

## Milestone 2 — workflow review and frontend refinement (#32)

Applied the frontend-design skill against the existing forest palette, system typography, and working reading desk. [M2 review](M2-REVIEW.md) records the short design plan, prioritized findings, reproduction steps, resolutions, workflow coverage, and linked before/after screenshots in `docs/screenshots/issue-32`.

Refinements address stale saved feedback after local cycle/profile edits; missing mobile team/account context; lost focus after closing assignment previews; invitation revocation and membership cancellation; crowded staff sections and narrow mobile cycle forms; filtered-empty-queue recovery; and organization switching from management screens. Role-aware switching takes reviewer-only memberships to My reviews. Database mutation functions, RLS, frozen definitions, immutable evidence, and the two-independent-review gate remain unchanged.

Browser regressions cover pending/failed saves and preserved form contents, structural edits, preview focus, mobile sign-out, confirmation cancellation, stale assignment recovery after a competing commit, filter reset with retained scope, and discussion validation/posting across the 900px and 1200px breakpoints. The expanded connected journey starts with verified owner OTP and the documented organization bootstrap; all subsequent cycle, invitation, application, assignment, replacement, review, and discussion operations use the UI.

Verified locally on November 16, 2026: `pnpm typecheck`, zero-warning `pnpm lint`, 22 unit tests, the full real-OTP/PostgreSQL integration suite, all 16 Playwright tests after reset, and the production build passed. Representative management, queue, assignment, and discussion screens pass axe with zero violations at 390px and 1440px. The review/discussion sweep also passes at 899px, 900px, 1199px, and 1200px with reduced motion enabled. Screenshots were inspected and are retained with the review report. The original 12-test browser baseline passed before refinement; four new regressions and the expanded connected journey protect the findings.

The M2 browser pass used Chromium. The manual screen-reader check and full local pilot acceptance are tracked in #21. Hosted behavior and live email verification are tracked in #19 and #14 in M5. The review report distinguishes browser checks from direct-API coverage and records no unresolved implementation finding from this focused pass.

## Milestone 3 — interviews (#10)

Migration 012 stores cycle interview rubrics, interviewer assignments, and evaluations separately from screening. Assigning the first interview freezes the cycle rubric. Owners and leads assign one active interviewer per screened application, replace an unfinished assignment after recusal or revocation, and mark the application decision-ready after submission. Concurrent assignment, submission, withdrawal, and membership changes use the existing organization and application lock order.

Draft evaluations are visible only to the active assigned author. Submitted evaluations are immutable and readable by the active assigned author and the application’s owners and leads. Database policies enforce these boundaries even when the caller knows the assignment ID. Membership deactivation and withdrawal revoke the task, while submitted evidence remains stored. The My reviews queue includes interview tasks and reports screening progress separately.

## Milestone 3 — draft decisions (#11)

Migration 013 adds owner- and lead-only drafts with optimistic revisions, separate internal rationale and applicant messages, and an optional accepted subteam from the cycle. Drafts live in a dedicated table with RLS and RPC-only writes. The interview waiver records an audit event and advances a fully screened application when no interview has ever been assigned. Existing interviewed applications use their submitted evaluation.

The cycle preview reads matching drafts and decision-ready applications in one database snapshot. It flags withdrawn applications, missing required screening or interview evaluations, applications awaiting the decision-ready stage, missing drafts, and blank applicant messages. The ready set carries exact messages and draft revisions.

## Milestone 3 — decision publication (#12)

Migration 014 commits a confirmed selection against its previewed draft revisions and publication versions. It locks the organization against membership changes, then locks the selected applications in ID order against draft edits and withdrawals. A selection with stale versions or unavailable decisions rolls back. Repeating a committed selection returns the same count, including after a later correction.

Each publication appends a result version, an audit event, and a private `decision_published` outbox event in one transaction. The outbox event references the result by application ID and version. The applicant RPC returns only the newest published outcome, optional accepted subteam, and message for applications owned by the authenticated user. Earlier versions remain in the database for audit.

## Milestone 3 — notification delivery (#13)

Migration 015 backfills recipients for existing intents and snapshots them on new transactional enqueues. Receipts and invitations are one-time events per source. A decision notice carries its publication version. PostgreSQL grants the worker role access through dedicated RPCs. Claims use row locks with `SKIP LOCKED` and a fresh lease token, which also guards dispatch and completion. The worker generates each emailed invitation token from the invitation ID and a private database key, so it can replay a stable link without storing a plaintext token or replacing existing copy links.

The local integration suite covers duplicate enqueues, concurrent claims, crash recovery, ambiguous results, backoff, terminal failures, operator retry, eligibility changes and source deletion. It runs the actual worker command in capture mode and redeems a captured invitation through verified OTP. See [Notification worker](../README.md#notification-worker) for local and hosted operation.

## Milestone 4 — staff activity and operational diagnostics (#18)

Migration 020 adds a paginated activity query and records the screening-complete transition and automatic assignment revocations. Owners and leads can open organization activity from the workspace and application activity from a submitted application's review page. Reviewers with live access to an application see its submission and their own assignment or review activity. The projection excludes review drafts, peer content, decision messages, and raw audit details.

Submission, decision publication, notification retries, and worker failures emit structured diagnostics. The [operator runbook](activity-diagnostics.md) describes how to locate the relevant event and decide when a retry is safe.

## Hosted release history (#19)

The following checks were recorded on November 17, 2026. The remaining hosted work is scheduled for M5.

GitHub Verify is active for pull requests and pushes to `main`. It runs the integration and Chromium suites, compares generated database types, and scans the production browser assets for the local Supabase server key. [Verify runs](https://github.com/SpencerLiang0114/InterviewFlow/actions/workflows/ci.yml)

ESLint 10.15.0 replaces the end-of-life ESLint 9 release. Next.js 16.4.6 documents support for ESLint 10, and lint passes with its Core Web Vitals and TypeScript preset. The bundled `eslint-plugin-import`, `eslint-plugin-jsx-a11y`, and `eslint-plugin-react` still declare peer ranges through ESLint 9, so pnpm reports peer warnings. [Next.js ESLint compatibility](https://nextjs.org/docs/app/api-reference/config/eslint) · [ESLint version support](https://eslint.org/version-support/)

Staging and production have separate Supabase projects on the Free plan. Migrations 001–020 were applied to both fresh databases without the local sample data. Both databases have a private résumé bucket and the rate-limit cleanup job enabled. The production application is still awaiting deployment. [Supabase staging](https://supabase.com/dashboard/project/sxwunrchtgiofshqjyqa) · [Supabase production](https://supabase.com/dashboard/project/gcbylkujctmyexxzttpj)

Vercel Staging is linked to Supabase Staging and serves commit `a1f67cd` over HTTPS. The smoke test verified the public demo cycle, the signed-out staff redirect, a temporary Supabase session and application draft, and private PDF upload and download. An anonymous PDF request returned `404`. The check found no server key in the 15 browser scripts loaded by the tested pages. The temporary account, draft, and PDF were removed. The fictional demo cycle remains available. [Open staging](https://interviewflow-staging.vercel.app) · [Deployment record](https://vercel.com/spencerliang0114s-projects/interviewflow-staging/HAUC7ba2ri5TggG9Pf6Hb1ZZQgms) · [Release-commit Verify run](https://github.com/SpencerLiang0114/InterviewFlow/actions/runs/44161064608/attempts/2)

Supabase's default confirmation-link email reached the staging test inbox. The six-digit sign-in flow, Resend notifications, scheduled outbox and retention workers, and hosted upgrade rehearsal still need verification. [Hosted release runbook](hosted-release.md) · [Issue #19](https://github.com/SpencerLiang0114/InterviewFlow/issues/19)
