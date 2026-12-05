import { useRef, useState } from 'react';
import { collectPages } from '../api/read-pages';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
import type { CaseRecord } from './SupportCaseEscalation';

type Supervisor = components['schemas']['SupportSupervisor'];

export function SupportReopenRequest({
  row,
  reason,
  details,
  close,
  back,
}: {
  row: CaseRecord;
  reason: string;
  details: string;
  close: () => void;
  back: () => void;
}) {
  const { session, account } = useAuth();
  const [reviewReason, setReviewReason] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const [savedName, setSavedName] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<'retry' | 'reload'>();
  const [error, setError] = useState('');
  const saving = useRef(false);
  const key = useCaseCommandKey();
  const subtitle = [row.reference, row.personName].filter(Boolean).join(' · ');
  const people = useQuery(
    (signal) =>
      collectPages<Supervisor>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/support-supervisors', {
          params: { header: opsHeaders, query: { cursor, limit: 200 } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }),
    [session],
  );
  const recipients = people.error ? [] : (people.data ?? []).filter((p) => p.id !== account?.id);
  const selected = recipients.find((p) => p.id === supervisorId);
  async function request() {
    if (saving.current || !reviewReason.trim() || !selected || recovery === 'reload') return;
    saving.current = true;
    setBusy(true);
    setError('');
    const body = {
      reason,
      ...(details ? { details } : {}),
      supervisorId,
      reviewReason: reviewReason.trim(),
    };
    try {
      const r = await session.client.POST('/v1/ops/support-cases/{id}/reopen-reviews', {
        params: {
          path: { id: row.id },
          header: {
            ...opsHeaders,
            'If-Match': row.editToken,
            'Idempotency-Key': key([row.id, row.editToken, body]),
          },
        },
        body,
      });
      if (r.error) {
        const status = r.response.status;
        setRecovery(
          [403, 404, 409, 412].includes(status) ? 'reload' : status >= 500 ? 'retry' : undefined,
        );
        setError(r.error.error.message);
        return;
      }
      setSavedName(selected.name ?? selected.id);
    } catch {
      setError('The request could not be confirmed. Retry to check the receipt.');
      setRecovery('retry');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  if (savedName)
    return (
      <SupportCaseDialog
        title="Review request sent"
        subtitle={subtitle}
        stage="handoff-receipt"
        close={back}
        footer={
          <>
            <button type="button" onClick={back}>
              Close
            </button>
            <button type="button" onClick={back}>
              Done
            </button>
          </>
        }
      >
        <section>
          <h3>Supervisor review is pending</h3>
          <p>The case remains closed.</p>
        </section>
        <section>
          <h3>Request recorded</h3>
          <p>{savedName} · Support supervisor</p>
          <p>The assigned supervisor can find this request in My reviews.</p>
        </section>
      </SupportCaseDialog>
    );
  const locked = busy || !!recovery;
  return (
    <SupportCaseDialog
      title="Supervisor review required"
      subtitle={subtitle}
      stage="reopen-blocked"
      close={close}
      busy={busy}
      footer={
        <>
          <button type="button" disabled={busy} onClick={close}>
            Keep case closed
          </button>
          {recovery === 'reload' ? (
            <button type="button" onClick={back}>
              Reload case
            </button>
          ) : (
            <button
              type="button"
              disabled={
                busy || !selected || !reviewReason.trim() || people.loading || !!people.error
              }
              onClick={() => void request()}
            >
              {recovery === 'retry' ? 'Try again' : 'Request review'}
            </button>
          )}
        </>
      }
    >
      <section>
        <h3>The standard reopening window has passed</h3>
        <p>This case was closed more than seven days ago.</p>
      </section>
      <label>
        Reason for review
        <textarea
          aria-label="Reason for review"
          maxLength={2000}
          required
          value={reviewReason}
          disabled={locked}
          onChange={(e) => setReviewReason(e.target.value)}
        />
      </label>
      <label className="support-review-by">
        Review by
        <select
          aria-label="Review by"
          value={supervisorId}
          disabled={locked || people.loading || !!people.error}
          onChange={(e) => setSupervisorId(e.target.value)}
        >
          <option value="">
            {people.loading
              ? 'Loading supervisors…'
              : people.error
                ? 'Supervisors unavailable'
                : recipients.length
                  ? 'Choose a supervisor'
                  : 'No other active supervisors'}
          </option>
          {recipients.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name ?? person.id}
            </option>
          ))}
        </select>
      </label>
      {people.error && (
        <p role="alert">
          Supervisor directory unavailable.{' '}
          <button type="button" onClick={people.retry}>
            Retry supervisors
          </button>
        </p>
      )}
      <p>The case stays closed until the assigned supervisor approves reopening.</p>
      {error && <p role="alert">{error}</p>}
    </SupportCaseDialog>
  );
}
