import { PaymentComparisons, PaymentEvidence } from './PaymentComparisons';
import { Pills } from '../components/WorkspaceDirectory';
import { FinanceAccounts } from './FinanceAccounts';
import { FinancePlanRecord } from './FinancePlanRecord';
import { readPages } from '../api/read-pages';
import { Button, Tab, TabList } from '@fluentui/react-components';
import { ArrowClockwiseRegular } from '@fluentui/react-icons';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import {
  Empty,
  ErrorState,
  LoadingRows,
  Page,
  Panel,
  StatusBadge,
  money,
  when,
} from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { ActionDialog } from '../components/ActionDialog';

type Purchase = components['schemas']['OpsPurchase'];
/** One row of the purchase list; the full purchase loads in the detail panel. */
type PurchaseRow = components['schemas']['OpsPurchaseRow'];
type Review = components['schemas']['PaymentReview'];
type Refund = components['schemas']['RefundInitiation'];
type Renewal = components['schemas']['OpsAutoRenewal'];
type RenewalFilter = 'attention' | 'open' | 'all';

const financeViews: Record<string, string> = {
  payments: 'Payments',
  'provider-comparison': 'Reconciliation',
  reconciliation: 'Reconciliation',
  'card-renewals': 'Payments',
  'ride-credit': 'Ride credit',
  'failed-payments': 'Failed payments',
};

