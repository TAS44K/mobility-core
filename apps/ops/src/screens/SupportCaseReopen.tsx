import { useRef, useState } from 'react';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { SupportReopenRequest } from './SupportReopenRequest';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
import type { CaseRecord } from './SupportCaseEscalation';

export function SupportCaseReopen({
  row,
  archived,
  close,
  committed,
  back,
}: {
  row: CaseRecord;
  archived: boolean;
  close: () => void;
  committed: () => void;
  back: () => void;
}) {
  const { session } = useAuth();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [review, setReview] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState<'retry' | 'reload'>();
  const saving = useRef(false);
  const key = useCaseCommandKey();
  const subtitle = [row.reference, row.personName].filter(Boolean).join(' · ');

  async function reopen() {
    if (saving.current || !reason.trim() || recovery === 'reload') return;
    if (row.reopenRequiresReview && !recovery) {
      setReview(true);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    const body = {
      reason: reason.trim(),
      ...(archived && details.trim() ? { details: details.trim() } : {}),
    };
    try {
      const result = await session.client.POST('/v1/ops/support-cases/{id}/reopen', {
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
      if (result.error) {
        if (result.error.error.code === 'reopen_review_required') {
          setFailed(false);
          setReview(true);
          return;
        }
        const status = result.response.status;
        setRecovery(
          [403, 404, 409, 412].includes(status) ? 'reload' : status >= 500 ? 'retry' : undefined,
        );
        setError(result.error.error.message);
        setFailed(archived && status >= 500);
        return;
      }
      if (archived) back();
      else {
        setSaved(true);
        committed();
      }
    } catch {
      setError(
        'The reopening could not be confirmed. Your reason is retained. Retry to check the receipt.',
      );
      setRecovery('retry');
      setFailed(archived);
    } finally {
      setBusy(false);
      saving.current = false;
    }
  }

  if (review)
    return (
      <SupportReopenRequest
        row={row}
        reason={reason.trim()}
        details={details.trim()}
        close={close}
        back={back}
      />
    );
  function keepDraft() {
    setFailed(false);
    setError('');
    setRecovery(undefined);
  }
  if (failed)
    return (
      <SupportCaseDialog
        title="Change could not be saved"
        subtitle={subtitle}
        stage="handoff-receipt"
        busy={busy}
        close={keepDraft}
        footer={
          <>
            <button type="button" disabled={busy} onClick={keepDraft}>
              Keep draft
            </button>
            <button type="button" disabled={busy} onClick={() => void reopen()}>
              Try again
            </button>
          </>
        }
      >
        <section className="support-handoff-failure">
          <h3>No change was confirmed</h3>
          <p>Your selections and reason are retained.</p>
        </section>
        <section>
          <h3>Recover this action</h3>
          <p>{error || 'Check the connection and try again.'}</p>
          <p>The latest confirmed case state remains visible in the queue.</p>
        </section>
      </SupportCaseDialog>
    );
  if (saved) {
    return (
      <SupportCaseDialog
        title="Case reopened"
        subtitle={subtitle}
        stage="reopen-receipt"
        close={back}
        footer={
          <>
            <button type="button" onClick={back}>
              Close
            </button>
            <button type="button" onClick={back}>
              Back to case
            </button>
          </>
        }
      >
        <section>
          <h3>Response restarted</h3>
          <p>The case has returned to the open queue. Its earlier closure is preserved.</p>
        </section>
        <p>Review the new information and confirm the next action.</p>
      </SupportCaseDialog>
    );
  }
  return (
    <SupportCaseDialog
      title={archived ? 'Reopen support case' : 'Reopen selected case'}
      subtitle={subtitle}
      stage={archived ? 'form' : 'reopen-form'}
      close={close}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={close} disabled={busy}>
            {archived ? 'Cancel' : 'Close'}
          </button>
          {recovery === 'reload' ? (
            <button type="button" onClick={back}>
              Reload case
            </button>
          ) : (
            <button type="button" disabled={busy || !reason.trim()} onClick={() => void reopen()}>
              {recovery === 'retry'
                ? 'Try again'
                : archived
                  ? 'Confirm reopening'
                  : 'Reopen selected case'}
            </button>
          )}
        </>
      }
    >
      {!archived && <p>Reopen this closed case before adding new response actions.</p>}
      <label>
        {archived ? 'Reason' : 'Reason required'}
        <textarea
          aria-label="Reason"
          required
          maxLength={2000}
          value={reason}
          disabled={busy || !!recovery}
          onChange={(e) => {
            setReason(e.target.value);
            setError('');
          }}
        />
      </label>
      {archived && (
        <>
          <label>
            Details
            <textarea
              aria-label="Details"
              maxLength={2000}
              value={details}
              disabled={busy || !!recovery}
              onChange={(e) => setDetails(e.target.value)}
            />
          </label>
          <label>
            Owner
            <input
              aria-label="Owner"
              readOnly
              value={row.ownerName ?? row.ownerId ?? 'Unassigned'}
            />
          </label>
        </>
      )}
      {archived ? (
        <p>
          Previous closure retained. Response deadline unavailable.
          {!row.ownerActive && ' An operator must take ownership after reopening.'}
        </p>
      ) : (
        <p>
          The previous closure will be retained.{' '}
          {row.ownerActive
            ? (row.ownerName ?? 'The current owner') +
              ' will resume responsibility until a handoff is accepted.'
            : 'An operator will need to take ownership after the case reopens.'}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </SupportCaseDialog>
  );
}
