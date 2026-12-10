import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { components } from '../generated/api';
import { ReportDeliveryRetry } from './ReportDeliveryRetry';
import { isIssue, matchesStatus, runResult } from './reportDeliveryState';

const { session } = vi.hoisted(() => ({ session: { client: { POST: vi.fn() } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
type Run = components['schemas']['OpsReportRunDetail'];
type Person = Run['recipients'][number];
const stamp = '2026-12-04T06:00:00Z';
const rejected: Person = {
  id: '00000000-0000-4000-9000-000000000001',
  name: 'Review rejected',
  currentEligibility: 'eligible',
  deliveryStatus: 'failed',
  retryAvailable: true,
  attempts: [
    {
      id: '00000000-0000-4000-9001-000000000001',
      status: 'failed',
      queuedAt: stamp,
      firstAttemptAt: stamp,
      transportAttempts: 1,
      reason: 'provider_rejected',
      providerAcceptanceId: null,
    },
  ],
};
const accepted: Person = {
  ...rejected,
  id: '00000000-0000-4000-9000-000000000002',
  name: 'Review accepted',
  deliveryStatus: 'accepted',
  retryAvailable: false,
  attempts: [
    {
      ...rejected.attempts[0],
      id: '00000000-0000-4000-9001-000000000002',
      status: 'accepted',
      providerAcceptanceId: 'captured-confirmation',
    },
  ],
};
const run: Run = {
  id: '00000000-0000-4000-8000-000000000001',
  scheduleId: '00000000-0000-4000-8000-000000000002',
  scheduleName: 'Weekly review',
  status: 'queued',
  recipientCount: 2,
  deliveredCount: null,
  dueAt: stamp,
  generatedAt: stamp,
  fileAvailable: true,
  filePeriod: { fromDate: '2026-11-04', toDate: '2026-12-03' },
  deliverySummary: {
    recordedRecipientCount: 2,
    unavailableRecipientCount: 0,
    queuedCount: 0,
    retryingCount: 0,
    acceptedCount: 1,
    failedCount: 1,
    cancelledCount: 0,
    unknownCount: 0,
  },
  recipients: [rejected, accepted],
};
const after: Run = {
  ...run,
  deliverySummary: { ...run.deliverySummary, failedCount: 0, queuedCount: 1 },
  recipients: [
    {
      ...rejected,
      deliveryStatus: 'queued',
      retryAvailable: false,
      attempts: [
        {
          ...rejected.attempts[0],
          id: '00000000-0000-4000-9001-000000000003',
          status: 'queued',
          firstAttemptAt: null,
          transportAttempts: 0,
          reason: null,
        },
        ...rejected.attempts,
      ],
    },
    accepted,
  ],
};
const confirmed = { data: { data: after }, response: { status: 200 } };
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

it('freezes rejected identities, can cancel, and retries a lost receipt with the same key while preserving accepted recipients', async () => {
  const received = vi.fn(),
    refresh = vi.fn();
  const view = render(<ReportDeliveryRetry run={run} received={received} refresh={refresh} />);
  click('Retry failed deliveries');
  const modal = within(screen.getByRole('dialog', { name: 'Retry unsuccessful deliveries?' }));
  expect(modal.getByText('Review rejected')).toBeVisible();
  expect(modal.queryByText('Review accepted')).toBeNull();
  click('Cancel');
  expect(session.client.POST).not.toHaveBeenCalled();
  session.client.POST.mockRejectedValueOnce(Error('Unconfirmed')).mockResolvedValueOnce(confirmed);
  click('Retry failed deliveries');
  click('Retry deliveries');
  expect(
    await screen.findByRole('heading', { name: 'Retry confirmation unavailable' }),
  ).toBeVisible();
  click('Check retry request');
  expect(await screen.findByRole('heading', { name: 'Retry request recorded' })).toBeVisible();
  expect(received).toHaveBeenCalledWith(after);
  const [first, second] = session.client.POST.mock.calls;
  expect(first[0]).toBe('/v1/ops/reports/runs/{id}/retry-deliveries');
  expect(first[1].params.path.id).toBe(run.id);
  expect(first[1].params.header['Idempotency-Key']).toBeTruthy();
  expect(second[1].params).toEqual(first[1].params);
  expect(first[1].body).toEqual({
    recipients: [{ recipientId: rejected.id, previousAttemptId: rejected.attempts[0].id }],
  });
  expect(second[1].body).toEqual(first[1].body);
  view.rerender(<ReportDeliveryRetry run={after} received={received} refresh={refresh} />);
  click('Close');
  expect(screen.getByRole('button', { name: 'Retry failed deliveries' })).toBeDisabled();
});

it('prevents concurrent submission, refreshes a changed rejected set and makes another review necessary', async () => {
  const refresh = vi.fn(),
    received = vi.fn();
  let done!: (value: unknown) => void;
  session.client.POST.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        done = resolve;
      }),
  );
  render(<ReportDeliveryRetry run={run} received={received} refresh={refresh} />);
  click('Retry failed deliveries');
  click('Retry deliveries');
  expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
  expect(session.client.POST).toHaveBeenCalledTimes(1);
  await act(async () =>
    done({
      response: { status: 409 },
      error: { error: { message: 'Reopen the run to review the changed selection.' } },
    }),
  );
  expect(await screen.findByRole('heading', { name: 'Review run again' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry deliveries' })).toBeNull();
  expect(refresh).toHaveBeenCalledOnce();
  expect(received).not.toHaveBeenCalled();
});

it('requires an eligible rejected attempt even if another click was mistakenly enabled in old data', () => {
  const unsafe: Run = {
    ...run,
    recipients: [
      { ...rejected, currentEligibility: 'ineligible' },
      { ...accepted, retryAvailable: true },
      { ...rejected, attempts: [] },
      { ...rejected, deliveryStatus: 'unknown' },
    ],
  };
  render(<ReportDeliveryRetry run={unsafe} received={vi.fn()} refresh={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Retry failed deliveries' })).toBeDisabled();
});

it('classifies rows by recipient handoff evidence and never promotes acceptance to delivery', () => {
  expect(runResult(run)).toBe('Partially rejected');
  expect(isIssue(run)).toBe(true);
  expect(matchesStatus(run, 'failedCount')).toBe(true);
  expect(matchesStatus(run, 'acceptedCount')).toBe(true);
  expect(matchesStatus(run, 'issues')).toBe(true);
  expect(matchesStatus(after, 'failedCount')).toBe(false);
  expect(matchesStatus(after, 'queuedCount')).toBe(true);
  expect(runResult(after)).toBe('Partially accepted');
  expect(isIssue(after)).toBe(false);
  expect(after.deliveredCount).toBeNull();
});