export function Payments() {
  const { session, account } = useAuth();
  const canManageFinance = account?.role === 'admin' && account.isSuperadmin === true;
  const [renewalFilter, setRenewalFilter] = useState<RenewalFilter>('attention');
  const [purchase, setPurchase] = useState<PurchaseRow | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const accountId = searchParams.get('account') ?? '';
  const view = searchParams.get('finance') ?? '';
  const context = Object.hasOwn(financeViews, view) ? financeViews[view] : 'Accounts';
  const tab =
    view === 'provider-comparison'
      ? 'comparisons'
      : view === 'reconciliation'
        ? 'reviews'
        : view === 'card-renewals'
          ? 'renewals'
          : 'purchases';
  const ledgerChoices = ['All', 'Settled', 'Pending', 'Refunded'] as const;
  const ledger =
    ledgerChoices.find((item) => item.toLowerCase() === searchParams.get('ledger')) ?? 'All';
  const endings = view === 'cancelled-plans';
  const reviewCursor = searchParams.get('afterReview') || undefined;
  const priorReviewPages = useRef(new Map<string, string>());
  const detailPurchaseId = searchParams.get('purchase');
  const planAccount = searchParams.get('plan') === 'record' && accountId ? accountId : null;
  const expectedRider = planAccount ?? searchParams.get('rider');
  const expectedPeriod = searchParams.get('period');
  const changeRecord = (changes: Record<string, string | null>) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      return next;
    });
  };
  const goToView = (choice: string, allAccounts = false) => {
    const viewKey = Object.keys(financeViews).find((key) => financeViews[key] === choice);
    priorReviewPages.current.clear();
    changeRecord({
      finance: viewKey ?? null,
      afterReview: null,
      comparison: null,
      kind: null,
      comparisonStatus: null,
      comparisonSort: null,
      afterComparison: null,
      ledger: null,
      plan: null,
      purchase: null,
      rider: null,
      period: null,
      ...(allAccounts ? { account: null } : {}),
    });
  };
  const reviewAttempt = useRef<{ signature: string; key: string } | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [decision, setDecision] = useState<'resolved' | 'waived'>('resolved');
  const purchasesQuery = useQuery<PurchaseRow[]>(
    async (signal) => {
      const items: PurchaseRow[] = [];
      for await (const page of readPages<PurchaseRow>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/purchases', {
          params: { header: opsHeaders, query: { limit: 200, cursor } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        items.push(...page);
      return items;
    },
    [session],
    tab === 'purchases' && !endings,
  );
  const reviewsQuery = useQuery(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/payments/reviews', {
        params: {
          query: { limit: 50, ...(reviewCursor ? { cursor: reviewCursor } : {}) },
          header: opsHeaders,
        },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return {
        rows: response.data.data,
        next: response.data.page?.nextCursor,
        cursor: reviewCursor,
      };
    },
    [session, reviewCursor],
    tab === 'reviews' && !endings,
  );
  const renewalsQuery = useQuery<Renewal[]>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/auto-renewals', {
        params: { query: { limit: 200, filter: renewalFilter }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session, renewalFilter],
    tab === 'renewals' && !endings,
  );
  const activeQuery =
    tab === 'purchases' ? purchasesQuery : tab === 'reviews' ? reviewsQuery : renewalsQuery;
  return (
    <>
      <FinanceAccounts
        id={accountId}
        select={(account, open) =>
          changeRecord({
            account,
            ...(!account
              ? { search: null, comparison: null, kind: null, afterComparison: null }
              : {}),
            plan: null,
            ...(open ? { finance: null, afterReview: null } : {}),
          })
        }
        openPlan={(account) => changeRecord({ account, plan: 'record' })}
        endings={endings}
        showEndings={(open) =>
          changeRecord({ finance: open ? 'cancelled-plans' : null, plan: null })
        }
        context={context}
        onContext={goToView}
      >
        <TabList
          selectedValue={tab}
          onTabSelect={(_, data) => {
            if (data.value === 'renewals') {
              changeRecord({ finance: 'card-renewals', afterReview: null });
            } else {
              if (data.value === 'reviews')
                changeRecord({
                  finance: 'reconciliation',
                  afterReview: null,
                  comparison: null,
                  kind: null,
                });
              else goToView(data.value === 'comparisons' ? 'Reconciliation' : 'Payments');
            }
          }}
          className="rk-queue-tabs"
        >
          <Tab value="purchases">Purchases</Tab>
          <Tab value="comparisons">Provider comparison</Tab>
          <Tab value="reviews">Manual reviews</Tab>
          <Tab value="renewals">Card renewals</Tab>
        </TabList>
        {!canManageFinance && tab !== 'renewals' && (
          <p className="muted">
            Only superadmins can request refunds, resolve reviews or record provider comparisons.
          </p>
        )}
        {tab === 'comparisons' ? (
          <PaymentComparisons
            canDecide={canManageFinance}
            account={accountId}
            change={changeRecord}
            fullRecord={(row) =>
              changeRecord({
                purchase: row.purchaseId,
                rider: row.riderId,
                period: null,
                comparison: row.id,
                kind: row.kind,
              })
            }
          />
        ) : activeQuery.error ? (
          <>
            <ErrorState message={activeQuery.error} retry={activeQuery.retry} />
            {tab === 'reviews' && reviewCursor && (
              <Button onClick={() => changeRecord({ afterReview: null })}>First reviews</Button>
            )}
          </>
        ) : (
          <Panel
            title={
              tab === 'purchases'
                ? 'Purchase ledger'
                : tab === 'reviews'
                  ? 'Review queue'
                  : 'Automatic card renewals'
            }
            action={
              tab === 'renewals' ? (
                <label className="filter-bar">
                  Show
                  <select
                    value={renewalFilter}
                    onChange={(event) => setRenewalFilter(event.target.value as RenewalFilter)}
                  >
                    <option value="attention">Needs attention</option>
                    <option value="open">Open</option>
                    <option value="all">All</option>
                  </select>
                </label>
              ) : undefined
            }
          >
            {activeQuery.loading ||
            (tab === 'reviews' && reviewsQuery.data?.cursor !== reviewCursor) ? (
              <LoadingRows />
            ) : tab === 'renewals' ? (
              <RenewalRows rows={renewalsQuery.data ?? []} filter={renewalFilter} />
            ) : tab === 'purchases' ? (
              <>
                {context === 'Payments' && (
                  <Pills
                    label="Ledger status"
                    items={ledgerChoices}
                    selected={ledger}
                    onSelect={(value) => changeRecord({ ledger: value.toLowerCase() })}
                  />
                )}
                <PurchaseRows
                  canRefund={canManageFinance}
                  rows={(purchasesQuery.data ?? []).filter(
                    (row) =>
                      (!accountId || row.riderId === accountId) &&
                      (context !== 'Payments' ||
                        ledger === 'All' ||
                        row.ledgerStatus === ledger.toLowerCase()) &&
                      (context !== 'Failed payments' ||
                        row.state === 'failed' ||
                        row.collectionState === 'failed'),
                  )}
                  onDetail={(row) =>
                    changeRecord({ purchase: row.id, rider: row.riderId, period: null })
                  }
                  onRefund={(row) => {
                    setPurchase(row);
                    setAmount(String(row.cashDue.amountMinor / 100));
                  }}
                />
              </>
            ) : (
              <>
                <ReviewRows
                  canResolve={canManageFinance}
                  rows={reviewsQuery.data?.rows ?? []}
                  laterPage={Boolean(reviewCursor)}
                  onPayment={(id) =>
                    changeRecord({ purchase: id, rider: null, period: null, plan: null })
                  }
                  onResolve={(row) => {
                    reviewAttempt.current = null;
                    setDecision('resolved');
                    setReason('');
                    setReview(row);
                  }}
                />
                {(reviewCursor || reviewsQuery.data?.next) && (
                  <nav aria-label="Review pages" className="rk-actions">
                    {reviewCursor && (
                      <Button
                        onClick={() => {
                          const previous = priorReviewPages.current.get(reviewCursor);
                          changeRecord({ afterReview: previous || null });
                        }}
                      >
                        {priorReviewPages.current.has(reviewCursor)
                          ? 'Previous reviews'
                          : 'First reviews'}
                      </Button>
                    )}
                    {reviewsQuery.data?.next && (
                      <Button
                        onClick={() => {
                          const next = reviewsQuery.data?.next;
                          if (!next) return;
                          priorReviewPages.current.set(next, reviewCursor ?? '');
                          changeRecord({ afterReview: next });
                        }}
                      >
                        Next reviews
                      </Button>
                    )}
                  </nav>
                )}
              </>
            )}
          </Panel>
        )}
      </FinanceAccounts>
      {accountId && searchParams.get('plan') === 'record' && !detailPurchaseId && (
        <FinancePlanRecord
          key={accountId}
          accountId={accountId}
          returnLabel={endings ? 'Done' : 'Back to accounts'}
          close={() => changeRecord({ plan: null })}
          openPayment={(purchase, period) => changeRecord({ purchase, period, rider: accountId })}
        />
      )}
      {detailPurchaseId && (
        <PurchaseDetail
          key={JSON.stringify([detailPurchaseId, expectedRider, expectedPeriod, planAccount])}
          purchaseId={detailPurchaseId}
          comparisonId={view === 'provider-comparison' ? searchParams.get('comparison') : null}
          comparisonKind={searchParams.get('kind') === 'refund' ? 'refund' : 'charge'}
          expectedRider={expectedRider}
          expectedPeriod={expectedPeriod}
          planAccount={planAccount}
          onClose={() => changeRecord({ purchase: null, rider: null, period: null })}
        />
      )}
      <ActionDialog
        open={canManageFinance && Boolean(purchase)}
        title="Initiate refund"
        description="This sends a request to Paystack in the configured environment and records the administrator reason."
        confirmLabel="Initiate refund"
        danger
        onClose={() => {
          setPurchase(null);
          setReason('');
        }}
        onConfirm={async () => {
          if (!purchase) return;
          const response = await session.client.POST('/v1/ops/purchases/{id}/refunds', {
            params: {
              path: { id: purchase.id },
              header: { ...opsHeaders, 'Idempotency-Key': crypto.randomUUID() },
            },
            body: {
              amount: { amountMinor: Math.round(Number(amount) * 100), currency: 'GHS' },
              reason,
            },
          });
          if (response.error) throw new Error(response.error.error.message);
          purchasesQuery.retry();
        }}
      >
        <label>
          Amount (GHS)
          <input
            type="number"
            required
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label>
          Reason
          <textarea
            rows={4}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </ActionDialog>
      <ActionDialog
        open={canManageFinance && Boolean(review)}
        title="Resolve payment review"
        description={
          review
            ? `Review ${review.id} · ${money(review.amount)} · ${review.reason?.replaceAll('_', ' ') ?? 'Reason unavailable'}`
            : undefined
        }
        confirmLabel="Record decision"
        onClose={() => {
          setReview(null);
          setReason('');
        }}
        onConfirm={async () => {
          if (!review) return;
          const signature = JSON.stringify([review.id, review.editToken, decision, reason]);
          if (reviewAttempt.current?.signature !== signature)
            reviewAttempt.current = { signature, key: crypto.randomUUID() };
          const response = await session.client.POST('/v1/ops/payments/reviews/{id}/decisions', {
            params: {
              path: { id: review.id },
              header: {
                ...opsHeaders,
                'Idempotency-Key': reviewAttempt.current.key,
                'If-Match': review.editToken,
              },
            },
            body: { decision, reason },
          });
          if (response.error) throw new Error(response.error.error.message);
          reviewsQuery.retry();
        }}
      >
        <label>
          Decision
          <select
            value={decision}
            onChange={(event) => setDecision(event.target.value as typeof decision)}
          >
            <option value="resolved">Resolved</option>
            <option value="waived">Waived</option>
          </select>
        </label>
        <label>
          Reason
          <textarea
            rows={4}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </ActionDialog>
    </>
  );
}
// What stopped a renewal, in the words an operator acts on.
const renewalReason: Record<string, string> = {
  card_declined: 'Card declined. Retrying daily.',
  charge_unconfirmed: 'Charge not confirmed by Paystack.',
  fare_changed: 'Fare changed. Send a new offer.',
  service_changed: 'Service changed. Send a new offer.',
  renewal_blocked: 'Account needs attention before it can renew.',
  no_card: 'No saved card.',
  coverage_conflict: 'Rider already renewed another way.',
};

