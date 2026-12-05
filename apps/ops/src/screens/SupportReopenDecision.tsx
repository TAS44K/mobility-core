import { useRef, useState } from 'react';
import type { components } from '../generated/api';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
import type { CaseRecord } from './SupportCaseEscalation';

export function SupportReopenDecision({
  row,
  close,
  complete,
  reload,
}: {
  row: CaseRecord;
  close: () => void;
  complete: (decision: 'approve' | 'decline') => void;
  reload: () => void;
}) {
  const { session } = useAuth();
  const [reason, setReason] = useState('');
  const [decision, setDecision] = useState<'approve' | 'decline'>();
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<'retry' | 'reload'>();
  const [error, setError] = useState('');
  const saving = useRef(false);
  const key = useCaseCommandKey();
  const review = row.reopenReview;
  if (!review) return null;
  async function act(choice: 'approve' | 'decline') {
    if (
      !review ||
      saving.current ||
      recovery === 'reload' ||
      (choice === 'decline' && !reason.trim())
    )
      return;
    saving.current = true;
    setBusy(true);
    setError('');
    setDecision(choice);
    const body: components['schemas']['SupportReopenDecision'] =
      choice === 'decline'
        ? { reviewId: review.id, decision: 'decline', reason: reason.trim() }
        : { reviewId: review.id, decision: 'approve' };
    try {
      const r = await session.client.POST('/v1/ops/support-cases/{id}/reopen-review-decisions', {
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
      complete(choice);
    } catch {
      setError('The decision could not be confirmed. Retry to check the receipt.');
      setRecovery('retry');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <SupportCaseDialog
      title="Review reopening request"
      subtitle={[row.reference, row.personName].filter(Boolean).join(' · ')}
      stage="form"
      close={close}
      busy={busy}
      footer={
        <>
          {recovery === 'reload' ? (
            <>
              <button type="button" onClick={close}>
                Close
              </button>
              <button type="button" onClick={reload}>
                Reload case
              </button>
            </>
          ) : recovery === 'retry' && decision ? (
            <>
              <button type="button" disabled={busy} onClick={close}>
                Close
              </button>
              <button type="button" disabled={busy} onClick={() => void act(decision)}>
                Try again
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !reason.trim()}
                onClick={() => void act('decline')}
              >
                Decline request
              </button>
              <button type="button" disabled={busy} onClick={() => void act('approve')}>
                Approve reopening
              </button>
            </>
          )}
        </>
      }
    >
      <section>
        <h3>Reason to reopen</h3>
        <p>{review.reason}</p>
        {review.details && <p>Details · {review.details}</p>}
      </section>
      <section>
        <h3>Reason for review</h3>
        <p>{review.reviewReason}</p>
        <p>Requested by {review.requesterName ?? review.requesterId}</p>
      </section>
      <label>
        Decision reason (required to decline)
        <textarea
          aria-label="Decision reason"
          aria-description="Required when declining this reopening request."
          maxLength={2000}
          disabled={busy || !!recovery}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p>
        Enter a decision reason to decline and keep this case closed. Approval uses the original
        request and returns the case to the open queue.
      </p>
      {error && <p role="alert">{error}</p>}
    </SupportCaseDialog>
  );
}
