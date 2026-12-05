import { Button } from '@fluentui/react-components';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { ErrorState, LoadingRows, when } from '../components/Page';
import { ReviewDialog } from '../components/ReviewDialog';
import { Facts } from '../components/WorkspaceDirectory';
import { useQuery } from '../hooks/useQuery';

export function FinancePlanRecord({
  accountId,
  close,
  openPayment,
  returnLabel,
}: {
  accountId: string;
  close: () => void;
  openPayment: (purchaseId: string, periodId: string) => void;
  returnLabel: string;
}) {
  const { session } = useAuth();
  const query = useQuery(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/riders/{id}', {
        params: { path: { id: accountId }, header: opsHeaders },
        signal,
      });
      if (result.error) throw new Error(result.error.error.message);
      if (result.data.data.rider.id !== accountId)
        throw new Error('This plan record does not match the selected account.');
      return result.data.data;
    },
    [session, accountId],
  );
  const record = query.data;
  const membership = record?.membership;
  const ended = membership?.lifecycle === 'ended';
  const hasCurrentCoverage = record?.rider.status === 'active' || record?.rider.status === 'paused';
  const period = !ended && hasCurrentCoverage ? membership?.periodId : null;
  const purchase = period ? membership?.periodPurchaseId : null;
  return (
    <ReviewDialog
      title="Full plan record"
      subtitle={record?.rider.displayName ?? 'Financial account'}
      close={close}
      footer={<Button onClick={close}>{returnLabel}</Button>}
    >
      {query.error ? (
        <ErrorState message={query.error} retry={query.retry} />
      ) : query.loading ? (
        <LoadingRows rows={4} />
      ) : membership && record ? (
        <>
          <Facts
            rows={[
              ['Account', record.rider.displayName],
              ['Membership ID', membership.id],
              ['Status', ended ? 'Ended' : record.rider.status],
              ...(ended
                ? ([
                    [
                      'Effective end',
                      membership.endedAt ? when(membership.endedAt) : 'Unavailable',
                    ],
                    ['Reason for ending', 'Unavailable'],
                  ] as const)
                : ([
                    ['Plan', record.rider.plan],
                    [
                      'Coverage starts',
                      period && membership.startsAt ? when(membership.startsAt) : null,
                    ],
                    ['Coverage ends', period && membership.endsAt ? when(membership.endsAt) : null],
                  ] as const)),
            ]}
          />
          {purchase && period ? (
            <Button onClick={() => openPayment(purchase, period)}>View linked payment</Button>
          ) : (
            <p>
              {ended
                ? 'Payment link unavailable for this ending.'
                : 'No verified payment link for this plan.'}
            </p>
          )}
        </>
      ) : (
        <p>No membership recorded for this account.</p>
      )}
    </ReviewDialog>
  );
}
