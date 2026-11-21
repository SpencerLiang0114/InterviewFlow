# InterviewFlow

Milestone 1 proves a real applicant submission followed by two independent reviews. The fictional Fieldwork Collective is the Cornell-audience pilot fixture; it has no university affiliation. People may apply in one organization and review in another.

Applicants own drafts and immutable submitted copies. Active staff cannot apply in their organization; a pending applicant cannot become staff. Owners and leads can read submitted applications in their organization. Reviewers can read only active assignments. Application ownership always excludes private staff material, even after a later membership grant.

Application lifecycle: draft → submitted → withdrawn. Internal workflow is a separate staff-only record. Review drafts belong only to their authorized author. Submitted reviews are immutable. The discussion gate records exactly two completed distinct screening reviewers, freezes their assignment/review IDs, and never resets after revocation. Revocation removes future access but preserves completed contributions.

Milestone 1 includes OTP authentication, a public cycle, acknowledged/versioned drafts, receipt, applicant dashboard, a paginated staff table, review queue, anchored evaluations, and unlocked evidence.

The workspace now includes cycle configuration for owners and leads, and a staff directory for active members. Owners administer staff roles and status, and leads can deactivate and reactivate reviewers. Membership changes preserve at least one active owner. An owner who steps down can regain access through another owner. Reactivation leaves revoked review assignments closed.

Owners can invite staff to any role, and leads can invite reviewers. The staff directory shows each invitation’s status and lets authorized staff revoke pending invitations. The invitee verifies the intended email and accepts a single-use link within seven days to join the team.

After screening unlocks discussion, active owners, leads, and assigned reviewers can post plain-text comments of up to 2,000 characters. The thread is append-only. Each comment records the author and server time, and stays visible to authorized staff after the author loses access.

After screening, owners and leads can require an interview or waive it before an assignment is made. An assigned interview requires a submitted evaluation before the application can advance to decision-ready.

Leads and assigned reviewers prepare versioned questions and release them individually after the applicant enters the room. The question editor imports LeetCode descriptions, examples and C++ starters. Applicants can run C++20 in the browser workspace or download the examples for offline practice, then submit for grading. Staff review each question’s source and verdict alongside the interview rubric. [Local coding judge](coding-judge.md)

Owners and leads can save revisioned drafts for accepted, waitlisted, and rejected outcomes. A draft has a separate internal rationale and applicant message. Owners and leads preview recipients, outcomes, and exact messages before selecting and confirming a publication. Applicants see their own latest published result and message in the portal. Corrections and waitlist promotions require a new publication. Each publication records an audit event and queues a notification intent.

Applicants can attach one private PDF résumé up to 3 MiB. The selected file becomes part of the immutable submitted copy. The applicant and currently authorized staff can download it from the application.

Development data is fictional. Seed addresses use example.test.

The pilot deletes application data, including drafts and withdrawn applications, 12 months after the team closes the cycle. Applicants can contact the team to request earlier deletion after verifying their identity. See the [retention runbook](retention.md) for scope, maintenance, and recovery.

## Planned for the local pilot

- **Interview Guide.** Applicants will be able to read the team’s published guidance from the public recruitment page and from their application. [#47](https://github.com/SpencerLiang0114/InterviewFlow/issues/47)
- **Decision email lists.** Owners, leads, and reviewers designated for a cycle will be able to copy the addresses of everyone whose latest published outcome is Accepted, Waitlisted, or Rejected. The export will omit withdrawn applications. The reviewer can paste one group into Bcc and send from their own mail client. [#48](https://github.com/SpencerLiang0114/InterviewFlow/issues/48)

### Live interview notes by question

The assigned interviewer will prepare an ordered list of questions to ask aloud and write observations about each answer directly beneath its question. A colleague authorized to view the same interview, such as a team lead, will see additions, edits, and deletions as the interviewer types. Updates will appear on the colleague’s open page without a manual save, evaluation submission, or refresh. Opening or reconnecting to the interview will show the latest synced notes under the corresponding questions.

Live notes are for staff with current access to that interview. Draft rubric ratings and the recommendation will stay private to the assigned interviewer until submission. Submitting the evaluation will freeze the questions and their notes alongside the rubric, including any prompts the interviewer chose to leave blank. [#53](https://github.com/SpencerLiang0114/InterviewFlow/issues/53)

### Markdown question editor

Owners and leads will write application questions in the cycle editor. Interviewers will write spoken questions in the interview workspace. In either place the author can type or paste one Markdown document, see the proposed questions immediately, and correct the split by editing the source before saving.

For example, this document should produce two questions. The bullets provide context for the first question.

```markdown
## Tell us about a project you built.
- What problem were you solving?
- What did you contribute?

## What would you change if you did it again?
```

The editor will recognize question headings such as `##`, or top-level numbered items in a document without question headings. Supporting paragraphs, nested lists, and fenced code stay with their question. The application form will display each question with its own answer field, preserving its type, required flag, options, and limits. The interviewer’s view will display each spoken question with its own note field. Existing published forms and submitted records retain their original questions and answers. [#54](https://github.com/SpencerLiang0114/InterviewFlow/issues/54)

### Coding interview languages

The local judge currently runs C++20. Staff will also be able to prepare a question for Python 3 and Java, with suitable starter code and any driver needed to call the solution in each language. An applicant will choose a supported language, run the same visible examples, and submit against the same private cases. Switching languages will preserve the applicant’s separate drafts. Offline kits will use the selected language.

The reviewer will see the submitted language, source, question version, and verdict together. Existing C++ questions, including ones with a custom driver, will still run as C++20. Reviewers will be able to read past C++ submissions. [#55](https://github.com/SpencerLiang0114/InterviewFlow/issues/55)
