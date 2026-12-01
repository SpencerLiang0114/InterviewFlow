# Design contract

Kami (紙) editorial system: parchment canvas #F5F4ED, ivory surfaces #FAF9F5, near-black text #141413, warm-gray secondary #504E49 / #6B6A64, borders #E8E6DC, single ink-blue accent #1B365D (selection tint #E4ECF5). Serif (Charter / Songti SC) carries display, headings, brand and the reading document; sans is UI chrome only. Hierarchy is size, space and ink-blue — never weight: only 400 (body) and 500 (headings, labels, `strong`).

Type scale (CSS tokens in `src/app/globals.css`, rem so OS/browser text scaling applies; screen size = Kami print pt × 1.33, floor 12px — no 9/10/11px text):

| Token | Size | Role | Line-height |
|---|---|---|---|
| `--fs-display` | 3rem / 48px (36pt) | Public hero only, fluid `clamp(2rem, 1.375rem + 2.5vw, 3rem)` | 1.10 |
| `--fs-h1` | 1.875rem / 30px (22pt) | Page titles | 1.20 |
| `--fs-h2` | 1.3125rem / 21px (16pt) | Section titles | 1.25 |
| `--fs-h3` | 1.0625rem / 17px (13pt) | Subsections, row and panel titles | 1.30 |
| `--fs-lead` | 0.9375rem / 15px (11pt) | Section introductions, application-document reading text | 1.55–1.75 |
| `--fs-body` | 0.875rem / 14px (10pt) | Workspace body, buttons, table cells | 1.55 |
| `--fs-dense` | 0.8125rem / 13px (9.5pt) | Dense body, counts, secondary rows | 1.45 |
| `--fs-caption` | 0.75rem / 12px (9pt) | Labels, captions, metadata, badges; eyebrows add uppercase + 0.08em tracking in ink-blue | 1.35–1.45 |

`--fs-input: 1rem` is a functional exception for editable fields (prevents iOS focus zoom), not a hierarchy tier. Every `font-size` in the stylesheet must reference one of these tokens; do not reintroduce ad-hoc px sizes or weights 550–700. Controls use 6–8px radii and 4/8/12/16/24/32 spacing. Left alignment and thin warm rules provide structure; type size provides hierarchy.

The distinctive element is a working reading desk: a compact queue, spacious application document, and anchored evaluation alongside it. No decorative hero or score leaderboard. On wide screens: `[200px queue | flexible 70ch document | 344px evaluation]`. Under 1200px the queue becomes a picker; under 900px Application and Discussion tabs keep the document in page flow. Assigned screeners also have a My review tab. Global navigation collapses in focus view.

The public page explains the fictional team's work, subteams, deadline, contact, eligibility, and process. Application fields form four explicit steps. Autosave status reflects server acknowledgement, conflicts retain copyable unsaved text, and submission has a full preview. Tables use actual query counts and URL filters. Review controls expose criterion-specific anchors and distinguish missing evidence. Draft ratings stay private to the assigned evaluator. Authorized staff can read submitted screening reviews and participate in discussion during screening.

Use visible focus, native form labels, error summaries, persistent status, reduced motion, responsive layouts, and helpful empty/error/denied states. Keyboard queue navigation never intercepts editable fields. No disabled future navigation. Browser verification and resulting adjustments are recorded in PLAN.md.
