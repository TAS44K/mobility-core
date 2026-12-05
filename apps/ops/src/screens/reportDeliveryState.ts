import type { components } from '../generated/api';
import { runLabels } from './ReportRunFile';

type Run = components['schemas']['OpsReportHistoryRun'];
export const handoffFilters = {
  failedCount: 'Rejected by provider',
  acceptedCount: 'Accepted by provider',
  retryingCount: 'Retry pending',
  queuedCount: 'Awaiting handoff',
  cancelledCount: 'Cancelled handoff',
  unknownCount: 'Outcome unknown',
  unavailableRecipientCount: 'Missing handoff evidence',
} as const;

export function isIssue(run: Run) {
  return (
    run.status === 'owner_ineligible' ||
    run.status === 'no_eligible_recipients' ||
    (run.deliverySummary?.failedCount ?? 0) > 0 ||
    (run.deliverySummary?.cancelledCount ?? 0) > 0
  );
}
export function mayHaveUnreportedIssue(run: Run) {
  return !isIssue(run) && run.status === 'queued' && run.deliveredCount === null;
}
export function matchesStatus(run: Run, filter: string) {
  if (!filter) return true;
  if (filter === 'issues') return isIssue(run);
  if (filter === 'mailServerReceipts') return (run.mailServerConfirmedCount ?? 0) > 0;
  if (Object.hasOwn(handoffFilters, filter)) {
    const key = filter as keyof typeof handoffFilters;
    return (run.deliverySummary?.[key] ?? 0) > 0;
  }
  return run.status === filter;
}
export function allMailServersConfirmed(
  run: Pick<Run, 'recipientCount' | 'mailServerConfirmedCount' | 'deliveredCount'>,
) {
  return (
    run.recipientCount > 0 &&
    run.mailServerConfirmedCount === run.recipientCount &&
    run.deliveredCount === run.recipientCount
  );
}
export function runResult(run: Run) {
  if (allMailServersConfirmed(run)) return 'Mail servers confirmed';
  const result = run.deliverySummary;
  if (!result || run.status !== 'queued') return runLabels[run.status];
  if (result.failedCount) return result.acceptedCount ? 'Partially rejected' : 'Provider rejection';
  if (result.retryingCount) return 'Retry pending';
  if (result.cancelledCount) return 'Cancelled handoff';
  if (result.unknownCount) return 'Outcome unknown';
  if (result.acceptedCount)
    return result.acceptedCount === run.recipientCount
      ? 'Accepted by provider'
      : 'Partially accepted';
  return runLabels[run.status];
}
