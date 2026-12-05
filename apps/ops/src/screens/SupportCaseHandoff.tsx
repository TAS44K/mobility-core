import { useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import { when } from '../components/Page';
import type { components } from '../generated/api';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
import type { CaseRecord } from './SupportCaseEscalation';

type Recipient = components['schemas']['SupportSupervisor'];
type Handoff = NonNullable<CaseRecord['handoff']>;
type Command =
  { recipientId: string; reason: string } | components['schemas']['SupportHandoffDecision'];
type Receipt = {
  status: Handoff['status'];
  handoffId?: string;
  caseEditToken?: string;
  from: string;
  to: string;
  requestReason: string;
  decisionReason?: string | null;
  requestedAt?: string;
  decidedAt?: string | null;
};
const statusTitle = {
  pending: 'Handoff awaiting acceptance',
  accepted: 'Handoff accepted',
  declined: 'Handoff declined',
} as const;
function recorded(h: Handoff): Receipt {
  return {
    handoffId: h.id,
    status: h.status,
    from: h.requesterName ?? h.requesterId,
    to: h.recipientName ?? h.recipientId,
    requestReason: h.reason,
    decisionReason: h.decisionReason,
    requestedAt: h.requestedAt,
    decidedAt: h.decidedAt,
  };
}

function ReceiptDetails({ receipt: r }: { receipt: Receipt }) {
  if (r.status === 'accepted')
    return (
      <>
        <section>
          <h3>{r.to} accepted ownership</h3>
          <p>
            {r.decidedAt && when(r.decidedAt) + ' · '}The change is recorded in the case history.
          </p>
        </section>
        <section>
          <h3>Responsibility transferred</h3>
          <p>New owner · {r.to}</p>
          <p>Previous owner · {r.from}</p>
        </section>
      </>
    );
  if (r.status === 'declined')
    return (
      <>
        <section>
          <h3>{r.to} declined the handoff</h3>
          <p>Reason · {r.decisionReason}</p>
        </section>
        <section>
          <h3>Ownership unchanged</h3>
          <p>{r.from} remains the case owner.</p>
          <p>The current owner can choose another colleague or keep this assignment.</p>
        </section>
      </>
    );
  return (
    <>
      <section>
        <h3>Request sent to {r.to}</h3>
        <p>{r.from} remains accountable while acceptance is pending.</p>
      </section>
      <section>
        <h3>Recorded handoff</h3>
        <p>Reason · {r.requestReason}</p>
        {r.requestedAt && (
          <p>
            Requested {when(r.requestedAt)} · {r.from}
          </p>
        )}
      </section>
    </>
  );
}

export function SupportCaseHandoff({
  row,
  refresh,
  saved,
}: {
  row: CaseRecord;
  refresh: () => void;
  saved: () => void;
}) {
  const { account, session } = useAuth();
  const [stage, setStage] = useState<'form' | 'review' | 'decline' | 'receipt' | 'failed' | null>(
    null,
  );
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState({ message: '', stale: false });
  const [receipt, setReceipt] = useState<Receipt>();
  const snapshot = useRef(row);
  const attempt = useRef<{ command: Command; receipt: Receipt } | null>(null);
  const key = useCaseCommandKey();
  const lock = useRef(false);
  const handoff = row.handoff;
  const pending = handoff?.status === 'pending';
  const canRequest =
    !row.closedAt &&
    row.ownerActive &&
    row.ownerId === account?.id &&
    (!pending || !handoff.recipientActive);
  const canRespond =
    pending &&
    handoff.recipientActive &&
    handoff.recipientId === account?.id &&
    row.ownerActive &&
    !row.closedAt;
  const people = useQuery(
    async (signal) => {
      const all: Recipient[] = [];
      for await (const page of readPages<Recipient>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/support-handoff-recipients', {
          params: { header: opsHeaders, query: { cursor, limit: 200 } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        all.push(...page);
      return all;
    },
    [session],
    stage === 'form',
  );
  const selected = people.data?.find((person) => person.id === target);
  const owner = snapshot.current.ownerName ?? snapshot.current.ownerId ?? 'Unassigned';
  const subtitle = row.reference + ' · ' + (row.personName ?? row.personId);
  function start() {
    snapshot.current = row;
    setTarget('');
    setReason('');
    attempt.current = null;
    setStage('form');
  }
  function review() {
    if (!selected || !reason.trim()) return;
    attempt.current = {
      command: { recipientId: selected.id, reason: reason.trim() },
      receipt: {
        status: 'pending',
        to: selected.name ?? selected.id,
        from: owner,
        requestReason: reason.trim(),
      },
    };
    setStage('review');
  }
  async function submit() {
    const current = attempt.current;
    if (!current || lock.current) return;
    lock.current = true;
    setBusy(true);
    const { command } = current;
    const token = snapshot.current.editToken;
    const params = {
      path: { id: row.id },
      header: {
        ...opsHeaders,
        'If-Match': token,
        'Idempotency-Key': key([row.id, token, command]),
      },
    };
    try {
      const r =
        'decision' in command
          ? await session.client.POST('/v1/ops/support-cases/{id}/handoff-decisions', {
              params,
              body: command,
            })
          : await session.client.POST('/v1/ops/support-cases/{id}/handoffs', {
              params,
              body: command,
            });
      if (r.error) {
        setFailure({
          message: r.error.error.message,
          stale: [403, 404, 409, 412].includes(r.response.status),
        });
        setStage('failed');
        return;
      }
      if (r.data.data.id !== row.id) throw Error('Could not confirm a receipt for this case.');
      setReceipt({ ...current.receipt, caseEditToken: r.data.data.editToken });
      setStage('receipt');
      saved();
    } catch (error) {
      setFailure({
        message:
          error instanceof TypeError
            ? 'Check your connection and try again.'
            : error instanceof Error
              ? error.message
              : 'The server could not confirm this action.',
        stale: false,
      });
      setStage('failed');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function decide(decision: 'accept' | 'decline') {
    const h = snapshot.current.handoff;
    if (!h || h.status !== 'pending' || (decision === 'decline' && !reason.trim())) return;
    const command: Command =
      decision === 'accept'
        ? { handoffId: h.id, decision }
        : { handoffId: h.id, decision, reason: reason.trim() };
    attempt.current = {
      command,
      receipt: {
        ...recorded(h),
        status: decision === 'accept' ? 'accepted' : 'declined',
        decisionReason: decision === 'decline' ? reason.trim() : null,
      },
    };
    void submit();
  }
  function close() {
    setStage(null);
  }
  function keepDraft() {
    const command = attempt.current?.command;
    if (command && 'recipientId' in command) setStage('form');
    else if (command && command.decision === 'decline') setStage('decline');
    else close();
  }
  let body, footer, title;
  if (stage === 'form') {
    title = 'Assign case owner';
    body = (
      <>
        <section>
          <h3>Current owner</h3>
          <p>{owner}</p>
        </section>
        <label>
          Assign to
          <select aria-label="Assign to" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">
              {people.loading
                ? 'Loading staff…'
                : people.error
                  ? 'Staff unavailable'
                  : people.data?.length
                    ? 'Choose a colleague'
                    : 'No other active staff'}
            </option>
            {people.data?.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name ?? p.id}
              </option>
            ))}
          </select>
        </label>
        {people.error && (
          <p role="alert">
            {people.error}{' '}
            <button type="button" onClick={people.retry}>
              Retry staff list
            </button>
          </p>
        )}
        <label>
          Reason
          <textarea
            aria-label="Reason"
            rows={1}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <p>The current owner remains responsible until the new owner accepts.</p>
      </>
    );
    footer = (
      <>
        <button onClick={close}>Cancel</button>
        <button
          disabled={!selected || !reason.trim() || people.loading || !!people.error}
          onClick={review}
        >
          Review assignment
        </button>
      </>
    );
  } else if (stage === 'review' && attempt.current) {
    title = 'Review owner change';
    const r = attempt.current.receipt;
    body = (
      <>
        <section>
          <h3>Proposed owner</h3>
          <p>{r.to}</p>
          <p>Previous owner · {r.from}</p>
        </section>
        <section>
          <h3>Reason</h3>
          <p>{r.requestReason}</p>
        </section>
        <p>
          {r.from} remains responsible until {r.to} accepts.
        </p>
      </>
    );
    footer = (
      <>
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
        <button disabled={busy} onClick={() => void submit()}>
          Request acceptance
        </button>
      </>
    );
  } else if (stage === 'decline') {
    title = 'Decline handoff';
    body = (
      <>
        <section>
          <h3>Current owner</h3>
          <p>{owner} will keep responsibility for this case.</p>
        </section>
        <label>
          Decline reason
          <textarea
            aria-label="Decline reason"
            rows={2}
            value={reason}
            maxLength={2000}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      </>
    );
    footer = (
      <>
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
        <button disabled={busy || !reason.trim()} onClick={() => decide('decline')}>
          Decline handoff
        </button>
      </>
    );
  } else if (stage === 'receipt' && receipt) {
    // A receipt can arrive just before the queue refresh. Use server timestamps only
    // for the same handoff; later activity remains available in the timeline.
    const verifiedReceipt =
      handoff?.status === receipt.status &&
      (handoff.id === receipt.handoffId || row.editToken === receipt.caseEditToken);
    const viewingLatest = receipt.caseEditToken === undefined;
    const displayed = handoff && (viewingLatest || verifiedReceipt) ? recorded(handoff) : receipt;
    title = statusTitle[displayed.status];
    body = <ReceiptDetails receipt={displayed} />;
    footer = (
      <>
        <button onClick={close}>
          {displayed.status === 'declined' ? 'Keep current owner' : 'Close'}
        </button>
        {displayed.status === 'declined' && canRequest ? (
          <button onClick={start}>Choose another owner</button>
        ) : (
          <button
            onClick={() => {
              if (displayed.status === 'pending') refresh();
              close();
            }}
          >
            {displayed.status === 'pending' ? 'View handoff status' : 'Done'}
          </button>
        )}
      </>
    );
  } else if (stage === 'failed') {
    title = 'Change could not be saved';
    body = (
      <>
        <section className="support-handoff-failure">
          <h3>No change was confirmed</h3>
          <p>Your selection and reason are retained.</p>
        </section>
        <section>
          <h3>Recover this action</h3>
          <p role="alert">{failure.message}</p>
          <p>The last confirmed state is shown in the case history.</p>
        </section>
      </>
    );
    footer = (
      <>
        <button onClick={keepDraft} disabled={busy}>
          Keep draft
        </button>
        {failure.stale ? (
          <button
            onClick={() => {
              close();
              refresh();
            }}
          >
            Reload case
          </button>
        ) : (
          <button disabled={busy} onClick={() => void submit()}>
            Try again
          </button>
        )}
      </>
    );
  }
  return (
    <>
      {handoff && (
        <div className="support-handoff-status">
          <strong>{statusTitle[handoff.status]}</strong>
          {pending && (
            <p>
              {handoff.recipientActive
                ? (handoff.recipientName ?? handoff.recipientId) +
                  ' has been asked to take ownership.'
                : 'The proposed owner is no longer active.'}{' '}
              {row.ownerName ?? row.ownerId} remains responsible.
            </p>
          )}
        </div>
      )}
      <div className="rk-actions">
        {canRequest && (
          <>
            <Button onClick={start}>Change owner</Button>
            <Button onClick={start}>Request handoff</Button>
          </>
        )}
        {canRespond && (
          <>
            <Button
              disabled={busy}
              onClick={() => {
                snapshot.current = row;
                decide('accept');
              }}
            >
              Accept handoff
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                snapshot.current = row;
                setReason('');
                setStage('decline');
              }}
            >
              Decline handoff
            </Button>
          </>
        )}
        {handoff && (
          <Button
            disabled={busy}
            onClick={() => {
              setReceipt(recorded(handoff));
              setStage('receipt');
              refresh();
            }}
          >
            View handoff status
          </Button>
        )}
      </div>
      {title && (
        <SupportCaseDialog
          title={title}
          subtitle={subtitle}
          stage={
            stage === 'form' ? 'handoff-form' : stage === 'review' ? 'review' : 'handoff-receipt'
          }
          busy={busy}
          close={close}
          footer={footer}
        >
          {body}
        </SupportCaseDialog>
      )}
    </>
  );
}
