# M2 workflow review — issue #32

Scope: issues #1–#9, checked against their acceptance criteria and the implemented local workflows. This pass preserves the design contract and database authorization boundaries. Pilot acceptance remains in #21.

## Design plan

Palette: canvas `#F7F8F5`, paper `#FFFFFF`, ink `#1D2925`, secondary text `#58655E`, forest actions `#245C46`, selection `#EAF2EC`; existing `#DCE3DD` rules and destructive color retain their semantic roles.

Type: the existing system sans stack; 28px page titles, 18px section headings, 14px workspace text, 16px editable fields. Left alignment, short explanatory paragraphs, and the existing 4/8/12/16/24/32px spacing scale.

Layout: management extends the working reading desk with a clear page heading and generous form surface. Related metadata shares a row on desktop and stacks on mobile. Staff invitations and the roster have separate, named sections. Assignment proposals remain adjacent to the queue and explicitly describe the pending commit.

```text
Desktop                             Mobile
navigation | organization / cycle   organization / cycle
           | page title             navigation + account access
           | section + explanation  page title
           | [field] [field]         section
           | [long-form field]      [field]
           | action + save status   [action] + save status
```

Interaction: acknowledge server saves, mark subsequent edits unsaved, announce failures, preserve local work on conflicts, restore focus when dismissing previews, and keep organization and account access visible at mobile widths. Use plain task names and role-specific explanations. Review evidence and discussion retain their existing gate and responsive reading layout.

Review against the brief: an initial two-column management dashboard would squeeze the already long question/rubric editors at intermediate widths. Keep one main form column, use paired rows only for short metadata, and distinguish sections with spacing and rules. Do not add ornamental cards, a new typeface, or animation. The reading workspace remains the distinctive element.

## Findings

The original 12 browser tests passed before UI changes. A separate baseline browser probe reproduced the save-feedback and focus defects below. Screenshots use fictional local fixtures. Baseline screenshots were taken after that suite, so its extra organizations, cycles, and invitations appear in some images.

