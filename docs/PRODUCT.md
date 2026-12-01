# InterviewFlow

InterviewFlow runs recruitment for student teams. The Fieldwork Collective pilot uses fictional applicants and staff. One account can hold different responsibilities in different organizations.

## Responsibilities and permissions

| Role | Owns | Can see and act on |
| --- | --- | --- |
| Applicant | Their draft, résumé, submission, interview responses, and withdrawal | The public cycle, their saved answers and receipt, an active interview room with released questions, and their latest published result and message. |
| Reviewer | Evidence and a recommendation for each assigned screening or interview | **My reviews** contains their active screening and interview assignments. They can submit or recuse, read submitted screening reviews, and participate in the application discussion. The assigned interviewer edits spoken questions, observations, and their private evaluation. |
| Lead | The cycle, staffing coverage, interview routing, final outcomes, and applicant communications | **Applications** spans submitted applications for the selected team and cycle. Leads assign and replace evaluators, waive eligible interviews, mark applications decision-ready, draft outcomes, confirm publication, and manage delivery. They can invite and manage reviewers. |
| Owner | Organization membership and succession, plus the lead workflow | Owners can invite and change all staff roles. At least one owner must remain active. A lead or owner who takes an evaluation assignment submits their own work through **My reviews**. |

Roles apply per organization. Active staff applying to another team use the applicant portal. A draft or submitted application prevents an active staff grant in the same organization. After withdrawal, a subsequent staff grant still excludes the applicant from staff access to their own file. Staff invitations require the invited email to redeem a single-use link within seven days. Deactivation revokes assignments and preserves submitted evidence.

## Recruitment lifecycle

| Stage | Who acts next | What completes the handoff |
| --- | --- | --- |
| Configure and open | Lead or owner | Publish the eligibility, deadline, subteams, application questions, and screening rubric. Unpublished cycles are visible to leads and owners. Closing intake stops new applications and submissions while assigned reviews can continue. |
| Apply | Applicant | Verify email, save answers, optionally attach one private PDF up to 3 MiB, and submit before the deadline. Submission freezes the copy, issues a receipt, and adds the application to the team queue. A closed draft stays private and accessible. |
| Screen | Lead assigns, each reviewer evaluates | Fill two distinct screening slots. Reviewers own their rubric drafts. Each submission freezes that review. Authorized colleagues can discuss the application and read submitted screening evidence during screening. Both submissions are required to advance. |
| Route and interview | Lead chooses the route, assigned interviewer owns the evaluation | After screening, waive the interview or assign it. The applicant can enter an active room from **My applications**. The interviewer or lead releases prepared coding questions after the applicant joins. A recusal opens a replacement slot. Once assigned, the interview requires a submitted evaluation and a lead’s decision-ready action. |
| Decide and publish | Lead or owner | Save an outcome, private rationale, and applicant message. Preview the named recipient and exact message and confirm publication once the evidence is complete. Publication updates the portal, records the version, and queues a notification. |
| Correct or withdraw | Lead owns a correction, applicant owns withdrawal | A correction or waitlist promotion returns to **Decision pending** until republished. The applicant continues to see the last published version. Withdrawal closes staff work and removes the applicant from recipient exports. Their receipt and any published result remain accessible. |

Screening completion records both contributing assignments and reviews. A later revocation preserves that record. Each discussion post retains its author, server timestamp, and up to 2,000 characters of plain text in the append-only thread.

All active staff can contribute versioned questions to their organization’s question bank. Leads and owners can designate a reviewer to export addresses for published outcomes in one cycle. That grant confers recipient-list access only. Spoken interview notes are shared with the assigned interviewer and authorized leads and owners. Draft rubric ratings and the recommendation are private to the evaluator until submission.

## Workflow findings and changes

