# InterviewFlow

InterviewFlow helps student teams run recruitment. Applicants submit applications and résumés, join interviews, and read their decisions in one portal. Staff use a shared workspace to assign reviewers, compare evaluations, and publish results. Each recruitment cycle has its own deadline, subteams, application questions, and screening rubric.

![A team lead previews two screening assignments and the resulting reviewer workloads.](docs/demo/screening-assignments.png)

## Run locally

Use Node.js 24 or later, pnpm 10.32.1, and a running Docker engine. The Next.js app uses Supabase for email sign-in, PostgreSQL, and private résumé storage.

```sh
pnpm install --frozen-lockfile
pnpm db:start
pnpm local:env
pnpm dev
```

On first start, Supabase applies the database migrations and loads Fieldwork Collective, a fictional student team. Open the [local demo](http://127.0.0.1:3000). The Fall cycle has 200 sample applications at different stages. The Spring cycle starts with an empty queue so you can follow one applicant from submission to decision. For the production build, upgrades, or instructions for creating your own team, see the [local deployment guide](docs/local-deployment.md).

## Try the recruitment workflow

Use a separate browser profile for each role, or sign out before switching accounts. Each sign-in sends a six-digit code to the local [Mailpit inbox](http://127.0.0.1:54324).

1. **Apply.** Open the [Spring cycle](http://127.0.0.1:3000/teams/fieldwork/spring-2027) as `new-applicant@example.test`. Choose your preferred subteams, answer the questions, and optionally attach a PDF résumé up to 3 MiB. Submission freezes the answers and attachment. The applicant can reopen their copy from **My applications**.
2. **Assign reviewers.** Sign in as the team owner, `lead@example.test`. Open **Applications**, select the Spring cycle, and find the submission. Choose **Preview screening assignments** to see how the proposed assignments affect each reviewer’s workload. Select Nora Ellis and Eli Park, then commit both assignments.
3. **Review independently.** Sign in as `reviewer1@example.test` for Nora and `reviewer2@example.test` for Eli. Each reviewer opens the assignment from **My reviews**, reads the answers alongside the rubric, and submits an evaluation. Draft ratings stay private to their author. Both reviews must be submitted before the application can advance.
4. **Publish a decision.** Return as the owner. To finish this demo without an interview, choose **Skip interview and mark ready**. Save an outcome and applicant message, then open **Decisions** to check the recipient and confirm publication. Switch back to the applicant to read the result. If the team later promotes a waitlisted applicant, the earlier decision stays visible until the owner publishes the update.

| Applicant view                                                                                                                      | Reviewer view                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Recruitment page with eligibility, subteams, and the deadline.](docs/demo/recruitment-page.png)](docs/demo/recruitment-page.png) | [![An application alongside the reviewer’s submitted ratings and evidence.](docs/demo/screening-review.png)](docs/demo/screening-review.png) |

## Run a coding interview

After screening, the owner can assign an interviewer. For a coding session, pull the three language images and start the judge in a second terminal using the [judge setup instructions](docs/coding-judge.md#run-in-a-local-terminal). The interviewer picks a question from the team’s bank and releases it when the applicant joins the room.

Depending on the question, applicants can write their solution in C++20, Python 3, or Java. They can run visible examples, download an offline kit to work on their laptop, or submit a solution for grading against the examples and private cases. The interviewer sees the submitted source, language, and verdict alongside the evaluation. [Interview walkthrough](docs/coding-judge.md#running-an-interview)

For spoken questions, the interviewer can prepare prompts in advance and take notes beneath each one during the conversation. Once the interviewer submits the evaluation, the lead can mark the application ready for a decision.

## Notification worker

Run `pnpm worker:once` to capture queued receipts, invitations, and decision emails in `.outbox-capture/`. Open a captured decision email to follow the link back to the applicant portal. Owners and leads can inspect the status of individual messages in **Notifications**. [Email delivery guide](docs/notification-delivery.md)

## Verify locally

Run `pnpm typecheck`, `pnpm lint`, and `pnpm test` for the TypeScript, lint, and unit checks. The integration and browser suites change fixture data, so run them against a disposable Supabase database. The [CI workflow](.github/workflows/ci.yml) shows the full sequence, including Docker judge checks, browser tests, and the production build.

## License

[MIT License](LICENSE). The bundled [picojson header](public/coding-kit/picojson.h) retains its own license.
