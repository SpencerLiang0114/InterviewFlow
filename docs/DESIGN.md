# Design contract

Kami (紙) editorial system: parchment canvas #F5F4ED, ivory surfaces #FAF9F5, near-black text #141413, warm-gray secondary #504E49 / #6B6A64, borders #E8E6DC, single ink-blue accent #1B365D (selection tint #E4ECF5). Serif (Charter / Songti SC) carries display, headings, brand and the reading document; sans is UI chrome only. Hierarchy is size, space and ink-blue — never weight: only 400 (body) and 500 (headings, labels, `strong`).

The type scale in `src/app/globals.css` uses rem units and a 12px caption floor. Display and page titles scale with the viewport.

| Token | Size | Role | Line-height |
|---|---|---|---|
| `--fs-display` | 2.65–4.5rem / 42–72px | Public team name | 1.10 |
| `--fs-h1` | 1.875–2.375rem / 30–38px | Page titles and the application deadline | 1.20 |
| `--fs-h2` | 1.5rem / 24px | Section titles | 1.25 |
| `--fs-brand` | 1.3125rem / 21px | Wordmark | 1.20 |
| `--fs-h3` | 1.125rem / 18px | Subsections, prompts and panel titles | 1.30 |
| `--fs-lead` | 1.0625rem / 17px | Application responses and reading text | 1.55–1.75 |
| `--fs-body` | 0.875rem / 14px (10pt) | Workspace body, buttons, table cells | 1.55 |
| `--fs-dense` | 0.8125rem / 13px (9.5pt) | Dense body, counts, secondary rows | 1.45 |
| `--fs-caption` | 0.75rem / 12px (9pt) | Labels, captions, metadata, badges; eyebrows add uppercase + 0.08em tracking in ink-blue | 1.35–1.45 |

`--fs-input: 1rem` is a functional exception for editable fields (prevents iOS focus zoom), not a hierarchy tier. Every `font-size` in the stylesheet must reference one of these tokens; do not reintroduce ad-hoc px sizes or weights 550–700. Controls use 6–8px radii and 4/8/12/16/24/32 spacing. Left alignment and thin warm rules provide structure; type size provides hierarchy.

The workspace header holds the team and cycle context. Recruitment and team tools share a sidebar on desktop and a Menu disclosure on phones and tablets. The queue keeps each applicant's name, stage or personal progress, and next action together. Narrow rows also show the screening count or assigned task. Secondary filters expand above the list. [Mobile queue before and after, 375 × 840](design/mobile-queue-comparison.png)

The review desk pairs the application with an evaluation for assigned screeners and a section index for other staff. Prompts, applicant responses, and optional question guidance have distinct treatments. Below 1200px a picker replaces the queue rail. Below 900px Application, Discussion, and the assigned screener's My review use separate views. [Reviewer reading desk with the rating guide open](design/reviewer-reading-desk.png)

The public page explains the fictional team's work, subteams, deadline, contact, eligibility, and process. Application fields form four explicit steps. Autosave status reflects server acknowledgement, conflicts retain copyable unsaved text, and submission has a full preview. Tables use actual query counts and URL filters. Review controls expose criterion-specific anchors and distinguish missing evidence. Draft ratings stay private to the assigned evaluator. Authorized staff can read submitted screening reviews and participate in discussion during screening.

Use visible focus, native form labels, error summaries, persistent status, reduced motion, responsive layouts, and helpful empty/error/denied states. Keyboard queue navigation never intercepts editable fields. No disabled future navigation. Browser verification and resulting adjustments are recorded in PLAN.md.
