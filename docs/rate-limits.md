# Rate limits

InterviewFlow uses shared Postgres counters for writes and sign-in actions. Supabase Auth also enforces its own limits at the Auth API.

| Operation | Scope | Budget |
| --- | --- | --- |
| Request a sign-in code in InterviewFlow | Normalized email | 12 attempts per 10 minutes |
| Verify a sign-in code in InterviewFlow | Normalized email | 10 attempts per 5 minutes |
| Create a staff invitation | Signed-in staff member | 50 per hour |
| Accept a staff invitation | Signed-in invitee | 12 per 10 minutes |
| Start an application | Signed-in applicant | 12 per 10 minutes |
| Submit an application | Signed-in applicant | 12 per 10 minutes |
| Autosave an application | Signed-in applicant | 40 per minute |
| Save a screening or interview draft | Signed-in evaluator | 60 per minute across both |
| Submit a screening or interview evaluation | Signed-in evaluator | 60 per 5 minutes across both |
| Post to staff discussion | Signed-in staff member | 30 per minute |
| Authorize a PDF upload | Signed-in applicant | 6 per 10 minutes |
| Publish a cycle or decisions | Signed-in staff member | 12 per 5 minutes across both |
| Retry notifications in the workspace | Signed-in staff member | 20 per 5 minutes |
| Retry notifications with `pnpm worker:retry` | Operator credential class | 40 per 5 minutes for the project |

A window starts with its first admitted request. The write counter commits with the RPC, including successful idempotent replays. Rejected transactions preserve their validation or authorization error and roll back the counter. Sign-in attempts and PDF reservations commit their counters before the call to Auth or Storage. Workers process scheduled deliveries independently of the manual retry budget.

Authenticated RPCs derive the actor from Supabase's verified session. The PDF route verifies the session and draft ownership before invoking a service-only reservation. The private Storage bucket grants no direct applicant uploads. The app ignores client-supplied forwarding headers. The counter table stores an operation, a hashed actor UUID or keyed email digest, a count, and an expiry. A Supabase Cron job removes expired records every five minutes.

The Data API and PDF route return HTTP 429 with `Retry-After` in seconds. The UI shows the wait. Application and screening autosave keep the latest text in the current tab and retry it when the window ends. The saved indicator appears after the draft revision is acknowledged.

## Hosted Auth

Apply the migration and set the server-only `SUPABASE_RESUME_SECRET_KEY` for the same Supabase project. Sign-in uses it to check the private OTP budget before contacting Auth. Configure custom Auth SMTP using the [email delivery runbook](notification-delivery.md).

In Supabase **Authentication → Rate Limits**, set **Email sent** to 200 per hour, **Sign-ups and sign-ins** to 120 per 5 minutes, and **Verification requests** to 90 per 5 minutes. Keep IP address forwarding disabled. Set the email OTP resend interval to 60 seconds and expiry to 600 seconds under the email provider settings. Supabase enforces project email volume, per-address send cooldown, and trusted network limits on direct Auth calls. The app's per-address budgets apply to InterviewFlow sign-in. The app uses a 60-second retry suggestion for provider 429 responses. [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)

For the local Mailpit flow, the resend interval is one second. The stock CLI stack uses permissive email delivery and leaves GoTrue's trusted IP rate-limit header unset. For self-hosted Auth, keep GoTrue behind the gateway and configure `GOTRUE_RATE_LIMIT_HEADER` with a header the gateway overwrites from the connection IP. [GoTrue configuration](https://supabase.github.io/auth/)

## Verify before the pilot

- Check that `expire-interviewflow-rate-limits` is active in Supabase Cron.
- Send two OTP requests for a staging mailbox within 60 seconds using the direct Auth API. Confirm the second returns 429, then retry after the cooldown.
- In staging, exercise the verification limit with invalid codes from a controlled source. Rotate client-supplied forwarding headers and confirm they do not evade the provider's limit.
- Check that a burst across independent sessions of one applicant produces the same write budget through direct RPCs and the application. Exercise typing through a throttled autosave and reload after the retry to confirm the latest text persisted.
