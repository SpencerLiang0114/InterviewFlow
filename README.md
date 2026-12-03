# InterviewFlow

InterviewFlow is a recruitment workspace for student teams. Applicants sign in with an email code, submit an application, and read their published decision. Team staff run recruitment cycles, assign screening and interview evaluations, and publish decisions from the same workspace.

The app uses Next.js App Router, React, and TypeScript. Supabase provides PostgreSQL, row-level access policies, private file storage, and email one-time passwords (OTP).

**[Deploy the local release](docs/local-deployment.md)** for the production build, coding judge, local email and upgrades. For active development, use the setup below.

## Architecture

InterviewFlow runs as a modular monolith with two background workers. The Next.js app owns the browser-facing workflows. PostgreSQL enforces tenant access and queues receipts, invitations, and decision notices in the same transaction as the change that triggered them. The notification worker claims those events for delivery. The coding judge claims grading jobs and runs them in Docker.

- **Feature modules** in `src/modules` own their Server Actions and shared queries. Pages compose features, and interactive components import actions from the owning module. ESLint checks this dependency direction.
- **Workspace access** resolves active memberships and recruitment cycles for staff pages. A server render shares its cookie-backed Supabase client and verified identity across features. Each new request checks the caller again.
- **Live polling** uses authenticated, private GET endpoints. The room updates when an applicant joins or an interviewer assigns or releases a question. Grading polls return the run status and result. These reads can proceed while a form submission is in flight.

## Run locally

