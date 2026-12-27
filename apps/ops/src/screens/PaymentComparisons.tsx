import { Button } from '@fluentui/react-components';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { Empty, ErrorState, LoadingRows, money } from '../components/Page';
import { ReviewDialog } from '../components/ReviewDialog';
import { Facts, Pills } from '../components/WorkspaceDirectory';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
import './payment-comparison.css';

type Row = components['schemas']['PaymentComparison'];
type Decision = components['schemas']['ComparisonDecision'];
const filters = { Open: 'open', Matched: 'matched', Flagged: 'flagged' } as const;
const term = (value: string) => value.replaceAll('_', ' ');
const asAmount = (amount: Row['providerAmount']) =>
  amount === null ? 'Unavailable' : money(amount);
const asDifference = (row: Row) =>
  row.differenceMinor === null
    ? 'Unavailable'
    : money({ currency: 'GHS', amountMinor: row.differenceMinor });
const evidenceLabel = (row: Row) =>
  row.differenceMinor === null
    ? 'Incomplete evidence'
    : row.differenceMinor === 0
      ? 'Exact match'
      : 'Amounts differ';
type Update = (changes: Record<string, string | null>) => void;

export function PaymentEvidence({ row }: { row: Row }) {
  return (
    <Facts
      rows={[
        ['Recorded in app', asAmount(row.recordedAmount)],
        ['Provider amount', asAmount(row.providerAmount)],
        ['Difference', asDifference(row)],
        ['Payment reference', row.paymentReference],
        ['Provider reference', row.providerReference ?? 'Unavailable'],
        ['Payment status', term(row.paymentStatus)],
        ...(row.reason ? [['Decision reason', row.reason] as const] : []),
      ]}
    />
  );
}

