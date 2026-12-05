import type { components } from '../generated/api';
import { deliveryTime } from './ReportRunFile';
import './report-delivery-attempts.css';

type Recipient = components['schemas']['OpsReportRunDetail']['recipients'][number];

export const deliveryStatusLabels: Record<Recipient['deliveryStatus'], string> = {
  queued: 'Queued',
  retrying: 'Retry pending',
  accepted: 'Accepted by provider',
  failed: 'Rejected by provider',
  cancelled: 'Cancelled',
  unknown: 'Outcome unknown',
  unavailable: 'Unavailable',
};

const reasons: Record<string, string> = {
  provider_unavailable: 'The provider could not confirm the handoff.',
  provider_rejected: 'The provider rejected this attempt.',
  report_access_changed: 'Authorization or the verified email address changed.',
  account_closed: 'The account was closed.',
};

export function ReportDeliveryAttempts({ recipients }: { recipients: Recipient[] }) {
  if (!recipients.length) return null;
  return (
    <section className="rk-report-attempts" aria-label="Recipient delivery history">
      <h3>Recipient delivery history</h3>
      {recipients.map((person) => (
        <details key={person.id}>
          <summary>
            <strong>{person.name || person.id}</strong>
            <span>{deliveryStatusLabels[person.deliveryStatus]}</span>
          </summary>
          {person.attempts?.length ? (
            <ol aria-label="Attempts, most recent first">
              {person.attempts.map((attempt) => (
                <li key={attempt.id}>
                  <strong>{deliveryStatusLabels[attempt.status]}</strong>
                  <p>
                    Queued <time dateTime={attempt.queuedAt}>{deliveryTime(attempt.queuedAt)}</time>
                  </p>
                  {attempt.firstAttemptAt && (
                    <p>
                      First handoff attempt{' '}
                      <time dateTime={attempt.firstAttemptAt}>
                        {deliveryTime(attempt.firstAttemptAt)}
                      </time>
                    </p>
                  )}
                  <p>Handoff attempts · {attempt.transportAttempts}</p>
                  {attempt.providerAcceptanceId && (
                    <p>Provider reference · {attempt.providerAcceptanceId}</p>
                  )}
                  {attempt.mailServerAcceptedAt && (
                    <p>
                      Receiving mail server accepted ·{' '}
                      <time dateTime={attempt.mailServerAcceptedAt}>
                        {deliveryTime(attempt.mailServerAcceptedAt)}
                      </time>
                    </p>
                  )}
                  {attempt.reason && (
                    <p>{reasons[attempt.reason] ?? 'Further outcome details are unavailable.'}</p>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p>Delivery evidence is unavailable for this recipient.</p>
          )}
        </details>
      ))}
    </section>
  );
}