| Priority / flow | Reproduction and impact | Resolution |
| --- | --- | --- |
| P2 — cycle/profile saves (#1–#2) | Save a cycle, then edit its deadline or title. “Cycle saved.” stays visible even though the new edit is local. The profile behaves the same way. Add/remove question buttons also provide no save-state feedback. | Explicit unsaved, saving, saved, and failure states. Structural edits mark the draft dirty. Failed saves retain fields and focus an announced error summary; revision conflicts retain the copy-before-reload recovery. |
| P2 — mobile workspace (#5) | At 390px the sidebar hides the team name, identity, applicant portal, and sign-out control. A single-organization account has no remaining organization label. | Persistent organization/cycle context in the topbar; a keyboard-operable mobile account disclosure with portal and sign-out actions. |
| P2 — assignment keyboard flow (#7) | Select an application, open its preview, then choose Close preview. Focus falls to the document body after the focused form disappears. | Focus returns to the preview trigger. Refreshing a stale preview focuses its heading. Pending work is visible and announced; the preview explains eligibility and explicit commit. |
| P2 — staff access (#3–#4) | Revoke a pending invitation: the link is invalidated immediately without showing the consequence. Deactivate a member: the inline confirmation has no Cancel action or focus handoff. | Invitation revocation uses a native dialog with consequences, Cancel, Escape, and focus return. Membership confirmation focuses Cancel and returns focus when canceled. Successful membership changes focus the updated roster row. |
| P3 — management hierarchy (#1–#4) | Open Staff: the page title, invitation heading, invitation records, and member records run together. Open cycle management at 390px: nested horizontal padding leaves a narrow editing surface. | Separate invitation/roster sections, role guidance, active-member counts, consistent section spacing, paired short metadata fields on desktop, and a wider single-column mobile form. |
| P3 — filtered empty queue (#6) | Search for a nonexistent applicant. The empty state says to clear filters but provides no action. | Clear filters resets search/view filters while retaining organization, cycle, and My reviews context. The horizontally scrollable queue has an accessible region label and keyboard focus. |
| P3 — organization navigation (#5) | Organization links on management pages point back to Applications. Switching teams drops the current management task. | Cycle management and Staff retain their section when switching organizations. A reviewer-only membership falls back to My reviews; the browser regression covers this mixed-role case. |
| P3 — invitation recovery (#4) | Accept a link while signed in to another email. The error names the mismatch but does not connect it to the available recovery action. | Wrong-email feedback names Use a different email and explains which address to verify. Invalid links direct the invitee to reopen the complete link or request a replacement. |

## Rendered evidence

| Surface | Before | After |
| --- | --- | --- |
| Cycle management | [Desktop](screenshots/issue-32/cycles-before-desktop.png) | [Draft desktop](screenshots/issue-32/cycle-draft-after-1440.png), [draft mobile](screenshots/issue-32/cycle-draft-after-390.png) |
| Staff | [Desktop](screenshots/issue-32/staff-before-desktop.png), [mobile](screenshots/issue-32/staff-before-mobile.png) | [Desktop](screenshots/issue-32/staff-after-1440.png), [mobile](screenshots/issue-32/staff-after-390.png) |
| Assignment preview | [Mobile](screenshots/issue-32/assignment-before-mobile.png) | [Desktop](screenshots/issue-32/assignment-after-1440.png), [mobile](screenshots/issue-32/assignment-after-390.png) |
| Queue | Existing reading-desk layout retained | [Mobile](screenshots/issue-32/queue-after-390.png) |
| Discussion | Existing evidence/thread layout retained | [Desktop](screenshots/issue-32/discussion-after-1440.png), [mobile posted comment and focus](screenshots/issue-32/discussion-posted-after-390.png) |

Screenshots were visually inspected. The refinement pass reduced excess metadata-field spacing after the first render. The assignment workload table remains legible at 390px; long queues scroll inside their named region. Comment entry and actions stay in page flow below the evidence. Additional discussion captures cover 899, 900, 1199, and 1200px.

## Workflow coverage

- **Cycle configuration/publication:** create/reopen, all five question types, reordering/removal, rubric anchors, invalid publication, saved preview, publication freeze, profile edits, deadline extension, close/archive, network failure, and conflicting revisions. Native invalid fields keep submission local; server errors receive focus. Preview and Back to editing restore focus to the relevant heading.
- **Staff/invitations:** owner, lead, reviewer, and tenant restrictions are checked by integration tests. Browser coverage exercises roster management, last-owner recovery, invitation copy, wrong-email OTP recovery, acceptance, revocation confirmation, cancellation, and loss of review access in an already-open page. Expired/revoked/duplicate invitation transitions are also checked directly against PostgreSQL with real sessions.
- **Workspace/queue:** explicit organization/cycle, draft and empty-cycle actions, reviewer empty state, invalid scope, exact counts, literal and combined filters, pages beyond 1,000 records, selection, cross-page review navigation, Back, and direct links. The new empty-state reset preserves scope.
- **Assignments:** workloads and distinct eligible choices, shortages, explicit commit, competing commits, stale preview refresh, recusal/revocation confirmation, replacement, and submitted-review races. UI tests cover both queue and detail entry points; shortage and concurrent eligibility boundaries remain covered in integration.
- **Review/discussion:** independent drafts, hidden pre-gate HTML/response payloads, two-review unlock, immutable submitted evidence, comment validation, keyboard posting, failed/lost-response retry with deduplication, and open-tab membership revocation. Existing server-loading/error/denied recovery is preserved. Reduced-motion mode is enabled during the breakpoint sweep.

The connected browser journey uses `pnpm bootstrap organization` after owner OTP verification, then normal UI actions to create/configure/preview/publish a cycle, invite and accept three reviewers, submit an application, preview/commit assignments, recuse and replace one reviewer, submit two independent reviews, and post discussion. There are no administrator application or assignment writes in that journey.

## Remaining verification boundaries

Manual screen-reader testing, additional browser engines, real email delivery, and hosted/pilot acceptance remain tracked by #21 and the existing M3/M4 roadmap. This pass checks Chromium keyboard interactions, focus visibility/restoration, native labels, announced status/errors, axe contrast rules, and responsive overflow. It does not claim manual assistive-technology certification.

## Verified locally on November 16, 2026

- `pnpm typecheck` and `pnpm lint`: passed, zero lint warnings.
- `pnpm test`: 22 unit tests passed.
- `pnpm test:integration`: all core/discussion, cycle, membership, invitation, queue, and assignment groups passed with real local OTP sessions and PostgreSQL after a fresh database reset.
- `pnpm test:e2e`: 16 tests passed on the final fresh local stack, including the connected bootstrap-to-discussion journey and the preserved M1 privacy assertions.
- `pnpm build`: production build passed.
- Axe: zero violations on representative cycle, staff, invitation recovery, queue, assignment, and discussion screens. No page overflow at 390px/1440px or at the review layout's 899/900/1199/1200px boundaries. The full suite also retains public/applicant/review accessibility checks.

Reproduction sequence: `pnpm db:start`, `pnpm local:env`, `pnpm db:reset`, static/unit checks, `pnpm test:integration`, `pnpm db:reset`, `pnpm test:e2e`, `pnpm build`. Reset between the integration and browser suites because they deliberately alter memberships, assignments, and cycle lifecycle. All eight findings above are resolved in this pass; the remaining verification boundaries stay in #21.
