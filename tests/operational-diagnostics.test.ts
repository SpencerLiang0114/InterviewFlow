import { afterEach, expect, test, vi } from 'vitest';
import { operationalFailure } from '../src/lib/operational-diagnostics';

afterEach(() => vi.restoreAllMocks());

test('submission failure emits only safe metadata and a matching support reference', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const applicationId = crypto.randomUUID();
  const result = operationalFailure(
    { operation: 'application.submit', applicationId },
    {
      code: '23514',
      message: 'Invalid input with full answer and review note',
      details: 'OTP 123456, token and signed URL https://example.test/resume?secret=token',
    },
  );
  const { timestamp, correlation_id, ...record } = JSON.parse(warn.mock.calls[0][0]);
  expect(Date.parse(timestamp)).not.toBeNaN();
  expect(record).toEqual({
    operation: 'application.submit',
    application_id: applicationId,
    category: 'unexpected',
    retry: 'after_investigation',
  });
  expect(result.error).toBe(
    `The request could not be completed. Please try again. Reference ${correlation_id}.`,
  );
});

test('publication conflict and notification rate limit identify the next safe retry', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const cycleId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const publish = operationalFailure(
    { operation: 'decision.publish', cycleId },
    {
      code: 'P0001',
      message: 'Revision conflict: private applicant message',
    },
  );
  const notify = operationalFailure(
    { operation: 'notification.retry', eventId },
    {
      code: 'PT429',
      details: '15',
      message: 'private invite token',
    },
  );
  expect(publish.conflict).toBe(true);
  expect(publish.error).toContain('Reload the preview');
  expect(publish.error).not.toContain('private applicant message');
  expect(notify.retryAfterSeconds).toBe(15);
  expect(notify.error).toContain('Try again in 15 seconds.');
  expect(notify.error).not.toContain('private invite token');
  const [publication, notification] = warn.mock.calls.map(([line]) => JSON.parse(line));
  expect(publication).toMatchObject({
    cycle_id: cycleId,
    category: 'revision_conflict',
    retry: 'after_refresh',
  });
  expect(notification).toMatchObject({
    event_id: eventId,
    category: 'rate_limited',
    retry: 'after_delay',
    retry_after_seconds: 15,
  });
});
