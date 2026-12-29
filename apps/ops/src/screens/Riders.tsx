import { collectPages } from '../api/read-pages';
import { Button, Input } from '@fluentui/react-components';
import { SearchRegular } from '@fluentui/react-icons';
import { useEffect, useState } from 'react';
import { RiderDirectory } from './RiderDirectory';
import { useDirectorySearch } from '../components/WorkspaceDirectory';
import { Link } from 'react-router-dom';
import { dispatchLink } from './dispatch-context';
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
import { accraLocalToIso } from '../api/accra-time';
import { ActionDialog } from '../components/ActionDialog';

type Rider = components['schemas']['OpsRider'];
type Summary = components['schemas']['OpsRiderSummary'];

function RiderIdentity({ rider, showId = true }: { rider: Rider; showId?: boolean }) {
  return (
    <div style={{ overflowWrap: 'anywhere' }}>
      <strong>{rider.displayName}</strong>
      {showId && (
        <div>
          Account ID <code>{rider.id}</code>
        </div>
      )}
    </div>
  );
}

export function Riders() {
  const { session } = useAuth();
  const [search, setSearch] = useDirectorySearch();
  const [order, setOrder] = useState<'oldest' | 'name' | 'route'>('oldest');
  const [status, setStatus] = useState<'All' | 'Active' | 'Paused'>('All');
  const [route, setRoute] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCursors((previous) => (previous.length ? [] : previous));
      setSearchFilter(search.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);
  const [selected, setSelected] = useState<Rider | null>(null);
  const [mode, setMode] = useState<'restrict' | 'role' | 'erase' | null>(null);
  const [reason, setReason] = useState('');
  const [confirmAccountId, setConfirmAccountId] = useState('');
  const [eraseKey, setEraseKey] = useState('');
  const [reviewAt, setReviewAt] = useState('');
  const [role, setRole] = useState<'commuter' | 'driver' | 'admin'>('commuter');
  function changeAction(next: typeof mode) {
    setReason('');
    setConfirmAccountId('');
    setMode(next);
  }

  const query = useQuery<components['schemas']['OpsRiderPage']>(
    async (signal) => {
      const riders = await session.client.GET('/v1/ops/riders', {
        params: {
          query: {
            limit: 200,
            order,
            ...(status !== 'All' && { status: status.toLowerCase() as 'active' | 'paused' }),
            ...(route && { routeId: route }),
            ...(searchFilter ? { q: searchFilter } : {}),
            ...(cursors.length ? { cursor: cursors[cursors.length - 1] } : {}),
          },
          header: opsHeaders,
        },
        signal,
      });
      if (riders.error) throw new Error(riders.error.error.message);
      return riders.data;
    },
    [session, searchFilter, cursors, order, status, route],
  );
  const routes = useQuery(
    async (signal) =>
      collectPages<components['schemas']['Route']>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/routes', {
          params: { header: opsHeaders, query: { limit: 200, cursor } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }),
    [session],
  );
  const summaryQuery = useQuery<Summary>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/riders/summary', {
        params: { header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session],
  );
  const summary = summaryQuery.data;
  return (
    <>
      <RiderDirectory
        query={query}
        order={order}
        setOrder={(v) => {
          setCursors([]);
          setOrder(v);
        }}
        filter={status}
        setFilter={(v) => {
          setCursors([]);
          setStatus(v);
        }}
        route={route}
        routes={routes.data ?? []}
        setRoute={(v) => {
          setCursors([]);
          setRoute(v);
        }}
        summary={summary}
        search={search}
        setSearch={setSearch}
        manage={setSelected}
        previous={() => setCursors(cursors.slice(0, -1))}
        next={() => {
          const c = query.data?.page?.nextCursor;
          if (c) setCursors([...cursors, c]);
        }}
        hasPrev={cursors.length > 0}
        hasNext={!!query.data?.page?.nextCursor}
      />
      {summaryQuery.error && !query.error && (
        <ErrorState message={summaryQuery.error} retry={summaryQuery.retry} />
      )}
      {selected && (
        <RiderDetail
          key={selected.id}
          rider={selected}
          onClose={() => setSelected(null)}
          onRestrict={() => {
            changeAction('restrict');
            setReviewAt(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16));
          }}
          onRole={() => {
            setRole(selected.role);
            changeAction('role');
          }}
          onErase={() => {
            setEraseKey(crypto.randomUUID());
            changeAction('erase');
          }}
          onChanged={() => {
            query.retry();
            summaryQuery.retry();
            setSelected(null);
          }}
        />
      )}
      <ActionDialog
        open={mode !== null}
        title={
          mode === 'erase'
            ? 'Delete commuter account'
            : mode === 'restrict'
              ? 'Restrict rider account'
              : 'Change account role'
        }
        description={
          mode === 'erase'
            ? 'Only after verifying the deletion request. This closes access and removes personal data; required payment records remain restricted.'
            : mode === 'role'
              ? 'Change between commuter and driver access. Administrator accounts are managed through Team & access.'
              : 'A restriction blocks access account-wide until an attributed release decision.'
        }
        confirmLabel={
          mode === 'erase'
            ? 'Delete account'
            : mode === 'restrict'
              ? 'Create restriction'
              : 'Change role'
        }
        danger={mode === 'restrict' || mode === 'erase'}
        confirmDisabled={
          mode === 'erase' &&
          (confirmAccountId.trim().toLowerCase() !== selected?.id || !reason.trim())
        }
        onClose={() => changeAction(null)}
        onConfirm={async () => {
          if (!selected) return;
          const key = crypto.randomUUID();
          if (mode === 'restrict') {
            const response = await session.client.POST('/v1/ops/users/{id}/restrictions', {
              params: {
                path: { id: selected.id },
                header: { ...opsHeaders, 'Idempotency-Key': key },
              },
              body: { reason, reviewAt: accraLocalToIso(reviewAt) },
            });
            if (response.error) throw new Error(response.error.error.message);
          } else if (mode === 'erase') {
            const response = await session.client.POST('/v1/ops/riders/{id}/erase', {
              params: {
                path: { id: selected.id },
                header: { ...opsHeaders, 'Idempotency-Key': eraseKey },
              },
              body: { reason, confirmAccountId: confirmAccountId.trim() },
            });
            if (response.error) throw new Error(response.error.error.message);
          } else {
            const response = await session.client.PATCH('/v1/ops/users/{id}/role', {
              params: {
                path: { id: selected.id },
                header: { ...opsHeaders, 'Idempotency-Key': key, 'If-Match': selected.editToken },
              },
              body: { role, reason },
            });
            if (response.error) throw new Error(response.error.error.message);
          }
          setSelected(null);
          query.retry();
          summaryQuery.retry();
        }}
      >
        {selected && <RiderIdentity rider={selected} showId={mode !== 'erase'} />}
        {mode === 'restrict' && (
          <label>
            Review at (Accra time, GMT)
            <input
              type="datetime-local"
              required
              value={reviewAt}
              onChange={(event) => setReviewAt(event.target.value)}
            />
          </label>
        )}
        {mode === 'role' && (
          <label>
            Role
            <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="commuter">Commuter</option>
              <option value="driver">Driver</option>
            </select>
          </label>
        )}
        {mode === 'erase' && selected && (
          <label>
            Type this account ID to confirm: <code>{selected.id}</code>
            <input
              value={confirmAccountId}
              onChange={(event) => setConfirmAccountId(event.target.value)}
              autoComplete="off"
            />
          </label>
        )}
        <label>
          {mode === 'erase' ? 'Verified request reference and reason' : 'Reason'}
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

