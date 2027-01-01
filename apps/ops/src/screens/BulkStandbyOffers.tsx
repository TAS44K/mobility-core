import { Button } from '@fluentui/react-components';
import { useEffect, useRef, useState } from 'react';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { ActionDialog } from '../components/ActionDialog';
import { ErrorState } from '../components/Page';
import { ReasonField } from '../components/ReasonField';
import {
  canPrepareOffer,
  isExpiredOffer,
  estimateOffers,
  packagePrice,
  sendStandbyOffer,
  nextTravelDay,
  futureDate,
  offerExpiry,
  offerAmounts,
  offerFailure,
  amountIssue,
  weekdays,
  planLabel,
  suggestedCoverageEnd,
  type StandbyApplication,
} from './standby-offers';
import { useStandbyPricing } from './useStandbyPricing';
import { OfferCoverageNotice } from './OfferCoverageNotice';

type Terms = { price: string | null; outbound: string; return: string };
type Attempt = { key: string; body: components['schemas']['StandbyOfferInput'] };
type Result = { state: 'sent' | 'refused' | 'unknown'; message: string };

/** A reviewed set of independent offers, never one price blindly applied to a route. */
export function BulkStandbyOffers({
  applications,
  open,
  onClose,
  onCompleted,
  onDiscard,
}: {
  applications: StandbyApplication[];
  open: boolean;
  onClose: () => void;
  onCompleted: (sentCount: number) => void;
  onDiscard: () => void;
}) {
  const { session } = useAuth();
  const owner = useRef(session);
  const ownerId = useRef(session.account?.id);
  const currentSession = useRef(session);
  currentSession.current = session;
  const attempts = useRef(new Map<string, Attempt>());
  const sent = useRef(new Set<string>());
  const uncertain = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [terms, setTerms] = useState<Record<string, Terms>>(() =>
    Object.fromEntries(applications.map((a) => [a.id, { price: '', outbound: '', return: '' }])),
  );
  // The earliest day any selected rider travels; each rider's own rides are
  // still counted from their own days.
  const firstStart = nextTravelDay([...new Set(applications.flatMap((a) => a.travelDays))]);
  const [start, setStart] = useState(firstStart);
  const [end, setEnd] = useState(() =>
    suggestedCoverageEnd(firstStart, applications[0]?.selection.plan ?? 'monthly'),
  );
  const mixedPlans = new Set(applications.map((a) => a.selection.plan)).size > 1;
  const [days, setDays] = useState(2);
  const [reason, setReason] = useState('');
  const [reviewedTotals, setReviewedTotals] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const pricing = useStandbyPricing(applications[0]?.selection.routeId);
  const estimates = Object.fromEntries(
    applications.map((a) => [
      a.id,
      pricing.data ? estimateOffers(a, pricing.data, start, end) : [],
    ]),
  );
  // A pricing refresh can change an automatic total without any field edit.
  // Frozen attempts keep their original amounts, even if a refresh fails.
  const totals = applications
    .map(({ id }) =>
      terms[id]!.price === null
        ? packagePrice(null, estimates[id]!, attempts.current.get(id)?.body)
        : '',
    )
    .join('|');
  const reviewed = reviewedTotals === totals;
  const setReviewed = (checked: boolean) => setReviewedTotals(checked ? totals : null);
  const started = attempts.current.size > 0 || sent.current.size > 0;
  const hasEdits =
    start !== firstStart ||
    end !== suggestedCoverageEnd(firstStart, applications[0]?.selection.plan ?? 'monthly') ||
    days !== 2 ||
    reason ||
    reviewed ||
    Object.values(terms).some((t) => t.price !== '' || t.outbound || t.return);
  useEffect(() => {
    if (!started) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [started]);
  const update = <K extends keyof Terms>(id: string, field: K, value: Terms[K]) => {
    setReviewed(false);
    setTerms((old) => ({ ...old, [id]: { ...old[id]!, [field]: value } }));
  };
  const needsPricing = applications.some(
    (a) => !sent.current.has(a.id) && !attempts.current.has(a.id),
  );
  const amountErrors = Object.fromEntries(
    applications.map(({ id }) => {
      const t = terms[id]!;
      const es = estimates[id]!;
      return [
        id,
        sent.current.has(id) || attempts.current.has(id)
          ? ''
          : amountIssue(es, packagePrice(t.price, es), t.outbound, t.return),
      ];
    }),
  );
  const unavailable = applications.some(
    (a) =>
      !sent.current.has(a.id) &&
      !attempts.current.has(a.id) &&
      (!!amountErrors[a.id] ||
        !canPrepareOffer(a) ||
        estimates[a.id]!.length !== 2 ||
        estimates[a.id]!.some((e) => !e.fare || !e.schedule || e.rides === 0)),
  );

  return (
    <ActionDialog
      presentation="offer"
      open={open}
      wide
      title={`Review ${applications.length} subscription offers`}
      description="Each rider receives their own immutable offer. Review stops, days, price and credits separately. Sending an offer does not reserve bus seats. A partial failure does not undo offers already sent."
      confirmLabel={started ? 'Retry unsent offers' : 'Send reviewed offers'}
      confirmDisabled={
        !reviewed ||
        !reason.trim() ||
        (needsPricing && (pricing.loading || !!pricing.error)) ||
        unavailable ||
        mixedPlans
      }
      onClose={started ? onClose : onDiscard}
      onConfirm={async () => {
        if (owner.current !== currentSession.current || ownerId.current !== session.account?.id)
          throw new Error('Account changed. Reopen standby.');
        // Validate the whole batch before the first write. Freeze every payload and
        // key before sending, including rows not yet attempted when a send stops.
        const prepared = new Map(attempts.current);
        for (const a of applications) {
          if (sent.current.has(a.id) || prepared.has(a.id)) continue;
          const t = terms[a.id]!;
          const es = estimates[a.id]!;
          const { price, credits } = offerAmounts(
            es,
            packagePrice(t.price, es),
            t.outbound,
            t.return,
          );
          const expiresAt = offerExpiry(start, days);
          if (!expiresAt || end <= start)
            throw new Error('Choose today or a future start with time to pay.');
          prepared.set(a.id, {
            key: crypto.randomUUID(),
            body: {
              coverageStart: start,
              coverageEnd: end,
              expiresAt,
              price,
              credits,
              reason: reason.trim(),
            },
          });
        }
        attempts.current = prepared;
        setSending(true);
        try {
          for (const a of applications) {
            if (sent.current.has(a.id)) continue;
            if (
              !mounted.current ||
              owner.current !== currentSession.current ||
              ownerId.current !== session.account?.id
            )
              break;
            const attempt = attempts.current.get(a.id)!;
            try {
              const response = await sendStandbyOffer(session, a, attempt);
              if (response.error) {
                const status = response.response?.status ?? 0;
                if (status >= 400 && status < 500) {
                  // A refusal now does not prove a previous unanswered send
                  // failed. Retain its receipt key through auth/rate limits.
                  const transient = status === 401 || status === 403 || status === 429;
                  if (!transient && !uncertain.current.has(a.id)) attempts.current.delete(a.id);
                  setResults((old) => ({
                    ...old,
                    [a.id]: {
                      state: uncertain.current.has(a.id) ? 'unknown' : 'refused',
                      message: offerFailure(response.error.error),
                    },
                  }));
                  if (transient || uncertain.current.has(a.id)) break;
                  continue;
                }
                throw new Error(offerFailure(response.error.error));
              }
              sent.current.add(a.id);
              uncertain.current.delete(a.id);
              setResults((old) => ({ ...old, [a.id]: { state: 'sent', message: 'Offer sent' } }));
            } catch (error) {
              uncertain.current.add(a.id);
              setResults((old) => ({
                ...old,
                [a.id]: {
                  state: 'unknown',
                  message:
                    error instanceof Error
                      ? error.message
                      : 'No response. Retry with the saved terms.',
                },
              }));
              break;
            }
          }
          if (sent.current.size !== applications.length)
            throw new Error(
              `${sent.current.size} of ${applications.length} offers sent. Review the remaining rows. Retry keeps saved terms and never repeats successful offers.`,
            );
          onCompleted(sent.current.size);
        } finally {
          setSending(false);
        }
      }}
    >
      {mixedPlans && (
        <p role="alert">Select riders with the same plan duration to send offers together.</p>
      )}
      <p>
        <strong>{applications[0]?.routeName}</strong>. Amounts entered in GHS are sent as whole
        pesewas.
      </p>
      <div className="filter-bar">
        <label>
          Coverage start
          <input
            type="date"
            min={futureDate(0)}
            value={start}
            disabled={started || sending}
            onChange={(e) => {
              setStart(e.target.value);
              setReviewed(false);
            }}
          />
        </label>
        <label>
          Coverage end (exclusive)
          <input
            type="date"
            value={end}
            disabled={started || sending}
            onChange={(e) => {
              setEnd(e.target.value);
              setReviewed(false);
            }}
          />
        </label>
        <label>
          Offer duration
          <select
            value={days}
            disabled={started || sending}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setReviewed(false);
            }}
          >
            <option value={1}>1 day</option>
            <option value={2}>2 days</option>
            <option value={3}>3 days</option>
          </select>
        </label>
      </div>
      {start === futureDate(0) && (
        <p>Same-day offers must be paid before the first included trip leaves.</p>
      )}
      {pricing.error && <ErrorState message={pricing.error} retry={pricing.retry} />}
      {applications.map((a) => {
        const es = estimates[a.id]!;
        const locked = sending || attempts.current.has(a.id) || sent.current.has(a.id);
        const price = packagePrice(terms[a.id]!.price, es, attempts.current.get(a.id)?.body);
        return (
          <section className="bulk-offer-row" key={a.id} aria-label={`Offer for ${a.riderName}`}>
            <h3>{a.riderName}</h3>
            {isExpiredOffer(a) && (
              <p>Replacing an expired offer. The rider must accept the new terms.</p>
            )}
            <p>
              {planLabel(a.selection.plan)} ·{' '}
              {a.travelDays.map((d) => weekdays[d - 1]).join(', ') ||
                'Ask the rider to submit a new request with travel days.'}
            </p>
            {es.map((e) => (
              <p key={e.direction}>
                {e.direction}: {e.fare?.journey?.pickup ?? 'Unpriced pickup'} →{' '}
                {e.fare?.journey?.dropoff ?? 'drop-off'} ·{' '}
                {e.schedule?.localDeparture ?? 'schedule unavailable'} ·{' '}
                {e.scheduleCoversPeriod ? `${e.rides} rides` : 'Coverage incomplete'}
              </p>
            ))}
            {!locked && canPrepareOffer(a) && (
              <OfferCoverageNotice
                navigation={started || sending ? 'preserve-batch' : hasEdits ? 'confirm' : 'direct'}
                estimates={es}
                start={start}
                end={end}
                routeId={a.selection.routeId}
                travelDays={a.travelDays}
              />
            )}
            {!es.length || es.some((e) => !e.fare || !e.rides) ? (
              es.some((e) => !e.fare) && (
                <p>Publish valid fares for these journeys before sending.</p>
              )
            ) : (
              <Button
                disabled={locked}
                type="button"
                aria-pressed={terms[a.id]!.price === null}
                onClick={() => update(a.id, 'price', null)}
              >
                Use fare-based total for {a.riderName}
              </Button>
            )}
            <div className="filter-bar">
              {(['price', 'outbound', 'return'] as const).map((field) => (
                <label key={field}>
                  {field === 'price' ? 'Package price (GHS)' : `Unused ${field} credit (GHS)`}
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    disabled={locked}
                    value={field === 'price' ? price : terms[a.id]![field]}
                    onChange={(e) => update(a.id, field, e.target.value)}
                  />
                </label>
              ))}
            </div>
            {amountErrors[a.id] && (
              <p role="alert" className="rk-coverage-notice">
                {a.riderName} · {amountErrors[a.id]}
              </p>
            )}
            {results[a.id] && (
              <p role="status">
                {results[a.id]!.state}: {results[a.id]!.message}
              </p>
            )}
          </section>
        );
      })}
      <ReasonField
        value={reason}
        disabled={started || sending}
        onChange={(v) => {
          setReason(v);
          setReviewed(false);
        }}
      />
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={reviewed}
          disabled={sending}
          onChange={(e) => setReviewed(e.target.checked)}
        />
        I reviewed each rider’s journeys, dates, price and credit values.
      </label>
      {started && (
        <p>
          Shared dates and reason are locked. Sent offers are final. Keep this page open until
          uncertain outcomes are resolved; you can close and resume this dialog.
        </p>
      )}
      {started &&
        !sending &&
        uncertain.current.size === 0 &&
        sent.current.size < applications.length && (
          <Button onClick={() => onCompleted(sent.current.size)}>
            Finish batch with {sent.current.size} sent; leave remaining requests unchanged
          </Button>
        )}
    </ActionDialog>
  );
}
