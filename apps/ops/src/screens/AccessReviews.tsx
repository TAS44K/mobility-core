import { useContext, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collectPages } from '../api/read-pages';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { OpsArtwork } from '../components/OpsArtwork';
import { ReviewContext } from '../components/ReviewContext';
import { ReviewDialog } from '../components/ReviewDialog';
import { Facts, Pills, ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';
import './access-reviews.css';

type Review = components['schemas']['OpsAccessReview'];
type ReviewOptions = components['schemas']['OpsAccessOptions'];
type Choice = 'approve' | 'decline';
const capability = {
  export_payment_summaries: 'Export payment summaries',
  edit_route_drafts: 'Edit route drafts',
  publish_routes: 'Publish route changes',
} satisfies Record<Review['scope'], string>;
const reasons = {
  job_responsibility: 'Required for job responsibilities',
  temporary_cover: 'Approved temporary cover',
  scheduled_renewal: 'Scheduled access renewal',
  unnecessary_access: 'Access is not required for this role',
  insufficient_justification: 'Insufficient justification',
  duplicate_request: 'Duplicate request',
};
const choices = {
  approve: ['job_responsibility', 'temporary_cover', 'scheduled_renewal'],
  decline: ['unnecessary_access', 'insufficient_justification', 'duplicate_request'],
} as const;
const stateText = { pending: 'Pending', approved: 'Approved', declined: 'Declined' };
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Accra',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const dateLabel = (timestamp: string) => dateTime.format(new Date(timestamp)) + ' GMT';

// An unsuccessful revalidation may mean the signed account has lost access.
// A subsequent retry must wait for the new read before restoring any protected rows.
function useAccessRead<T>(
  load: (signal: AbortSignal) => Promise<T>,
  dependencies: unknown[],
  enabled = true,
) {
  const query = useQuery(load, dependencies, enabled);
  const { error, setData } = query;
  useEffect(() => {
    if (error) setData(null);
  }, [error, setData]);
  return query;
}

export function useAccessReviewRegister() {
  const { session, account } = useAuth();
  return useAccessRead(
    (signal) =>
      collectPages<Review>(async (cursor) => {
        const result = await session.client.GET('/v1/ops/audit/access-reviews', {
          params: { header: opsHeaders, query: { limit: 100, cursor } },
          signal,
        });
        if (result.error) throw Error(result.error.error.message);
        return result.data;
      }),
    [session, account?.id],
    Boolean(account?.id),
  );
}

type Submission = { pending: boolean; uncertain: boolean; message: string };
const initial: Submission = { pending: false, uncertain: false, message: '' };

// A lost response retains the original key and form values for a safe replay.
function useReviewSubmission() {
  const controller = useRef<AbortController | null>(null);
  const key = useRef(crypto.randomUUID());
  const [status, setStatus] = useState(initial);
  useEffect(() => () => controller.current?.abort(), []);
  async function send(run: (key: string, signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const attempt = new AbortController();
    controller.current = attempt;
    setStatus((s) => ({ ...s, pending: true, message: '' }));
    try {
      await run(key.current, attempt.signal);
      if (!attempt.signal.aborted) setStatus(initial);
    } catch (error) {
      if (attempt.signal.aborted) return;
      const certain = error instanceof RejectedChange;
      if (certain) key.current = crypto.randomUUID();
      setStatus({
        pending: false,
        uncertain: !certain,
        message: error instanceof Error ? error.message : 'The response is unavailable.',
      });
    } finally {
      controller.current = null;
    }
  }
  return { status, send };
}
class RejectedChange extends Error {}
function rejectResponse(status: number, message: string): never {
  if (status >= 400 && status < 500 && status !== 408 && status !== 429)
    throw new RejectedChange(message);
  throw Error(message);
}

function RequestForm({
  options,
  close,
  saved,
}: {
  options: ReviewOptions;
  close: () => void;
  saved: (review: Review) => void;
}) {
  const { session } = useAuth(),
    renew = options.currentAccess === 'granted';
  const [reviewer, setReviewer] = useState(''),
    [reason, setReason] = useState(''),
    [end, setEnd] = useState(options.expiresAt?.slice(0, 10) ?? '');
  const { send, status } = useReviewSubmission();
  const locked = status.pending || status.uncertain;
  const endAt = end ? new Date(end + 'T23:59:59.999Z').toISOString() : null;
  const eligibleEnd =
    (!endAt || Date.parse(endAt) > Date.now()) &&
    (!renew ||
      !endAt ||
      Boolean(options.expiresAt && Date.parse(endAt) >= Date.parse(options.expiresAt)));
  const valid = Boolean(reviewer && reason.trim() && eligibleEnd);
  async function submit() {
    if (!valid) return;
    await send(async (key, signal) => {
      const result = await session.client.POST('/v1/ops/audit/access-reviews', {
        params: { header: { ...opsHeaders, 'Idempotency-Key': key } },
        body: {
          kind: renew ? 'renewal' : 'request',
          scope: options.scope,
          reviewerId: reviewer,
          reason: reason.trim(),
          expiresAt: endAt,
          priorGrantId: renew ? options.grantId : null,
        },
        signal,
      });
      if (result.error) rejectResponse(result.response.status, result.error.error.message);
      if (signal.aborted) return;
      const created = result.data.data;
      if (created.reviewer.id !== reviewer || created.scope !== options.scope)
        throw Error('Request confirmation unavailable.');
      saved(created);
    });
  }
  return (
    <ReviewDialog
      title={renew ? 'Renew access' : 'Request access'}
      subtitle={capability[options.scope]}
      stage="access-form"
      busy={status.pending}
      close={close}
      footer={
        <>
          <button onClick={close} disabled={status.pending}>
            Cancel
          </button>
          <button
            className="support-primary"
            disabled={!valid || status.pending}
            onClick={() => void submit()}
          >
            {status.pending ? 'Submitting…' : status.uncertain ? 'Check request' : 'Submit request'}
          </button>
        </>
      }
    >
      {renew && (
        <p>
          Current grant ends{' '}
          {options.expiresAt ? dateLabel(options.expiresAt) : 'without a scheduled expiry'}.
        </p>
      )}
      <label>
        Review owner
        <select value={reviewer} disabled={locked} onChange={(e) => setReviewer(e.target.value)}>
          <option value="">Choose a reviewer</option>
          {options.reviewers.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name ?? r.id}
            </option>
          ))}
        </select>
      </label>
      {!options.reviewers.length && <p>No eligible independent reviewer is available.</p>}
      <label>
        Reason for request
        <textarea
          maxLength={500}
          value={reason}
          disabled={locked}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <label>
        Access expires
        <input type="date" value={end} disabled={locked} onChange={(e) => setEnd(e.target.value)} />
      </label>
      <p>
        Leave the date empty to request access without a scheduled expiry. Dates end at 23:59 GMT.
      </p>
      {!eligibleEnd && (
        <p role="alert">Choose a future expiry that retains or extends the current grant.</p>
      )}
      {status.message && (
        <p role="alert">
          {status.uncertain ? 'Confirmation unavailable. ' : ''}
          {status.message}
        </p>
      )}
    </ReviewDialog>
  );
}