export function PaymentComparisons({
  canDecide,
  account,
  change,
  fullRecord,
}: {
  canDecide: boolean;
  account: string;
  change: Update;
  fullRecord: (row: Row) => void;
}) {
  const { session } = useAuth();
  const [params] = useSearchParams();
  const selectedFilter =
    (Object.keys(filters) as Array<keyof typeof filters>).find(
      (key) => filters[key] === params.get('comparisonStatus'),
    ) ?? 'Open';
  const sort = params.get('comparisonSort') === 'oldest' ? 'oldest' : 'newest';
  const cursor = params.get('afterComparison') || undefined,
    selectedId = params.get('comparison');
  const kind = params.get('kind') === 'refund' ? 'refund' : 'charge';
  const [edit, setEdit] = useState<Row | null>(null),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [working, setWorking] = useState(false);
  const [receipt, setReceipt] = useState('');
  const inflight = useRef(false),
    intent = useRef<{ signature: string; key: string } | null>(null);
  const status = filters[selectedFilter];
  const key = JSON.stringify([account, status, sort, cursor]);
  const list = useQuery(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/payments/comparisons', {
        params: {
          header: opsHeaders,
          query: { status, sort, limit: 50, cursor, riderId: account || undefined },
        },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      return { rows: result.data.data, next: result.data.page?.nextCursor, key };
    },
    [session, key],
  );
  const detail = useQuery(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/payments/comparisons/{id}', {
        params: { header: opsHeaders, path: { id: selectedId! }, query: { kind } },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      const row = result.data.data;
      if (row.id !== selectedId || row.kind !== kind || (account && row.riderId !== account))
        throw Error('This record does not belong to the selected account.');
      return row;
    },
    [session, selectedId, kind, account],
    Boolean(selectedId),
  );
  const rows = list.data?.key === key ? list.data.rows : [];
  const row = selectedId
    ? detail.data?.id === selectedId && detail.data.kind === kind
      ? detail.data
      : null
    : rows[0];
  const choose = (changes: Record<string, string | null>) => {
    setReceipt('');
    change({ afterComparison: null, comparison: null, kind: null, ...changes });
  };
  const decide = async () => {
    if (!edit || !reason.trim() || inflight.current) return;
    const decision: Decision['decision'] = edit.differenceMinor === 0 ? 'matched' : 'flagged';
    const signature = JSON.stringify([edit.id, edit.kind, edit.editToken, decision, reason.trim()]);
    if (intent.current?.signature !== signature)
      intent.current = { signature, key: crypto.randomUUID() };
    inflight.current = true;
    setWorking(true);
    setError('');
    try {
      const r = await session.client.POST('/v1/ops/payments/comparisons/{id}/decisions', {
        params: {
          path: { id: edit.id },
          header: {
            ...opsHeaders,
            'If-Match': edit.editToken,
            'Idempotency-Key': intent.current.key,
          },
        },
        body: { kind: edit.kind, reason: reason.trim(), decision },
      });
      if (r.error) throw Error(r.error.error.message);
      setEdit(null);
      setReceipt(decision === 'matched' ? 'Match confirmed.' : 'Discrepancy flagged.');
      change({
        comparisonStatus: decision,
        comparison: edit.id,
        kind: edit.kind,
        afterComparison: null,
      });
      detail.retry();
      list.retry();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to record this decision.');
    } finally {
      inflight.current = false;
      setWorking(false);
    }
  };
  return (
    <section className="rk-comparisons" aria-label="Provider comparison">
      <div className="rk-comparison-filters">
        <Pills
          label="Reconciliation status"
          items={['Open', 'Matched', 'Flagged'] as const}
          selected={selectedFilter}
          onSelect={(v) => choose({ comparisonStatus: filters[v] })}
        />
        <select
          aria-label="Comparison order"
          value={sort}
          onChange={(e) => choose({ comparisonSort: e.target.value })}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </div>
      {receipt && <p role="status">{receipt}</p>}
      {list.error ? (
        <ErrorState message={list.error} retry={list.retry} />
      ) : list.loading || list.data?.key !== key ? (
        <LoadingRows />
      ) : (
        <div className="rk-comparison-columns">
          {rows.length > 0 && (
            <small className="rk-comparison-count">
              {rows.length} {rows.length === 1 ? 'record' : 'records'}
              {cursor || list.data?.next ? ' on this page' : ''}
            </small>
          )}
          <div>
            {rows.length ? (
              <div className="rk-directory-list" aria-label="Comparison records">
                {rows.map((item) => (
                  <button
                    key={item.kind + item.id}
                    type="button"
                    aria-pressed={row?.id === item.id && row.kind === item.kind}
                    className="rk-comparison-row"
                    onClick={() => {
                      setReceipt('');
                      change({ comparison: item.id, kind: item.kind });
                    }}
                  >
                    <strong>{item.riderName ?? 'Account name unavailable'}</strong>
                    <span>
                      {item.kind === 'charge' ? 'Charge' : 'Refund'} · {evidenceLabel(item)}
                    </span>
                    <small>{item.paymentReference}</small>
                  </button>
                ))}
              </div>
            ) : (
              <Empty>
                {cursor
                  ? 'No further comparisons on this page.'
                  : `No ${status} comparisons${account ? ' for this account' : ''}.`}
              </Empty>
            )}
            {(cursor || list.data?.next) && (
              <nav aria-label="Comparison pages" className="rk-actions">
                {cursor && (
                  <Button onClick={() => choose({ afterComparison: null })}>
                    First comparisons
                  </Button>
                )}
                {list.data?.next && (
                  <Button onClick={() => choose({ afterComparison: list.data!.next! })}>
                    Next comparisons
                  </Button>
                )}
              </nav>
            )}
          </div>
          <div className="rk-comparison-detail" aria-label="Selected comparison">
            {selectedId && detail.error ? (
              <ErrorState message={detail.error} retry={detail.retry} />
            ) : selectedId && detail.loading ? (
              <LoadingRows />
            ) : row ? (
              <>
                <h3>{row.riderName ?? 'Account name unavailable'}</h3>
                <p>
                  {row.kind === 'charge' ? 'Charge' : 'Refund'} · {evidenceLabel(row)}
                </p>
                <PaymentEvidence row={row} />
                <div className="rk-actions">
                  <Button onClick={() => fullRecord(row)}>View full record</Button>
                  {row.status === 'open' && (
                    <Button
                      className="rk-comparison-primary"
                      disabled={!canDecide}
                      appearance="primary"
                      onClick={() => {
                        intent.current = null;
                        setError('');
                        setReason('');
                        setEdit(row);
                      }}
                    >
                      {row.differenceMinor === 0 ? 'Confirm match' : 'Review difference'}
                    </Button>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
      {canDecide && edit && (
        <ReviewDialog
          title={edit.differenceMinor === 0 ? 'Confirm this match?' : 'Flag this discrepancy?'}
          subtitle={edit.paymentReference}
          busy={working}
          close={() => {
            if (!inflight.current) setEdit(null);
          }}
          footer={
            <>
              <Button disabled={working} onClick={() => setEdit(null)}>
                Back
              </Button>
              <Button appearance="primary" disabled={working || !reason.trim()} onClick={decide}>
                {edit.differenceMinor === 0 ? 'Confirm match' : 'Flag discrepancy'}
              </Button>
            </>
          }
        >
          <Facts
            rows={[
              ['Recorded in app', asAmount(edit.recordedAmount)],
              ['Provider amount', asAmount(edit.providerAmount)],
              ['Difference', asDifference(edit)],
            ]}
          />
          <label className="rk-comparison-reason">
            Decision reason
            <textarea
              maxLength={500}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
        </ReviewDialog>
      )}
    </section>
  );
}
