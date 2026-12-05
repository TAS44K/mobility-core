import { useContext, useEffect, useRef, useState } from 'react';
import { OpsAppearance } from '../components/OpsArtwork';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import type { components } from '../generated/api';
import './support-case.css';
import './report-delivery-retry.css';

type Run = components['schemas']['OpsReportRunDetail'];
type Target = components['schemas']['OpsReportRetryInput'] & { name: string };
type Review = { key: string; targets: Target[] };
type Stage = 'confirm' | 'submitting' | 'recorded' | 'uncertain' | 'changed';

function eligibleTargets(run: Run): Target[] {
  return run.recipients.flatMap((person) => {
    const last = person.attempts?.[0];
    return person.retryAvailable &&
      person.currentEligibility === 'eligible' &&
      person.deliveryStatus === 'failed' &&
      last?.status === 'failed'
      ? [{ recipientId: person.id, previousAttemptId: last.id, name: person.name || person.id }]
      : [];
  });
}

export function ReportDeliveryRetry({
  run,
  received,
  refresh,
}: {
  run: Run;
  received: (updated: Run) => void;
  refresh: () => void;
}) {
  const { session } = useAuth();
  const appearance = useContext(OpsAppearance);
  const [review, setReview] = useState<Review | null>(null);
  const [stage, setStage] = useState<Stage>('confirm');
  const [message, setMessage] = useState('');
  const active = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const targets = eligibleTargets(run);
  const busy = stage === 'submitting';
  useEffect(() => () => active.current?.abort(), [session, run.id]);
  useEffect(() => {
    if (!review) return;
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, [review]);

  function open() {
    if (!targets.length || active.current) return;
    setMessage('');
    setStage('confirm');
    setReview({ key: crypto.randomUUID(), targets });
  }
  function close() {
    if (!active.current) setReview(null);
  }
  async function confirm() {
    if (!review || active.current || (stage !== 'confirm' && stage !== 'uncertain')) return;
    const controller = new AbortController();
    active.current = controller;
    setMessage('');
    setStage('submitting');
    try {
      const result = await session.client.POST('/v1/ops/reports/runs/{id}/retry-deliveries', {
        params: { path: { id: run.id }, header: { ...opsHeaders, 'Idempotency-Key': review.key } },
        body: {
          recipients: review.targets.map(({ recipientId, previousAttemptId }) => ({
            recipientId,
            previousAttemptId,
          })),
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.error) {
        if (
          result.response.status >= 400 &&
          result.response.status < 500 &&
          result.response.status !== 429
        ) {
          setMessage(result.error.error.message);
          setStage('changed');
          refresh();
          return;
        }
        throw Error(result.error.error.message);
      }
      const updated = result.data.data;
      if (
        updated.id !== run.id ||
        !review.targets.every((target) =>
          updated.recipients.some(
            (person) =>
              person.id === target.recipientId &&
              person.attempts?.some((attempt) => attempt.id === target.previousAttemptId) &&
              person.attempts[0]?.id !== target.previousAttemptId,
          ),
        )
      ) {
        throw Error('The retry receipt could not be verified.');
      }
      received(updated);
      setStage('recorded');
    } catch {
      if (!controller.signal.aborted) setStage('uncertain');
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  const headings: Record<Stage, string> = {
    confirm: 'Retry unsuccessful deliveries?',
    submitting: 'Submitting retry request',
    recorded: 'Retry request recorded',
    uncertain: 'Retry confirmation unavailable',
    changed: 'Review run again',
  };
  return (
    <>
      <button
        type="button"
        disabled={!targets.length || !!review}
        onClick={open}
        title={targets.length ? undefined : 'No recorded rejections are eligible for retry.'}
      >
        Retry failed deliveries
      </button>
      {review && (
        <dialog
          ref={dialog}
          className="support-case-dialog rk-report-retry"
          data-appearance={appearance}
          aria-labelledby="rk-report-retry-title"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <header>
            <div>
              <h2 id="rk-report-retry-title">{headings[stage]}</h2>
              <p>{run.scheduleName}</p>
            </div>
            <button type="button" aria-label="Close retry dialog" disabled={busy} onClick={close}>
              ×
            </button>
          </header>
          <section className="rk-report-retry-body" aria-live="polite">
            {stage === 'confirm' && (
              <p>Queue another attempt for the eligible recipients whose handoff was rejected.</p>
            )}
            {busy && <p>Waiting for the selected run’s retry receipt.</p>}
            {stage === 'recorded' && (
              <p>
                The run recorded a new attempt for each selected recipient. Review their handoff
                history for updated outcomes.
              </p>
            )}
            {stage === 'uncertain' && (
              <p>The retry receipt is unavailable. Check the same request again.</p>
            )}
            {stage === 'changed' && <p>{message}</p>}
            <ul aria-label="Selected recipients">
              {review.targets.map((person) => (
                <li key={person.recipientId}>{person.name}</li>
              ))}
            </ul>
          </section>
          <footer>
            <button type="button" onClick={close} disabled={busy}>
              {stage === 'confirm' ? 'Cancel' : 'Close'}
            </button>
            {(stage === 'confirm' || stage === 'uncertain' || busy) && (
              <button type="button" disabled={busy} onClick={() => void confirm()}>
                {stage === 'uncertain'
                  ? 'Check retry request'
                  : busy
                    ? 'Submitting…'
                    : 'Retry deliveries'}
              </button>
            )}
          </footer>
        </dialog>
      )}
    </>
  );
}