| Friction in the pilot | Implemented change |
| --- | --- |
| Sign-in sent staff to the applicant dashboard, and a team’s recruitment page offered its own staff a form the database would reject. | A general sign-in opens the account’s staff workspace or applicant dashboard. Explicit return links retain their destination. The public cycle shows eligibility and subteam descriptions, opens an existing application, and directs that team’s staff to the scoped workspace. |
| An applicant could have an open interview while their dashboard still said “Received.” Closed drafts still offered submission. | The portal identifies the team and cycle, links directly to an active room, and shows when submissions have closed. Published outcomes come from the applicant’s own decision record. |
| Opening the newest cycle could produce an empty reviewer queue. A reviewer who had submitted could appear incomplete while waiting on a colleague, and an interviewer saw a vacant screening panel. | The default personal queue prefers a cycle with outstanding work. Its filters and task labels use the signed-in evaluator’s assignments. The screening editor appears for the assigned screener, and the interview action opens the interview section. |
| The team queue sent leads to “Read evidence” for several different jobs and kept counting published decisions as pending. | Rows link to the missing screening assignment, interview route or evaluation, decision draft, or recipient preview. **Interviews**, **Decision pending**, and **Published** expose the corresponding work. A new draft revision returns a published case to the pending queue. |
| Every reviewer saw an email-export link, including those who could never use it in that cycle. | Navigation and the export page use the cycle-specific grant. The export operation checks the grant again when the reviewer requests addresses. |

The pilot deletes application data 12 months after the team closes the cycle. Applicants may contact the team to request earlier deletion after verifying their identity. [Retention runbook](retention.md)

## Local pilot features

- **Interview Guide.** Applicants can read the same preparation guide from a public recruitment page and from their application. [Guide source](../src/app/interview-guide/page.tsx) · [#47](https://github.com/SpencerLiang0114/InterviewFlow/issues/47)
- **Decision email lists.** Owners, leads, and reviewers designated for a cycle can copy the addresses of everyone whose latest published outcome is Accepted, Waitlisted, or Rejected. The export deduplicates addresses and omits withdrawn applications. Staff can paste the list into Bcc in their own mail client. [#48](https://github.com/SpencerLiang0114/InterviewFlow/issues/48)

### Live interview notes by question

The assigned interviewer prepares an ordered list of spoken questions and writes observations beneath each one. Colleagues with access to the interview see additions, edits, and deletions as the interviewer types. Opening or reconnecting to the interview shows the latest synced notes under each question.

Draft rubric ratings and the recommendation stay private to the assigned interviewer until submission. Submitting the evaluation freezes the questions and their notes alongside the rubric, including prompts left blank. [#53](https://github.com/SpencerLiang0114/InterviewFlow/issues/53)

### Markdown question editor

Owners and leads write application questions in the cycle editor. Interviewers write spoken questions in the interview workspace. In either place the author can type or paste one Markdown document, preview the questions, and adjust the split before saving.

This document produces two questions. The bullets provide context for the first question.

```markdown
## Tell us about a project you built.
- What problem were you solving?
- What did you contribute?

## What would you change if you did it again?
```

The editor recognizes question headings such as `##`, or top-level numbered items in a document without question headings. Supporting paragraphs, nested lists, and fenced code stay with their question. The application form displays each question with its own answer field, preserving its type, required flag, options, and limits. Each spoken question has its own note field. Existing published forms and submitted records retain their original questions and answers. [#54](https://github.com/SpencerLiang0114/InterviewFlow/issues/54)

### Coding interview languages

Staff can prepare a question for C++20, Python 3, and Java, with starters and optional drivers for each language. The editor can import a LeetCode description, examples, and available starters. Applicants choose a supported language, run the same visible examples, and submit against the same private cases. Switching languages preserves a separate draft for each one. Offline kits use the selected language. [Local coding judge](coding-judge.md)

Reviewers see the submitted language, source, question version, and verdict together. Existing C++ questions and custom drivers run as C++20, and reviewers can reopen past submissions. [#55](https://github.com/SpencerLiang0114/InterviewFlow/issues/55)
