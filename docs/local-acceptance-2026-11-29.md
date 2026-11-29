# Local pilot acceptance, November 29, 2026

Tested the working tree based on `25629da` for [issue #21](https://github.com/SpencerLiang0114/InterviewFlow/issues/21), including the local split between demo and test seed data and the invitation and assignment changes described below. Manual screen-reader sign-off remains open.

## CI findings

| Finding | Reproduction and result |
| --- | --- |
| Invitation to email sign-in | The original invitation/OTP test and the connected recruitment journey both passed before changes. A new Chromium case reproduced the original-link prompt by first opening an invitation without its fragment, then reopening the complete link in the same tab. Before the fix, clicking **Sign in to continue** left the browser on the invitation. The click handler now stores any valid fragment before navigating. The new regression, the existing wrong-email and correct-email OTP flow, and the three-reviewer journey all passed after the change. The timing of the historical CI failure remains unconfirmed. |
| Concurrent screening assignments | The second historical CI run matched the application alert and the Next.js route announcer. The original test passed locally. The revised test checks for a visible alert containing the screening revision conflict, then refreshes the preview, checks focus and verifies that zero assignments can be committed. |

## Environment and checks

macOS 27.2.1 arm64, Node 26.13.1, pnpm 10.32.1, Next.js 16.4.6 and Playwright 1.65.1 with Chromium. The run used a separate working-tree copy, a fresh Docker Supabase project, Mailpit, captured notifications and the local judge with the three pinned runtime images.

The disposable project used ports 57321 (API), 57322 (PostgreSQL) and 57324 (Mailpit). Startup used `pnpm db:start`, `pnpm local:env` and `pnpm db:reset:test`. Browser tests used `MAILPIT_URL=http://127.0.0.1:57324` with the local judge running. Playwright started the Next.js dev server on port 3000.

| Check | Result |
| --- | --- |
| TypeScript, ESLint and unit tests | Passed, 47 unit tests. |
| Integration | Passed with real local OTP, PostgreSQL and Docker judging enabled. The suite logged 50 passing checks. |
| Production build and client-bundle check | Passed. Scanned 34 browser assets. |
| Four focused Chromium regressions | Passed, including the full connected recruitment journey. |
| Full Chromium suite | First run: 25/26. The coding test saw “Sign-in is temporarily unavailable” immediately after the database reset. On a fresh reset with the CI Auth and REST readiness checks, all 26 tests passed in one run, including C++20, Python 3 and Java execution and review. |

The browser run covered keyboard focus, automated axe checks, mobile and desktop layouts, and recovery after a competing assignment. Issue #21 still requires a documented manual screen-reader walkthrough and a README startup check from a clean checkout of the final revision.
