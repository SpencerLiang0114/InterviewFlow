# Email delivery runbook

## Hosted setup

1. Verify a sending domain in Resend using its DNS records. Use a dedicated sender address for InterviewFlow application notifications and a different sender for Supabase sign-in codes. Give staging and production different application sender addresses if they share a Resend account. Create a sending key scoped to the verified domain for the worker and a separate sending key for Supabase SMTP. Disable click tracking to preserve the staff invitation URL fragment, and disable open tracking for transactional mail. [Resend domains](https://resend.com/docs/dashboard/domains/introduction)
2. During the update, stop the scheduled worker and let in-flight requests finish. Apply the Supabase migrations before deploying the application and worker. Keep the same Resend account, sender string, and application origin for unresolved sends so the request and idempotency key stay stable.
3. Deploy the Edge Function with `./node_modules/.bin/supabase functions deploy resend-delivery --remote=<project-ref>`. The function uses Supabase's built-in server credentials for its database write and verifies Resend's signature before using them. [Function configuration](https://supabase.com/docs/guides/functions/function-configuration)
4. In Resend, add a webhook at `https://<project-ref>.supabase.co/functions/v1/resend-delivery` for `email.delivered`, `email.bounced`, `email.failed`, and `email.suppressed`. In the Supabase dashboard, add the endpoint's signing secret as `RESEND_WEBHOOK_SECRET` and the worker sender's bare address as `RESEND_WEBHOOK_FROM`. [Resend webhook verification](https://resend.com/docs/webhooks/verify-webhooks-requests)
5. Configure the separate worker runtime with the variables below. Schedule `pnpm worker:once` once per minute and monitor its exit code and aggregate counts. Each run processes up to ten due events. In the Next.js deployment, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the same Supabase project.

| Runtime                | Variable                     | Value                                                       |
| ---------------------- | ---------------------------- | ----------------------------------------------------------- |
| Worker                 | `OUTBOX_TRANSPORT`           | `resend`                                                    |
| Worker                 | `OUTBOX_APP_ORIGIN`          | Public HTTPS application origin without a path              |
| Worker                 | `OUTBOX_SUPABASE_URL`        | Hosted Supabase project URL                                 |
| Worker                 | `OUTBOX_SUPABASE_SECRET_KEY` | Supabase server key for the worker                          |
| Worker                 | `RESEND_API_KEY`             | Resend worker sending key                                   |
| Worker                 | `OUTBOX_FROM`                | Verified application sender, optionally with a display name |
| Supabase Edge Function | `RESEND_WEBHOOK_SECRET`      | Signing secret for the Resend webhook                       |
| Supabase Edge Function | `RESEND_WEBHOOK_FROM`        | Bare email address used by `OUTBOX_FROM`                    |

## Supabase Auth OTP

In the hosted Supabase dashboard, configure the public HTTPS application URL under Auth URL Configuration. Under Authentication → Emails → SMTP Settings, use host `smtp.resend.com`, port `465`, username `resend`, the dedicated SMTP sending key as the password, and the verified OTP sender address and display name. Enable custom SMTP before editing the templates. Supabase Free projects using the default mailer reject template changes. [Resend SMTP setup for Supabase](https://resend.com/docs/send-with-supabase-smtp)

Under Email Templates, set both **Confirm signup** and **Magic link** to the subject `Your InterviewFlow sign-in code` and the HTML in [otp.html](../supabase/templates/otp.html). Set the OTP length to six digits and the expiry to 600 seconds to match the template. Use the [hosted Auth rate limits](rate-limits.md#hosted-auth), including the 60-second resend interval. Local Auth uses Mailpit and local application notifications use the worker's file capture. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

## Troubleshooting

Use the event ID from the workspace or outbox to search worker logs. See [Activity and diagnostics](activity-diagnostics.md#trace-a-notification) for log fields and retry dispositions.

- **Queued or sending**. Check the worker schedule, logs, and backlog. Claims expire after one minute. Automatic attempts use delays of 1, 2, 4, and 8 minutes and stop after five attempts.
- **Send failed**. Check the worker credentials, verified sender, provider rate limits, and Resend's request logs. Once resolved, choose **Retry email** or use `pnpm worker:retry <event-uuid>` as an operator. Both reuse the same event and idempotency key. If a send was uncertain for 23 hours, inspect the original request in Resend before deciding how to follow up. Resend retains idempotency keys for 24 hours. [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)
- **Accepted for delivery**. The worker recorded acceptance. Check the Resend email log, webhook sender and subscription, signing secret, and HTTP response. A `400` indicates invalid signature or event data. A `503` indicates missing function configuration or a failed database write. After fixing the endpoint, replay the event in Resend. If acceptance predates this migration, its Resend email ID was never recorded and the status remains at acceptance.
- **Delivered, bounced, delivery failed, or suppressed**. These reflect the provider's latest delivery event. Delivered means the receiving server accepted the email. For a bounce, failure, or suppression, review the address and provider diagnostics with the operator. The retry action applies to failures that occurred before confirmed provider acceptance.
- **OTP missing or invalid**. Check Supabase Auth logs, SMTP settings, the Resend SMTP email log, and signup and magic-link templates. If the code arrives, verify it using the same sign-in form that requested it.

Privileged operators can locate an event and correlate it with the Resend email log:

```sql
select id, kind, status, attempt_count, failure_summary, accepted_at, provider_email_id
from public.outbox_events where id = '<event-uuid>';
```

## Staging verification

Use controlled test mailboxes and fictional records. Record the date, deployment revision, notification type, and result. Redact addresses, tokens, and raw provider data before sharing evidence.

| Flow                | Evidence to record                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application receipt | Submit once, find the email, open the HTTPS receipt link, and confirm acceptance and delivery in the cycle.                                       |
| Staff invitation    | Create a reviewer invitation and sign in as the invitee. Redeem the link from the email and confirm the delivery status under Staff invitations.  |
| Published decision  | Publish a fictional decision once. Follow its email link, verify the published result in the applicant portal, and confirm delivery in the cycle. |
| OTP                 | Request and verify a code from the controlled mailbox. Repeat for a returning account to exercise both templates.                                 |
| Failure and replay  | Exercise a Resend bounce test address. Confirm the status becomes Bounced, then replay the webhook and verify that the status is unchanged.       |

Local verification covers the three rendered application emails and their links, OTP sign-in through Mailpit, signed webhook validation and replay, and scoped status and retries.

On November 17, 2026, staging deployed `resend-delivery` from `26f882d`. The hosted endpoint returned HTTP `503` with the webhook secrets unset. Supabase rejected the OTP template update while the project used its default mailer. Live verification of OTP and the three notification types requires the verified Resend sender, custom SMTP, and the signed webhook subscription. [Staging Edge Functions](https://supabase.com/dashboard/project/sxwunrchtgiofshqjyqa/functions) · [Issue #14](https://github.com/SpencerLiang0114/InterviewFlow/issues/14)
