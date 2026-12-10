import { useRef, useState } from 'react';
import { opsHeaders } from '../api/session';
import { collectPages } from '../api/read-pages';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import { ActionDialog } from '../components/ActionDialog';
import type { components } from '../generated/api';
type MembershipChange = components['schemas']['FleetMemberDecision'];
const accountIdPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function FleetAccessPanel({
  company,
  editToken,
  refreshCompany,
}: {
  company: { id: string; name: string };
  editToken: string;
  refreshCompany: () => void;
}) {
  const { session } = useAuth();
  const [accountId, setAccountId] = useState('');
  const [decision, setDecision] = useState<MembershipChange | null>(null);
  const [notice, setNotice] = useState('');
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const members = useQuery(
    (signal) =>
      collectPages(async (cursor) => {
        const r = await session.client.GET('/v1/ops/fleet-companies/{id}/members', {
          params: { path: { id: company.id }, query: { limit: 100, cursor }, header: opsHeaders },
          signal,
        });
        if (r.error) throw new Error(r.error.error.message);
        return r.data;
      }),
    [session, company.id],
  );
  async function apply() {
    if (!decision) return;
    const payload = JSON.stringify([company.id, editToken, decision]);
    if (attempt.current?.payload !== payload)
      attempt.current = { payload, key: crypto.randomUUID() };
    const r = await session.client.PUT('/v1/ops/fleet-companies/{id}/access', {
      params: {
        path: { id: company.id },
        header: { ...opsHeaders, 'Idempotency-Key': attempt.current.key, 'If-Match': editToken },
      },
      body: decision,
    });
    if (r.error) {
      if (r.response.status === 412) {
        refreshCompany();
        members.retry();
      }
      throw new Error(r.error.error.message);
    }
    setNotice(r.data.data.granted ? 'Observer access granted.' : 'Observer access revoked.');
    setAccountId('');
    members.retry();
    refreshCompany();
    attempt.current = null;
  }
  return (
    <section className="fleet-access" aria-label="Partner Observer access">
      <h3>Partner Observer access</h3>
      <p>
        Observers can view this company’s vehicles, operated routes and trip status. Grant Observer
        access using the partner staff member’s Google-linked Trotxi account.
      </p>
      <label>
        Trotxi account ID
        <input
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <button
        type="button"
        disabled={!accountIdPattern.test(accountId.trim())}
        onClick={() => {
          setNotice('');
          setDecision({ accountId: accountId.trim(), decision: 'grant' });
        }}
      >
        Grant Observer access
      </button>
      {members.loading && !members.data && <p role="status">Loading observers…</p>}
      {members.error && (
        <p role="alert">
          {members.error}{' '}
          <button type="button" onClick={members.retry}>
            Retry
          </button>
        </p>
      )}
      {!members.error && members.data?.length === 0 && (
        <p>No observers have access to this company.</p>
      )}
      {!members.error && (
        <ul>
          {members.data?.map((m) => (
            <li key={m.accountId}>
              <span>
                {m.displayName ?? 'Unnamed account'}
                <small>{m.accountId}</small>
              </span>
              <button
                type="button"
                aria-label={'Revoke Observer access for ' + (m.displayName ?? m.accountId)}
                onClick={() => {
                  setNotice('');
                  setDecision({ accountId: m.accountId, decision: 'revoke' });
                }}
              >
                Revoke Observer access
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && <small role="status">{notice}</small>}
      <ActionDialog
        open={decision !== null}
        title={decision?.decision === 'grant' ? 'Grant Observer access' : 'Revoke Observer access'}
        confirmLabel={decision?.decision === 'grant' ? 'Confirm grant' : 'Confirm revocation'}
        danger={decision?.decision === 'revoke'}
        onConfirm={apply}
        onClose={() => setDecision(null)}
      >
        <p>
          {decision?.decision === 'grant'
            ? 'Allow this account to view'
            : 'End Observer access for'}{' '}
          {company.name}’s fleet.
        </p>
        <p>{decision?.accountId}</p>
      </ActionDialog>
    </section>
  );
}