function RenewalRows({ rows, filter }: { rows: Renewal[]; filter: RenewalFilter }) {
  if (!rows.length)
    return (
      <Empty>
        {filter === 'attention'
          ? 'No card renewals need attention.'
          : 'No card renewals match this view.'}
      </Empty>
    );
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data-table">
        <thead>
          <tr>
            <th>Rider</th>
            <th>Coverage ends</th>
            <th>Status</th>
            <th>What happened</th>
            <th>Card</th>
            <th>Price</th>
            <th>Next try</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.riderName ?? 'Erased rider'}</td>
              <td>{when(row.periodEndsAt)}</td>
              <td>
                <StatusBadge value={row.state} />
              </td>
              <td>
                {row.failureCode ? (renewalReason[row.failureCode] ?? row.failureCode) : '—'}
                {row.state === 'needs_offer' && (
                  <>
                    {' '}
                    <Link to="/standby">Waitlist &amp; offers</Link>
                  </>
                )}
              </td>
              <td>{row.card ? `${row.card.brand} •••• ${row.card.last4}` : 'None'}</td>
              <td>{money(row.price)}</td>
              <td>{row.nextAttemptAt ? when(row.nextAttemptAt) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PurchaseRows({
  rows,
  onDetail,
  canRefund,
  onRefund,
}: {
  rows: PurchaseRow[];
  onDetail: (row: PurchaseRow) => void;
  canRefund: boolean;
  onRefund: (row: PurchaseRow) => void;
}) {
  if (!rows.length) return <Empty>No purchases match this view.</Empty>;
  return (
    <div className="rk-finance-record-table">
      <table className="data-table">
        <thead>
          <tr>
            <th>Created</th>
            <th>Rider</th>
            <th>Plan</th>
            <th>Cash due</th>
            <th>Collection</th>
            <th>State</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td data-label="Created">{when(row.createdAt)}</td>
              <td data-label="Rider">{row.riderName ?? 'Erased rider'}</td>
              <td data-label="Plan">{row.plan}</td>
              <td data-label="Cash due">{money(row.cashDue)}</td>
              <td data-label="Collection">
                <StatusBadge value={row.collectionState} />
              </td>
              <td data-label="State">
                <StatusBadge value={row.state} />
              </td>
              <td className="rk-finance-row-actions">
                <Button appearance="subtle" onClick={() => onDetail(row)}>
                  Details
                </Button>
                <Button
                  appearance="subtle"
                  disabled={!canRefund || row.collectionState !== 'successful'}
                  onClick={() => onRefund(row)}
                >
                  Refund
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PurchaseDetail({
  purchaseId,
  comparisonId,
  comparisonKind,
  expectedRider,
  expectedPeriod,
  planAccount,
  onClose,
}: {
  purchaseId: string;
  comparisonId: string | null;
  comparisonKind: 'charge' | 'refund';
  expectedRider: string | null;
  expectedPeriod: string | null;
  planAccount: string | null;
  onClose: () => void;
}) {
  const { session } = useAuth();
  const query = useQuery<{
    purchase: Purchase;
    refunds: Refund[];
    comparison: components['schemas']['PaymentComparison'] | null;
  }>(
    async (signal) => {
      const [detail, refunds, account, comparison] = await Promise.all([
        session.client.GET('/v1/ops/purchases/{id}', {
          params: { path: { id: purchaseId }, header: opsHeaders },
          signal,
        }),
        session.client.GET('/v1/ops/purchases/{id}/refunds', {
          params: { path: { id: purchaseId }, header: opsHeaders },
          signal,
        }),
        planAccount
          ? session.client.GET('/v1/ops/riders/{id}', {
              params: { path: { id: planAccount }, header: opsHeaders },
              signal,
            })
          : null,
        comparisonId
          ? session.client.GET('/v1/ops/payments/comparisons/{id}', {
              params: {
                path: { id: comparisonId },
                query: { kind: comparisonKind },
                header: opsHeaders,
              },
              signal,
            })
          : null,
      ]);
      if (detail.error) throw new Error(detail.error.error.message);
      if (account?.error) throw new Error(account.error.error.message);
      if (account) {
        const { rider, membership } = account.data.data;
        if (
          rider.id !== planAccount ||
          !['active', 'paused'].includes(rider.status) ||
          membership?.lifecycle !== 'open' ||
          !expectedPeriod ||
          membership.periodId !== expectedPeriod ||
          membership.periodPurchaseId !== purchaseId
        )
          throw new Error('The selected plan has no verified link to this payment.');
      }
      const record = detail.data.data;
      if (
        record.id !== purchaseId ||
        (expectedRider !== null && record.riderId !== expectedRider) ||
        (expectedPeriod !== null && record.billingPeriodId !== expectedPeriod)
      ) {
        throw new Error('This payment does not match the selected record.');
      }
      if (refunds.error) throw new Error(refunds.error.error.message);
      if (comparison?.error) throw Error(comparison.error.error.message);
      const evidence = comparison?.data?.data ?? null;
      if (
        comparisonId &&
        (!evidence ||
          evidence.id !== comparisonId ||
          evidence.kind !== comparisonKind ||
          evidence.purchaseId !== record.id ||
          evidence.riderId !== record.riderId)
      )
        throw Error('This payment does not belong to the selected comparison.');
      return { purchase: record, refunds: refunds.data.data.items, comparison: evidence };
    },
    [session, purchaseId, expectedRider, expectedPeriod, planAccount, comparisonId, comparisonKind],
  );
  const detail = query.data?.purchase;
  return (
    <aside className="detail-drawer">
      <div className="detail-drawer-heading">
        <div>
          <div className="eyebrow">Purchase</div>
          <h2 className="mono">{purchaseId.slice(0, 12)}</h2>
        </div>
        <Button appearance="subtle" onClick={onClose}>
          Close
        </Button>
      </div>
      {query.error ? (
        <ErrorState message={query.error} retry={query.retry} />
      ) : query.loading ? (
        <LoadingRows rows={5} />
      ) : (
        detail && (
          <>
            {query.data?.comparison && (
              <section aria-label="Provider evidence">
                <h3>
                  {query.data.comparison.kind === 'refund'
                    ? 'Refund comparison'
                    : 'Charge comparison'}
                </h3>
                <PaymentEvidence row={query.data.comparison} />
              </section>
            )}
            <dl className="detail-grid">
              <div>
                <dt>Rider</dt>
                <dd className="mono">{detail.riderId.slice(0, 12)}</dd>
              </div>
              <div>
                <dt>State</dt>
                <dd>
                  <StatusBadge value={detail.state} />
                </dd>
              </div>
              <div>
                <dt>Price</dt>
                <dd>{money(detail.price)}</dd>
              </div>
              <div>
                <dt>Credit applied</dt>
                <dd>{money(detail.appliedCredit)}</dd>
              </div>
              <div>
                <dt>Cash due</dt>
                <dd>{money(detail.cashDue)}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{when(detail.createdAt)}</dd>
              </div>
            </dl>
            <h3>Provider attempts</h3>
            <div className="stack-list">
              {detail.attempts.length ? (
                detail.attempts.map((row) => (
                  <div className="stack-row" key={row.id}>
                    <span>
                      <strong>{row.providerReference}</strong>
                      <small>{row.environment} environment</small>
                    </span>
                    <StatusBadge value={row.status} />
                  </div>
                ))
              ) : (
                <p className="muted">No provider attempt recorded.</p>
              )}
            </div>
            <h3>Refund requests</h3>
            <div className="stack-list">
              {query.data?.refunds.length ? (
                query.data.refunds.map((row) => (
                  <div className="stack-row" key={row.id}>
                    <span>
                      <strong>{money(row.amount)}</strong>
                      <small>{row.reason}</small>
                    </span>
                    <StatusBadge value={row.state} />
                  </div>
                ))
              ) : (
                <p className="muted">No refund request recorded.</p>
              )}
            </div>
          </>
        )
      )}
    </aside>
  );
}
function ReviewRows({
  rows,
  laterPage,
  onPayment,
  canResolve,
  onResolve,
}: {
  rows: Review[];
  laterPage: boolean;
  onPayment: (id: string) => void;
  canResolve: boolean;
  onResolve: (row: Review) => void;
}) {
  if (!rows.length)
    return (
      <Empty>
        {laterPage ? 'No open reviews remain on this page.' : 'No payment reviews need a decision.'}
      </Empty>
    );
  return (
    <div className="rk-finance-record-table">
      <table className="data-table">
        <thead>
          <tr>
            <th>Updated</th>
            <th>Kind</th>
            <th>Purchase</th>
            <th>Amount</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-review-id={row.id}>
              <td data-label="Updated">{when(row.updatedAt)}</td>
              <td data-label="Kind">{row.kind.replaceAll('_', ' ')}</td>
              <td data-label="Purchase">
                <Button
                  appearance="subtle"
                  onClick={() => onPayment(row.purchaseId)}
                  aria-label={`View payment ${row.purchaseId}`}
                >
                  {row.purchaseId.slice(0, 8)}
                </Button>
              </td>
              <td data-label="Amount">{money(row.amount)}</td>
              <td data-label="Status">
                <StatusBadge value={row.status} />
              </td>
              <td className="rk-finance-row-actions">
                <Button
                  appearance="subtle"
                  disabled={!canResolve || row.status !== 'open'}
                  onClick={() => onResolve(row)}
                >
                  Resolve
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