function RiderDetail({
  rider,
  onClose,
  onRestrict,
  onRole,
  onErase,
  onChanged,
}: {
  rider: Rider;
  onClose: () => void;
  onRestrict: () => void;
  onRole: () => void;
  onErase: () => void;
  onChanged: () => void;
}) {
  const { session } = useAuth();
  const [release, setRelease] = useState<components['schemas']['Restriction'] | null>(null);
  const [reason, setReason] = useState('');
  const query = useQuery<components['schemas']['OpsRiderDetail']>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/riders/{id}', {
        params: { path: { id: rider.id }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session, rider.id],
  );
  const detail = query.data;
  return (
    <>
      <aside className="detail-drawer">
        <div className="detail-drawer-heading">
          <div>
            <div className="eyebrow">Rider account</div>
            <h2>{rider.displayName}</h2>
          </div>
          <Button appearance="subtle" onClick={onClose}>
            Close
          </Button>
        </div>
        {query.error && <ErrorState message={query.error} retry={query.retry} />}
        {query.loading ? (
          <LoadingRows rows={5} />
        ) : (
          detail && (
            <>
              <dl className="detail-grid">
                <div>
                  <dt>Membership</dt>
                  <dd>
                    <StatusBadge value={detail.rider.status} />
                  </dd>
                </div>
                <div>
                  <dt>Coverage ends</dt>
                  <dd>{detail.membership?.endsAt ? when(detail.membership.endsAt) : '—'}</dd>
                </div>
                <div>
                  <dt>Rides left</dt>
                  <dd>{detail.rider.ridesLeft ?? '—'}</dd>
                </div>
                <div>
                  <dt>Credit</dt>
                  <dd>{money(detail.rider.availableCredit)}</dd>
                </div>
              </dl>
              <h3>Access restrictions</h3>
              <div className="stack-list">
                {detail.restrictions.length ? (
                  detail.restrictions.map((row) => (
                    <div className="stack-row" key={row.id}>
                      <span>
                        <strong>{row.reason}</strong>
                        <small>
                          Review {when(row.reviewAt)} · {row.active ? 'active' : 'released'}
                        </small>
                      </span>
                      {row.active && (
                        <Button appearance="subtle" onClick={() => setRelease(row)}>
                          Release
                        </Button>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="muted">No restrictions.</p>
                )}
              </div>
              <h3>Recent purchases</h3>
              <div className="stack-list">
                {detail.purchases.slice(0, 5).map((row) => (
                  <div className="stack-row" key={row.id}>
                    <span>
                      <strong>
                        {row.plan} · {money(row.cashDue)}
                      </strong>
                      <small>{when(row.createdAt)}</small>
                    </span>
                    <div className="row-actions">
                      <StatusBadge value={row.state} />
                      <Link
                        to={`/payments?${new URLSearchParams({ purchase: row.id, rider: detail.rider.id })}`}
                      >
                        View payment
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
              <h3>Recent reservations</h3>
              <div className="stack-list">
                {detail.reservations.slice(0, 5).map((row) => (
                  <div className="stack-row" key={row.id}>
                    <span>
                      <strong>{row.routeName ?? row.direction}</strong>
                      <small>{row.serviceDate}</small>
                    </span>
                    <div className="row-actions">
                      <StatusBadge value={row.status} />
                      <Link to={`${dispatchLink(row.serviceDate)}&direction=${row.direction}`}>
                        View departures
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
              <details className="account-actions">
                <summary>Account access actions</summary>
                <div className="drawer-actions">
                  <Button onClick={onRestrict}>Restrict account</Button>
                  {session.account?.isSuperadmin && <Button onClick={onRole}>Change role</Button>}
                  {session.account?.isSuperadmin && rider.role === 'commuter' && (
                    <Button onClick={onErase}>Delete account</Button>
                  )}
                </div>
              </details>
            </>
          )
        )}
      </aside>
      <ActionDialog
        open={Boolean(release)}
        title="Release account restriction"
        description="The release is attributed to your administrator account and leaves the restriction history intact."
        confirmLabel="Release restriction"
        onClose={() => {
          setRelease(null);
          setReason('');
        }}
        onConfirm={async () => {
          if (!release) return;
          const response = await session.client.POST(
            '/v1/ops/users/{id}/restrictions/{restrictionId}/release',
            {
              params: {
                path: { id: rider.id, restrictionId: release.id },
                header: {
                  ...opsHeaders,
                  'Idempotency-Key': crypto.randomUUID(),
                  'If-Match': release.editToken,
                },
              },
              body: { reason },
            },
          );
          if (response.error) throw new Error(response.error.error.message);
          setRelease(null);
          setReason('');
          onChanged();
        }}
      >
        <RiderIdentity rider={rider} />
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
function Stat({ label, value }: { label: string; value?: string | number }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value ?? '—'}</div>
    </div>
  );
}