The current pilot runs on your machine. Use Node.js 24 or later, pnpm 10.32.1, and a running Docker engine. These commands start local Supabase and serve InterviewFlow at [127.0.0.1:3000](http://127.0.0.1:3000).

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm local:env
pnpm dev
```

The Fieldwork Collective demo has two recruitment cycles, [Fall 2026](http://127.0.0.1:3000/teams/fieldwork/fall-2026) and [Spring 2027](http://127.0.0.1:3000/teams/fieldwork/spring-2027). Sign in with a fictional `example.test` address and retrieve the one-time code from [Mailpit](http://127.0.0.1:54324). Supabase Auth sends local sign-in codes to Mailpit. The application notification worker captures its emails separately.

`pnpm local:env` generates the ignored `.env.local` and `.env.worker.local` files from the local Supabase stack. Next.js uses the Supabase publishable key and the caller’s session for application data. Server-only credentials protect résumé storage, OTP rate counters, and the notification worker. Fixture tests and explicit administrator commands use `DATABASE_URL`.

For later sessions, start Docker and run `pnpm db:start` and `pnpm dev`. After pulling schema changes, apply them to an existing local database with `pnpm exec supabase migration up`. Use `pnpm db:reset` only when you want to replace local data with demo fixtures.

For coding interviews, pull the pinned C++20, Python 3 and Java images and run `pnpm judge:start` in a second terminal, or use the local Docker Compose judge. [Judge setup and verification](docs/coding-judge.md)

## Local pilot roadmap

You can run a cycle from application and private PDF upload through screening, interview evaluation, and a published decision. In the local coding room, staff can prepare or import questions and release them individually. Applicants can run examples in the room or on their laptop, submit for grading, and have the interviewer review their source and verdict. [Question bank #49](https://github.com/SpencerLiang0114/InterviewFlow/issues/49) · [Local judge #50](https://github.com/SpencerLiang0114/InterviewFlow/issues/50) · [Coding workspace #51](https://github.com/SpencerLiang0114/InterviewFlow/issues/51)

### Local pilot features

- **Interview Guide.** Applicants can open the same preparation guide from the recruitment page or their application. [Guide source](src/app/interview-guide/page.tsx) · [Guide #47](https://github.com/SpencerLiang0114/InterviewFlow/issues/47)
- **Live interview notes by question.** The interviewer can prepare an ordered list of spoken questions and take notes beneath each one. A colleague who has access to the same interview sees the notes update as the interviewer types. [#53](https://github.com/SpencerLiang0114/InterviewFlow/issues/53)
- **Markdown question editor.** Staff can write or paste a whole set of application questions or spoken interview prompts into one Markdown editor. The editor automatically splits the document into questions for staff to preview before saving. Each question then has its own answer or note field. [#54](https://github.com/SpencerLiang0114/InterviewFlow/issues/54)
- **Python and Java.** Applicants can choose C++20, Python 3, or Java on a question prepared for those languages, run examples, and submit a solution. The interviewer sees the language with the source and verdict. [#55](https://github.com/SpencerLiang0114/InterviewFlow/issues/55)
- **Decision email lists.** Owners, leads, and designated reviewers can select Accepted, Waitlisted, or Rejected and copy the cycle’s matching addresses in one click for a Bcc email. Lists use each applicant’s latest published decision. [Email lists #48](https://github.com/SpencerLiang0114/InterviewFlow/issues/48)

The local release passed the full recruitment workflow and an interactive screen-reader walkthrough on December 3. Live mailbox verification, hosted rollout and a hosted restore rehearsal are tracked separately in M5. [Local acceptance report](docs/local-acceptance-2026-12-03.md) · [Roadmap #22](https://github.com/SpencerLiang0114/InterviewFlow/issues/22) · [M5 milestone](https://github.com/SpencerLiang0114/InterviewFlow/milestone/4)

## Try the recruitment workflow

Use separate browser profiles for the applicant, owner, and each evaluator, or sign out when changing roles.

1. **Apply.** Sign in as a new address such as `new-applicant@example.test`, complete the Fieldwork form, optionally upload one PDF résumé under **Review and submit**, and choose **Submit application**. The submitted copy and receipt appear in [My applications](http://127.0.0.1:3000/dashboard).
2. **Assign screening.** Sign in as `lead@example.test`, the seeded Fieldwork owner. In [Applications](http://127.0.0.1:3000/workspace), select the cycle you applied to, find the new submission, and choose **Preview screening assignments**. Select Nora Ellis and Eli Park, then choose **Commit 2 assignments**.
3. **Submit two reviews.** Sign in as `reviewer1@example.test` (Nora) and `reviewer2@example.test` (Eli). Each selects the cycle in [My reviews](http://127.0.0.1:3000/workspace?tab=reviews), opens the task, completes the rubric, and submits their review. Two distinct submitted evaluations complete screening.
4. **Evaluate an interview.** As the owner, reopen the application and assign `reviewer3@example.test` (Leah Ortiz) in **Interview**. As Leah, open the interview in **My reviews** and choose **Submit interview evaluation** after completing the form. As the owner, choose **Mark decision-ready**. For an application that has never had an interview assignment, the owner can instead choose **Skip interview and mark ready** after screening.
5. **Publish a decision.** In **Draft decision**, save an outcome and applicant message. In [Decisions](http://127.0.0.1:3000/workspace/decisions), find the application under **Ready to publish**, check the recipient and message, select its row, and choose **Confirm publication**. Return to **My applications** as the applicant to see the outcome and open the message.
6. **Inspect the emails.** Run `pnpm worker:once` and find the receipt and decision notice for your fictional address in `.outbox-capture/`. See [Notification worker](#notification-worker) for the staff invitation and retry flows.

Fall 2026 includes 200 sample applications across several stages. Spring 2027 starts with an empty queue. Fieldwork has eight reviewers. Sign in as `applicant58@example.test` to see a published waitlist result. `pnpm db:reset` restores the local demo and sets both deadlines relative to the reset date. After editing fixture definitions, regenerate the SQL with `pnpm exec tsx scripts/generate-seed.ts`.

## Staff workspace

### Cycles and applications

Owners and leads use **Cycles & profile** to maintain the team’s public profile and create private cycle drafts. Configure the deadline and display timezone, eligibility, subteams, application questions, and screening rubric. Enter the deadline in UTC. Use **Save and preview** to check the form and rubric, then **Publish cycle** to open applications. Publishing requires a future deadline, valid subteams, at least one question, and at least one complete rubric criterion. It freezes the form, rubric, and cycle definition.

After publication, the deadline can be extended. Closing a cycle stops new applications and submissions. Existing assignments can still be completed, and applicants retain access to saved drafts and submitted copies. Closed cycles can be archived. Archiving is terminal and retains cycle records.

**Applications** and **My reviews** share the selected organization and cycle. Opening **My reviews** without a cycle selects one with unfinished assignments first. The queue loads 50 rows at a time and counts all matches within the selected scope. Its personal progress filter tracks the evaluator’s own work. Returning from an application restores the filters, sort order, and page. [Role responsibilities and recruitment handoffs](docs/PRODUCT.md)

### Staff access

Use **Staff** to manage memberships and create invitations. Owners manage all roles. Leads can invite reviewers and deactivate or reactivate reviewer memberships. Invitation links expire after seven days and require an OTP for the invited address before acceptance. Share the copyable link directly or let the worker send the queued invitation. Either link can be redeemed once. A draft or submitted application in the same organization blocks staff access.

Deactivating a member removes workspace access and revokes unfinished assignments. Completed screening reviews still count. Each organization must have at least one active owner.

### Screening and discussion

Use **Needs assignment** to find missing screening slots. The assignment preview starts with the oldest selected applications and proposes reviewers with the fewest pending screening reviews in the cycle. Owners and leads can adjust or leave slots open before committing. Reviewers can recuse themselves. Owners and leads can revoke unfinished tasks and assign replacements.

Review drafts are private to their authors. Submitted reviews and the staff discussion are visible to owners, leads, and actively assigned staff during screening. Both required reviews must be submitted before the application can move to an interview or be marked decision-ready.

### Interviews and decisions

The first interview assignment freezes the cycle’s interview rubric. An interviewer can save a private draft or submit an immutable evaluation for the owner or lead to read. If the interviewer recuses themselves or their assignment is revoked, assign a replacement. Once an interview has been assigned, a submitted evaluation is required to mark the application decision-ready.

Owners and leads can draft Accepted, Waitlisted, or Rejected outcomes, with an optional subteam for Accepted. The internal rationale stays private. In **Decisions**, **Needs attention** shows drafts or applications with missing publication prerequisites. Reload the preview if a draft changes or an applicant withdraws before confirmation.

Publishing moves the application from **Decision pending** to **Published** in the team queue. To correct a decision or promote a waitlisted applicant, update the draft. The application returns to **Decision pending**, and the applicant sees the existing outcome until the lead publishes the new version. Each publication records an audit event and queues a notification. Withdrawal preserves the submitted copy and any published result.

## Private résumés

Applicants can upload, replace, or remove one PDF up to 3 MiB on a draft. Submission freezes the attached file with the answers. Applicants can download it from the receipt. Staff can download it from a submitted application while their membership and application access are active.

The [résumé storage runbook](docs/resume-storage.md) covers hosted configuration and cleanup. The [retention runbook](docs/retention.md) covers scheduled erasure, verified applicant requests, and backup restoration.

## Notification worker

Submitting an application, creating a staff invitation, and publishing a decision each queue an outbox event. Decision emails direct the applicant to the portal, where they can read the result. Run the worker from your local setup.

```sh
pnpm worker:once
```

Each run processes up to ten due events. Local capture writes one JSON email per event to the ignored `.outbox-capture/` directory. Treat captures as private because they contain recipient addresses and invitation links. Use `OUTBOX_CAPTURE_DIR` to change the capture path.

Owners and leads can open **Notifications** and select a cycle or **Staff invitations**. Resend acceptance is tracked separately from delivery, bounce, delivery failure, and suppression. **Retry email** requeues eligible send failures. Leads can retry reviewer invitations, and owners can retry invitations for any role.

Hosted worker scheduling, Resend delivery, Supabase Auth SMTP, and live mailbox checks are part of M5. [Email delivery runbook](docs/notification-delivery.md)

## Bootstrap an organization

After the intended owner has signed in and verified their email, run this administrator command with `DATABASE_URL` set for the target database:

```sh
pnpm bootstrap organization my-team "My Team" owner@example.test
```

This creates the organization and its owner membership in one transaction. The owner can open **Cycles & profile** to start a draft and **Staff** to invite team members.

## Verify locally

Start with the local Supabase stack and generated environment files. `pnpm db:reset:test` loads Lantern Lab for cross-team access tests. Both suites change fixture data, so reset before each suite and use `pnpm db:reset` to restore the demo afterward.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm db:reset:test
pnpm test:integration
pnpm db:reset:test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm db:reset
pnpm build
node --env-file=.env.local scripts/check-client-bundle.mjs
```

The coding browser test needs an active judge. After the fixture reset and before running `pnpm test:e2e`, start `pnpm judge:start` in another terminal. [Judge setup and Docker verification](docs/coding-judge.md)

Integration tests exercise PostgreSQL permissions, separate email OTP sessions, workflow transitions, and the notification outbox. Playwright covers the applicant and staff journeys, including interview submission, decision publication, and retrying a failed notification. See the [Verify workflow](.github/workflows/ci.yml) for the CI sequence. To run the production build locally, stop the development server and run `pnpm start` after building.

## Project documentation

- [Product scope](docs/PRODUCT.md) and [design](docs/DESIGN.md)
- [Implementation and verification history](docs/PLAN.md)
- [M2 workflow review and screenshots](docs/M2-REVIEW.md)
- [Staff activity and operational diagnostics](docs/activity-diagnostics.md)
- [Rate limits and hosted Auth setup](docs/rate-limits.md)
- [Hosted release and recovery (deferred to M5)](docs/hosted-release.md)
