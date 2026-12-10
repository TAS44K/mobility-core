import { useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { SupportReplyStatus } from './SupportReplyStatus';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import { Facts, ReadState } from '../components/WorkspaceDirectory';
import { when } from '../components/Page';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
import { SupportCaseEscalation, priorities, type CaseRecord } from './SupportCaseEscalation';
import { SupportCaseHandoff } from './SupportCaseHandoff';
import { SupportCaseCalls } from './SupportCaseCalls';
import { caseCategories } from './SupportCaseIntake';
import type { components } from '../generated/api';

type Event = components['schemas']['SupportCaseEvent'];
const actions = {
  created: 'Case created',
  claimed: 'Ownership accepted',
  escalated: 'Escalated for supervisor review',
  reviewed: 'Supervisor review acknowledged',
  closed: 'Case closed',
  reopened: 'Case reopened',
  reopen_review_requested: 'Reopening review requested',
  reopen_review_declined: 'Reopening request declined',
  handoff_requested: 'Handoff requested',
  handoff_accepted: 'Handoff accepted',
  handoff_declined: 'Handoff declined',
  call_recorded: 'Staff recorded a call outcome',
  reply_participant: 'Owner recorded a reply due from the participant',
  reply_staff: 'Owner recorded a reply due from staff',
  reply_none: 'Owner recorded that no reply is due',
} as const;
export function SupportCaseInspector({
  row,
  tab,
  refresh,
  saved,
  handoffSaved,
  reopen,
  reviewReopening,
  decisionReceipt,
}: {
  row: CaseRecord;
  tab: string;
  refresh: () => void;
  saved: () => void;
  handoffSaved: () => void;
  reopen: (returnOnCancel?: () => void) => void;
  reviewReopening: () => void;
  decisionReceipt?: string;
}) {
  const { session, account } = useAuth();
  const [dialog, setDialog] = useState<'escalate' | 'close' | null>(null),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    key = useCaseCommandKey();
  const history = useQuery(
    async (signal) => {
      const result: Event[] = [];
      for await (const page of readPages<Event>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/support-cases/{id}/events', {
          params: { path: { id: row.id }, header: opsHeaders, query: { cursor, limit: 200 } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        result.push(...page);
      return result;
    },
    [session, row.id, row.editToken],
    tab === 'Timeline' || tab === 'Ownership',
  );
  const mine = row.ownerId === account?.id,
    recipient = row.escalation?.supervisorId === account?.id && row.escalation?.recipientActive;
  const owner = row.ownerName ?? row.ownerId ?? 'Unassigned',
    supervisor = row.escalation?.supervisorName ?? row.escalation?.supervisorId;
  const reviewPending = row.reopenReview?.status === 'pending';
  const canReopen =
    !!row.closedAt &&
    (!reviewPending || !row.reopenReview?.recipientActive) &&
    (row.ownerActive ? mine : !!account?.isSuperadmin);
  const state = row.closedAt
    ? 'Closed'
    : row.escalation
      ? 'Escalated'
      : row.reopenedAt
        ? 'Reopened'
        : 'Open';
  async function act(kind: 'claim' | 'review' | 'close') {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    const reviewedId = row.escalation?.id;
    const params = {
      path: { id: row.id },
      header: {
        ...opsHeaders,
        'Idempotency-Key': key([kind, row.id, row.editToken, reviewedId, reason.trim()]),
        'If-Match': row.editToken,
      },
    };
    try {
      const r =
        kind === 'claim'
          ? await session.client.POST('/v1/ops/support-cases/{id}/claim', { params })
          : kind === 'review' && reviewedId
            ? await session.client.POST('/v1/ops/support-cases/{id}/reviews', {
                params,
                body: { escalationId: reviewedId },
              })
            : kind === 'close'
              ? await session.client.POST('/v1/ops/support-cases/{id}/closure', {
                  params,
                  body: { reason: reason.trim() },
                })
              : null;
      if (!r) throw Error('The selected review is unavailable.');
      if (r.error) throw Error(r.error.error.message);
      setDialog(null);
      setReason('');
      refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The case could not be updated. Retry to check the receipt.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      {tab === 'Timeline' || tab === 'Ownership' ? (
        <>
          {tab === 'Ownership' && (
            <Facts
              rows={[
                ['Case owner', owner],
                ['Escalated to', supervisor ?? 'No pending escalation'],
                ['Priority', priorities[row.escalation?.priority ?? row.priority]],
              ]}
            />
          )}
          {tab === 'Ownership' && (
            <SupportCaseHandoff row={row} refresh={refresh} saved={handoffSaved} />
          )}
          <h3>{tab === 'Timeline' ? 'Case timeline' : 'Ownership history'}</h3>
          <ReadState
            query={history}
            empty={history.data?.length === 0 ? 'No case activity recorded.' : undefined}
          />
          {!history.error && (
            <ol aria-label="Case history" className="support-case-history">
              {history.data?.map((e) => (
                <li key={e.id}>
                  <strong>{actions[e.action]}</strong>
                  <small>
                    {e.actorName ?? e.actorId} · {when(e.occurredAt)}
                  </small>
                  {e.supervisorId && (
                    <span>
                      Supervisor · {e.supervisorName ?? e.supervisorId}
                      {e.superseded ? ' · Replaced' : ''}
                    </span>
                  )}
                  {e.recipientId && (
                    <span>Proposed owner · {e.recipientName ?? e.recipientId}</span>
                  )}
                  {e.priority && <small>{priorities[e.priority]} priority</small>}
                  {e.reason && <span>{e.reason}</span>}
                  {e.reopenDetails && <span>Details · {e.reopenDetails}</span>}
                  {e.reopenReviewReason && <span>Reason for review · {e.reopenReviewReason}</span>}
                  {e.previousClosure && (
                    <>
                      <small>Previous closure · {when(e.previousClosure.closedAt)}</small>
                      <span>Resolution · {e.previousClosure.closureNote ?? 'Not recorded'}</span>
                      <span>
                        Previous owner ·{' '}
                        {e.previousClosure.ownerName ?? e.previousClosure.ownerId ?? 'Unassigned'}
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      ) : tab === 'Resolution' ? (
        <Facts
          rows={[
            ['Status', state],
            ['Resolution', row.closureNote],
            ['Closed', row.closedAt ? when(row.closedAt) : null],
          ]}
        />
      ) : tab === 'Conversation' ? (
        <>
          <Facts rows={[['Original intake', row.description]]} />
          {!row.closedAt && <SupportReplyStatus key={row.editToken} row={row} refresh={refresh} />}
        </>
      ) : (
        <Facts
          rows={[
            ['Case', row.reference],
            ['Person', row.personName ?? row.personId],
            ['Category', caseCategories[row.category]],
            ['Route', row.routeName],
            ['Status', state],
            ...(row.reopenedAt && !row.closedAt
              ? ([
                  ['Reopened', when(row.reopenedAt)],
                  ['Response deadline', 'Unavailable'],
                ] as [string, string][])
              : []),
            ['Priority', priorities[row.escalation?.priority ?? row.priority]],
            ['Case owner', owner],
            ['Description', row.description],
          ]}
        />
      )}
      {decisionReceipt && <p role="status">{decisionReceipt}</p>}
      {(tab === 'Overview' || tab === 'Resolution' || tab === 'Ownership') &&
        row.closedAt &&
        row.reopenReview && (
          <section className="support-handoff-status">
            <h3>
              {reviewPending
                ? 'Reopening review pending'
                : row.reopenReview.status === 'declined'
                  ? 'Reopening request declined'
                  : 'Reopening approved'}
            </h3>
            <p>
              Supervisor · {row.reopenReview.supervisorName ?? row.reopenReview.supervisorId}
              {!row.reopenReview.recipientActive && reviewPending ? ' · Inactive' : ''}
            </p>
            <p>
              Requested {when(row.reopenReview.requestedAt)} ·{' '}
              {row.reopenReview.requesterName ?? row.reopenReview.requesterId}
            </p>
            {row.reopenReview.status === 'declined' && row.reopenReview.decisionReason && (
              <p>{row.reopenReview.decisionReason}</p>
            )}
            {reviewPending &&
              row.reopenReview.recipientActive &&
              row.reopenReview.supervisorId === account?.id && (
                <Button onClick={reviewReopening}>Review reopening request</Button>
              )}
          </section>
        )}
      {(tab === 'Overview' || tab === 'Conversation') && (
        <SupportCaseCalls
          row={row}
          tab={tab}
          refresh={refresh}
          reopen={canReopen ? reopen : undefined}
        />
      )}
      <div className="rk-actions">
        {canReopen && (tab === 'Overview' || tab === 'Resolution') && (
          <Button onClick={() => reopen()}>Reopen case</Button>
        )}
        {!row.closedAt && !row.ownerActive && (
          <Button disabled={busy} onClick={() => void act('claim')}>
            Take ownership
          </Button>
        )}
        {!row.closedAt && mine && (!row.escalation || !row.escalation.recipientActive) && (
          <Button
            onClick={() => {
              setError('');
              setDialog('escalate');
            }}
          >
            {row.escalation ? 'Choose another supervisor' : 'Escalate case'}
          </Button>
        )}
        {!row.closedAt && recipient && (
          <Button disabled={busy} onClick={() => void act('review')}>
            Acknowledge review
          </Button>
        )}
        {!row.closedAt &&
          mine &&
          !row.escalation &&
          !(row.handoff?.status === 'pending' && row.handoff.recipientActive) &&
          tab === 'Resolution' && (
            <Button
              onClick={() => {
                setError('');
                setDialog('close');
              }}
            >
              Close case
            </Button>
          )}
      </div>
      {error && dialog !== 'close' && (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={refresh}>
            Reload case
          </button>
        </p>
      )}
      {dialog === 'escalate' && (
        <SupportCaseEscalation
          row={row}
          refresh={refresh}
          close={() => setDialog(null)}
          completed={() => {
            setDialog(null);
            saved();
          }}
        />
      )}
      {dialog === 'close' && (
        <SupportCaseDialog
          title="Close support case"
          subtitle={row.reference}
          close={() => setDialog(null)}
          busy={busy}
          footer={
            <>
              <button onClick={() => setDialog(null)} disabled={busy}>
                Cancel
              </button>
              <button onClick={() => void act('close')} disabled={!reason.trim() || busy}>
                Close case
              </button>
            </>
          }
        >
          <label>
            Resolution
            <textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
        </SupportCaseDialog>
      )}
    </>
  );
}
