import { useState, useRef } from 'react';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
export type CaseRecord = components['schemas']['SupportCase'];
type Supervisor = components['schemas']['SupportSupervisor'];
export const priorities = { normal: 'Normal', high: 'High', urgent: 'Urgent' } as const;

export function SupportCaseEscalation({
  row,
  close,
  refresh,
  completed,
}: {
  row: CaseRecord;
  close: () => void;
  refresh: () => void;
  completed: () => void;
}) {
  const { session } = useAuth(),
    [stage, setStage] = useState<'form' | 'confirm' | 'success'>('form');
  const [supervisor, setSupervisor] = useState(''),
    [priority, setPriority] = useState<CaseRecord['priority']>(
      row.priority === 'urgent' ? 'urgent' : 'high',
    );
  const [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false);
  const pending = useRef(false),
    key = useCaseCommandKey(),
    snapshot = useRef(row),
    [recipientName, setRecipientName] = useState('');
  const people = useQuery(
    async (signal) => {
      const list: Supervisor[] = [];
      for await (const page of readPages<Supervisor>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/support-supervisors', {
          params: { header: opsHeaders, query: { cursor, limit: 200 } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        list.push(...page);
      return list;
    },
    [session],
  );
  const selected = people.data?.find((p) => p.id === supervisor);
  const name = snapshot.current.ownerName ?? snapshot.current.ownerId ?? 'Unassigned';
  const label =
    stage === 'form'
      ? 'Escalate support case'
      : stage === 'confirm'
        ? 'Confirm escalation'
        : 'Case escalated';
  function review() {
    if (!selected || !reason.trim()) return;
    snapshot.current = row;
    setRecipientName(selected.name ?? selected.id);
    setStage('confirm');
    setError('');
  }
  async function confirm() {
    if (pending.current || stale) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const body = { supervisorId: supervisor, priority, reason: reason.trim() };
    try {
      const r = await session.client.POST('/v1/ops/support-cases/{id}/escalations', {
        params: {
          path: { id: row.id },
          header: {
            ...opsHeaders,
            'If-Match': snapshot.current.editToken,
            'Idempotency-Key': key([snapshot.current.editToken, body]),
          },
        },
        body,
      });
      if (r.error) {
        if ([403, 404, 409, 412].includes(r.response.status)) setStale(true);
        throw Error(r.error.error.message);
      }
      setStage('success');
      refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The escalation could not be confirmed. Retry to check the receipt.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <SupportCaseDialog
      title={label}
      subtitle={row.reference + ' · ' + (row.personName ?? row.personId)}
      stage={stage === 'form' ? 'form' : 'review'}
      busy={busy}
      close={stage === 'success' ? completed : close}
      footer={
        <>
          <button type="button" onClick={stage === 'success' ? completed : close} disabled={busy}>
            {stage === 'success' ? 'Close' : 'Cancel'}
          </button>
          {stage === 'form' ? (
            <button
              type="button"
              disabled={!selected || !reason.trim() || !!people.error || people.loading}
              onClick={review}
            >
              Review escalation
            </button>
          ) : stage === 'confirm' ? (
            <button type="button" disabled={busy || stale} onClick={() => void confirm()}>
              {busy ? 'Escalating…' : 'Escalate case'}
            </button>
          ) : (
            <button type="button" onClick={completed}>
              Done
            </button>
          )}
        </>
      }
    >
      {stage === 'form' ? (
        <>
          <label>
            Escalate to
            <span className={selected ? 'support-recipient selected' : 'support-recipient'}>
              {selected && (
                <span className="support-selected-name" aria-hidden="true">
                  <span>Support supervisor · </span>
                  {selected.name ?? selected.id}
                </span>
              )}
              <select
                aria-label="Escalate to"
                value={supervisor}
                onChange={(e) => setSupervisor(e.target.value)}
              >
                <option value="">
                  {people.loading
                    ? 'Loading supervisors…'
                    : people.error
                      ? 'Supervisors unavailable'
                      : people.data?.length
                        ? 'Choose a supervisor'
                        : 'No other active supervisors'}
                </option>
                {people.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    Support supervisor · {p.name ?? p.id}
                  </option>
                ))}
              </select>
            </span>
          </label>
          {people.error && (
            <p role="alert">
              {people.error}{' '}
              <button type="button" onClick={people.retry}>
                Retry supervisors
              </button>
            </p>
          )}
          <label>
            Priority
            <select
              aria-label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as CaseRecord['priority'])}
            >
              {Object.entries(priorities).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reason
            <textarea
              rows={1}
              value={reason}
              maxLength={2000}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <p>{name} remains the owner while the supervisor reviews the escalation.</p>
        </>
      ) : stage === 'confirm' ? (
        <>
          <section>
            <h3>Escalation request</h3>
            <p>To: {recipientName} · Support supervisor</p>
            <p>Priority: {priorities[priority]}</p>
          </section>
          <section>
            <h3>Reason</h3>
            <p>{reason.trim()}</p>
          </section>
          <p>The supervisor will be notified in Routekeeper HQ and the escalation recorded.</p>
        </>
      ) : (
        <>
          <section>
            <h3>Supervisor notified</h3>
            <p>The case is awaiting supervisor review.</p>
          </section>
          <section>
            <h3>Case responsibility</h3>
            <p>Owner: {name}</p>
            <p>Escalated to: {recipientName}</p>
          </section>
          <p>The current owner should continue the response while awaiting review.</p>
        </>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          {stale && (
            <button
              type="button"
              onClick={() => {
                refresh();
                close();
              }}
            >
              Reload case
            </button>
          )}
        </p>
      )}
    </SupportCaseDialog>
  );
}
