# Staff activity and operational diagnostics

## Activity visibility

- **Organization activity** is for active owners and leads of the selected organization. It shows cycle and profile changes, staff invitations, and membership changes.
- **Application activity** is linked from the staff review page. Active owners and leads can read workflow activity on submitted applications in their organization. Active assigned reviewers and interviewers see the submission and activity for their own assignments and submitted evaluations while they retain application access.
- Applicant ownership never grants access to the staff timeline. Withdrawal, assignment closure, membership deactivation, and tenant boundaries follow the staff review access rules. The database filters rows before pagination and returns metadata only. Review drafts do not generate timeline entries, and hidden peer activity does not affect a reviewer's page length.
- Timestamps are recorded by PostgreSQL. Organization activity displays UTC and application activity uses the cycle timezone. Actor names use the organization's staff directory. Applicant actions use the label **Applicant**. Versions come from publication or configuration records and are displayed when available. Membership and application-submission revisions are captured for new events.

## Trace a submission or publication

1. Ask for the **Reference** shown with the failure and its approximate time. Search the Next.js server logs for the exact `correlation_id`. The record identifies `application.submit` or `decision.publish` and carries an application or cycle ID respectively. Find the same entity in the staff workspace to inspect its current state and activity.
2. For submission, check for **Application submitted** and the receipt notification. For publication, check for **Decision published** and its version on the application. The publication notification carries the same application ID and version. A committed retry of the same request preserves the submission or publication rather than creating a duplicate.
3. Use the category and retry disposition to determine what to do next.

| Log field                                                 | Operator action                                                                                    |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `rate_limited` / `after_delay`                            | Wait for `retry_after_seconds`.                                                                    |
| `revision_conflict` or `resume_changed` / `after_refresh` | Reload current state and confirm the current résumé selection or decision preview before retrying. |
| `validation` / `after_correction`                         | Correct the input.                                                                                 |
| `unavailable` / `none`                                    | Verify eligibility, live access, and the current application or cycle state.                       |
| `database_unavailable` / `after_recovery`                 | Check Supabase health. Verify the current state before retrying once connectivity returns.         |
| `unexpected` / `after_investigation`                      | Inspect platform health and the referenced entity before deciding whether to replay.               |

## Trace a notification

Find the Event ID in the Notifications workspace, then search the scheduled worker logs for `event_id`. A worker `correlation_id` associates failure records with the batch summary or with a claim failure before an event ID was available. A retry failed in the workspace or CLI emits `notification.retry` with its own reference and the same outbox ID.

- `automatic` means the database scheduled another attempt. Check `attempt_count` and `next_attempt_at` before intervening.
- `next_run` and `after_lease` indicate a database failure in the worker. Check database connectivity and the worker schedule. A claimed event becomes eligible again after its lease expires.
- `check_status` means inspect the outbox entry for exhausted attempts, a stale lease, cancellation, or an expired deduplication window. Use the retry control only if the event is eligible. Follow the [email delivery runbook](notification-delivery.md#troubleshooting) for provider acceptance, webhook failures, and manual replay.

The diagnostic records contain timestamps, operation names, opaque identifiers, and safe status categories. Access to production logs is for operators. Share correlation IDs and categories in support reports, and keep OTPs, tokens, signed URLs, résumés, answers, and review notes out of reports.
