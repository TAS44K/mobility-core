import { useState, type ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import {
  DirectoryPanel,
  Metrics,
  Pills,
  ReadState,
  Facts,
  useDirectorySearch,
} from '../components/WorkspaceDirectory';
import { money } from '../components/Page';
import { FinancePlanEndings } from './FinancePlanEndings';
const firstPage: string[] = [];
type Rider = components['schemas']['OpsRider'];
export function FinanceAccounts({
  children,
  id,
  select,
  openPlan,
  endings,
  showEndings,
  context,
  onContext,
}: {
  children: ReactNode;
  id: string;
  select: (s: string, openAccount?: boolean) => void;
  openPlan: (account: string) => void;
  endings: boolean;
  showEndings: (open: boolean) => void;
  context: string;
  onContext: (s: string, allAccounts?: boolean) => void;
}) {
  const { session } = useAuth(),
    [q, setQ] = useDirectorySearch(),
    [kind, setKind] = useState('All'),
    [pagination, setPagination] = useState<{ search: string; cursors: string[] }>({
      search: '',
      cursors: [],
    });
  const search = q.trim();
  const cursors = pagination.search === search ? pagination.cursors : firstPage;
  const setCursors = (next: string[]) => setPagination({ search, cursors: next });
  const accounts = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/riders', {
        params: {
          header: opsHeaders,
          query: { limit: 200, q: q.trim() || undefined, cursor: cursors.at(-1) },
        },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data;
    },
    [session, q, cursors],
    !endings,
  );
  const report = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/reports/summary', {
        params: { header: opsHeaders },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data.data;
    },
    [session],
  );
  const rows = (accounts.data?.data ?? []).filter(() => kind === 'All' || kind === 'Riders');
  const current: Rider | undefined = rows.find((r) => r.id === id);
  return (
    <main className="rk-directory-page rk-finance-page">
      <Metrics
        workspace="payments"
        items={[
          {
            label: 'Active plans',
            art: 'active-plans',
            value: report.data?.riders?.active,
            note: 'Current unpaused plans',
            onActivate: () => onContext('Accounts', true),
          },
          {
            label: 'Payments collected',
            art: 'payments-collected',
            value: report.data?.payments?.collected
              ? money(report.data.payments.collected)
              : undefined,
            note: 'Settled collections · last 30 days',
            onActivate: () => onContext('Payments', true),
          },
          {
            label: 'Cancelled plans',
            art: 'cancelled-plans',
            note: 'Cancellation evidence unavailable',
            onActivate: () => showEndings(true),
          },
          {
            label: 'Payment issues',
            art: 'payment-issues',
            value: report.data?.payments?.openReviews,
            note: 'Open payment reviews',
            onActivate: () => onContext('Failed payments', true),
          },
        ]}
      />
      {endings ? (
        <FinancePlanEndings
          selected={id}
          select={select}
          openPlan={openPlan}
          back={() => showEndings(false)}
        />
      ) : (
        <div className="rk-two-panels">
          <DirectoryPanel title="Financial accounts">
            <input
              placeholder="Find a rider or employer"
              type="search"
              aria-label="Find a financial account"
              value={q}
              onChange={(e) => {
                setCursors([]);
                setQ(e.target.value);
              }}
            />
            <Pills
              label="Account filters"
              items={['All', 'Riders', 'Employers', 'Attention']}
              selected={kind}
              onSelect={(s) => {
                setKind(s);
                select('');
              }}
            />
            <ReadState
              query={accounts}
              empty={
                !rows.length
                  ? kind === 'Employers'
                    ? 'Employer accounts are unavailable.'
                    : kind === 'Attention'
                      ? 'Use Reconciliation to inspect open payment issues.'
                      : 'No matching rider accounts.'
                  : undefined
              }
            />
            <div className="rk-directory-list">
              {rows.map((r) => (
                <button
                  key={r.id}
                  className="rk-record"
                  aria-pressed={r.id === current?.id}
                  onClick={() => select(r.id, true)}
                >
                  <b>{r.displayName}</b>
                  <small>
                    {r.plan ?? 'No current plan'} · {r.status}
                  </small>
                </button>
              ))}
            </div>
            {accounts.data?.page?.nextCursor || cursors.length ? (
              <div className="rk-actions">
                <Button disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>
                  Previous
                </Button>
                <Button
                  disabled={!accounts.data?.page?.nextCursor}
                  onClick={() => {
                    const c = accounts.data?.page?.nextCursor;
                    if (c) setCursors([...cursors, c]);
                  }}
                >
                  Next
                </Button>
              </div>
            ) : null}
            <Button
              onClick={() => {
                select('');
                setKind('All');
                setCursors([]);
              }}
            >
              Show all accounts
            </Button>
          </DirectoryPanel>
          <DirectoryPanel
            subtitle={
              context === 'Reconciliation'
                ? 'Compare app records with provider entries before confirming a match.'
                : undefined
            }
            title={
              context === 'Reconciliation'
                ? 'Reconciliation work queue'
                : context === 'Payments'
                  ? 'Payments & transaction ledger'
                  : context === 'Failed payments'
                    ? 'Failed payments & recovery'
                    : context === 'Ride credit'
                      ? 'Ride credit & adjustments'
                      : 'Accounts & commute plans'
            }
          >
            <Pills
              label="Finance views"
              items={['Accounts', 'Payments', 'Ride credit', 'Reconciliation', 'Failed payments']}
              selected={context}
              onSelect={onContext}
            />
            {current && (context === 'Accounts' || context === 'Ride credit') && (
              <Facts
                rows={
                  context === 'Ride credit'
                    ? [
                        ['Available balance', money(current.availableCredit)],
                        ['Account', current.displayName],
                      ]
                    : [
                        ['Rider', current.displayName],
                        ['Plan', current.plan],
                        ['Route', current.routeName],
                        ['Status', current.status],
                      ]
                }
              />
            )}
            {context === 'Ride credit' && !current && (
              <p className="rk-directory-empty">
                Select an account to inspect its recorded credit.
              </p>
            )}
            {current && context === 'Accounts' && (
              <Button onClick={() => openPlan(current.id)}>Full plan record</Button>
            )}
            {context !== 'Ride credit' && children}
          </DirectoryPanel>
        </div>
      )}
    </main>
  );
}