function DecisionForm({
  review,
  choice,
  close,
  settled,
}: {
  review: Review;
  choice: Choice;
  close: () => void;
  settled: (row: Review) => void;
}) {
  const { session } = useAuth();
  const approval = choice === 'approve';
  const [reason, setReason] = useState<keyof typeof reasons>(choices[choice][0]);
  const [note, setNote] = useState(''),
    [receipt, setReceipt] = useState<Review | null>(null);
  const { status, send } = useReviewSubmission();
  const locked = status.pending || status.uncertain;
  async function submit() {
    await send(async (key, signal) => {
      const result = await session.client.POST('/v1/ops/audit/access-reviews/{id}/decision', {
        params: { path: { id: review.id }, header: { ...opsHeaders, 'Idempotency-Key': key } },
        body: { decision: choice, reason, ...(note.trim() ? { note: note.trim() } : {}) },
        signal,
      });
      if (result.error) rejectResponse(result.response.status, result.error.error.message);
      if (signal.aborted) return;
      const row = result.data.data;
      if (
        row.id !== review.id ||
        !row.decision ||
        row.decision.reason !== reason ||
        row.state !== (approval ? 'approved' : 'declined')
      )
        throw Error('Decision confirmation unavailable.');
      setReceipt(row);
    });
  }
  if (receipt?.decision) {
    const done = () => settled(receipt);
    return (
      <ReviewDialog
        title="Review saved"
        subtitle="The review has been recorded."
        stage="access-receipt"
        close={done}
        footer={
          <button className="support-primary" onClick={done}>
            Done
          </button>
        }
      >
        <p>
          {receipt.requester.name ?? receipt.requester.id} · {stateText[receipt.state]} ·{' '}
          {capability[review.scope]}
        </p>
        <p>
          {reasons[receipt.decision.reason]} · {receipt.decision.by.name ?? receipt.decision.by.id}
        </p>
        <p>Request ID · {receipt.id}</p>
      </ReviewDialog>
    );
  }
  return (
    <ReviewDialog
      title={approval ? 'Approve access?' : 'Decline this request?'}
      subtitle="Check the request and choose a reason before confirming."
      stage="access-decision"
      busy={status.pending}
      close={close}
      footer={
        <>
          <button disabled={status.pending} onClick={close}>
            Cancel
          </button>
          <button
            className="support-primary"
            disabled={status.pending}
            onClick={() => void submit()}
          >
            {status.pending
              ? 'Recording…'
              : status.uncertain
                ? 'Check decision'
                : approval
                  ? 'Confirm approval'
                  : 'Confirm decline'}
          </button>
        </>
      }
    >
      <section className="rk-decision-person">
        <h3>{review.requester.name ?? review.requester.id}</h3>
        <p>{capability[review.scope]}</p>
        <p>
          {approval
            ? 'The requested permission will be granted after you confirm.'
            : 'The request will be declined. Current access will stay unchanged.'}
        </p>
      </section>
      <fieldset className="rk-review-reasons" disabled={locked}>
        <legend>Reason for this decision</legend>
        {choices[choice].map((r) => (
          <label key={r}>
            <input
              type="radio"
              name="reviewReason"
              checked={r === reason}
              onChange={() => setReason(r)}
            />
            {reasons[r]}
          </label>
        ))}
      </fieldset>
      <label className="rk-decision-note">
        Review note (optional)
        <input
          type="text"
          value={note}
          disabled={locked}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <p>Your name, decision and reason will be recorded.</p>
      {status.message && (
        <p role="alert">
          {status.uncertain ? 'Confirmation unavailable. ' : ''}
          {status.message}
        </p>
      )}
    </ReviewDialog>
  );
}

function SelectedReview({ id, settled }: { id: string; settled: (row: Review) => void }) {
  const { session, account } = useAuth(),
    readOnly = useContext(ReviewContext);
  const [choice, setChoice] = useState<Choice | null>(null);
  const detail = useAccessRead(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/audit/access-reviews/{id}', {
        params: { path: { id }, header: opsHeaders },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      return result.data.data;
    },
    [session, account?.id, id],
  );
  const row = detail.error || detail.data?.id !== id ? null : detail.data;
  return (
    <section className="rk-access-record" aria-label="Selected access review">
      <h3>Request details</h3>
      <ReadState query={detail} />
      {row && (
        <>
          <Facts
            rows={[
              ['Person', row.requester.name ?? row.requester.id],
              ['Requested access', row.kind === 'renewal' ? 'Access renewal' : 'New access'],
              [
                'Current access',
                row.effectiveAccess === 'superadmin'
                  ? 'Workspace superadmin'
                  : row.effectiveAccess === 'granted'
                    ? capability[row.scope]
                    : row.effectiveAccess === 'none'
                      ? 'No grant for this scope'
                      : 'Unavailable',
              ],
              ...(row.effectiveExpiresAt
                ? [['Current grant expires', dateLabel(row.effectiveExpiresAt)] as [string, string]]
                : []),
              ['Proposed access', capability[row.scope]],
              ['Permission scope', capability[row.scope]],
              ['Reason for request', row.requestReason],
              ['Review owner', row.reviewer.name ?? row.reviewer.id],
              ['Request ID', row.id],
              ['Decision', stateText[row.state]],
              [
                'Requested expiry',
                row.requestedExpiresAt ? dateLabel(row.requestedExpiresAt) : 'No scheduled expiry',
              ],
              ...(row.priorGrantId
                ? [
                    [
                      'Prior expiry',
                      row.priorExpiresAt ? dateLabel(row.priorExpiresAt) : 'No scheduled expiry',
                    ] as [string, string],
                  ]
                : []),
              ...(row.decision
                ? [
                    ['Decided by', row.decision.by.name ?? row.decision.by.id] as [string, string],
                    ['Recorded', dateLabel(row.decision.at)] as [string, string],
                    ['Decision reason', reasons[row.decision.reason]] as [string, string],
                    ['Review note', row.decision.note || 'No note recorded'] as [string, string],
                  ]
                : [['Review note', 'Awaiting a decision.'] as [string, string]]),
            ]}
          />
          {row.state === 'pending' &&
            (row.canDecide && !readOnly ? (
              <div className="rk-access-actions">
                <p>Decisions are recorded in the audit log.</p>
                <button type="button" onClick={() => setChoice('decline')}>
                  Decline request
                </button>
                <button type="button" onClick={() => setChoice('approve')}>
                  Approve access
                </button>
              </div>
            ) : (
              <p>Awaiting a decision from {row.reviewer.name ?? row.reviewer.id}.</p>
            ))}
          {choice && row.canDecide && row.state === 'pending' && (
            <DecisionForm
              key={row.id + choice}
              review={row}
              choice={choice}
              close={() => {
                setChoice(null);
                detail.retry();
              }}
              settled={(updated) => {
                setChoice(null);
                detail.setData(updated);
                settled(updated);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

export function AccessReviews({
  register,
}: {
  register: ReturnType<typeof useAccessReviewRegister>;
}) {
  const { session, account } = useAuth(),
    readOnly = useContext(ReviewContext);
  const [params, setParams] = useSearchParams();
  const [scope, setScope] = useState<Review['scope']>('export_payment_summaries');
  const [creating, setCreating] = useState(false),
    [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState('');
  const selected = params.get('review'),
    completed = params.get('tab') === 'completed';
  const options = useAccessRead(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/audit/access-options', {
        params: { header: opsHeaders },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      return result.data.data;
    },
    [session, account?.id],
  );
  const base = options.error ? null : options.data;
  const chosen = base?.routePermissions?.find((p) => p.scope === scope);
  const current = base && (scope === base.scope ? base : chosen ? { ...base, ...chosen } : null);
  // Route scopes report effective access. Only delegated permissions need renewal.
  const throughRole = base?.currentAccess === 'superadmin' && current?.currentAccess !== 'none';
  function select(review: string | null, isComplete = completed) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('view', 'access-reviews');
      if (review) next.set('review', review);
      else next.delete('review');
      if (isComplete) next.set('tab', 'completed');
      else next.delete('tab');
      return next;
    });
  }
  function saved(row: Review) {
    setCreating(false);
    register.setData((value) => (value ? [row, ...value.filter((r) => r.id !== row.id)] : value));
    register.retry();
    options.retry();
    setSearch('');
    select(row.id, row.state !== 'pending');
  }
  const text = search.trim().toLowerCase();
  const rows = register.error
    ? null
    : register.data?.filter(
        (r) =>
          (completed ? r.state !== 'pending' : r.state === 'pending') &&
          [
            r.id,
            r.requester.name,
            r.reviewer.name,
            r.requestReason,
            capability[r.scope],
            r.kind,
          ].some((v) => v?.toLowerCase().includes(text)),
      );
  async function download() {
    if (
      exporting ||
      current?.scope !== 'export_payment_summaries' ||
      current.currentAccess === 'none'
    )
      return;
    setExporting(true);
    setExportError('');
    try {
      const result = await session.client.GET('/v1/ops/payments/summary-export', {
        params: { header: opsHeaders },
      });
      if (result.error) throw Error(result.error.error.message);
      const { csv, fromDate, toDate } = result.data.data;
      const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = 'payment-summaries-' + fromDate + '-' + toDate + '.csv';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Export unavailable.');
      options.retry();
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="rk-access-reviews">
      <div className="rk-access-toolbar">
        <Pills
          items={['Pending', 'Completed'] as const}
          selected={completed ? 'Completed' : 'Pending'}
          onSelect={(v) => select(null, v === 'Completed')}
          label="Review status"
        />
        <label className="rk-roster-search">
          <OpsArtwork workspace="home" name="roster-search" />
          <input
            type="search"
            aria-label="Find an access review"
            placeholder="Find a request or person"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {search && <button onClick={() => setSearch('')}>Clear search</button>}
      </div>
      <ReadState query={register} />
      {rows && (
        <div className="rk-access-columns">
          <section
            className="rk-access-queue"
            aria-label={completed ? 'Completed reviews' : 'Pending reviews'}
          >
            {rows.map((row) => (
              <button
                key={row.id}
                className="rk-record"
                aria-label={'Open review ' + row.id}
                aria-pressed={selected === row.id}
                onClick={() => select(row.id)}
              >
                <span>
                  {row.id} · {stateText[row.state]}
                </span>
                <b>{row.requester.name ?? row.requester.id}</b>
                <span>
                  {capability[row.scope]} · {row.requestReason}
                </span>
              </button>
            ))}
            {!rows.length && (
              <p>
                {text
                  ? 'No reviews match your search.'
                  : completed
                    ? 'No completed reviews.'
                    : 'No pending reviews.'}
              </p>
            )}
          </section>
          {selected ? (
            <SelectedReview key={selected} id={selected} settled={saved} />
          ) : (
            <p>Select a request to review its scope and decision.</p>
          )}
        </div>
      )}
      <section className="rk-access-self" aria-label="Your staff permissions">
        <label>
          Staff permission
          <select
            value={scope}
            disabled={creating && !throughRole}
            onChange={(e) => {
              setScope(e.target.value as Review['scope']);
              setExportError('');
            }}
          >
            {Object.entries(capability).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <ReadState query={options} />
        {current && (
          <>
            <h3>{capability[current.scope]}</h3>
            {current.scope === 'publish_routes' && !throughRole && (
              <p>For Lead or Chief Routekeepers reviewing another staff member’s route draft.</p>
            )}
            <p>
              {throughRole
                ? 'Available through your workspace superadmin role.'
                : current.currentAccess === 'granted'
                  ? current.expiresAt
                    ? 'Access until ' + dateLabel(current.expiresAt)
                    : 'Access without a scheduled expiry.'
                  : 'You have no active grant for this scope.'}
            </p>
            {!readOnly && !throughRole && (
              <button onClick={() => setCreating(true)}>
                {current.currentAccess === 'granted' ? 'Renew access' : 'Request access'}
              </button>
            )}
            {current.scope === 'export_payment_summaries' && current.currentAccess !== 'none' && (
              <button disabled={exporting} onClick={() => void download()}>
                {exporting ? 'Preparing CSV…' : 'Export payment summaries'}
              </button>
            )}
            {exportError && <p role="alert">{exportError}</p>}
          </>
        )}
      </section>
      {creating && current && !throughRole && (
        <RequestForm options={current} close={() => setCreating(false)} saved={saved} />
      )}
    </div>
  );
}
