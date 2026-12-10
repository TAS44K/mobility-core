import { useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import type { components } from '../generated/api';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';

type Contact = components['schemas']['SupportCallContact'];
type Call = components['schemas']['SupportCall'];
type Input = components['schemas']['SupportCallInput'];
export const outcomes: Record<Call['outcome'], string> = {
  ended: 'Call ended',
  no_answer: 'No answer',
  failed: 'Connection failed',
  cancelled: 'Cancelled before connection',
};
export type CallableContact = Contact & {
  kind: 'rider' | 'driver';
  phone: string;
  personId: string;
  contactToken: string;
};
export function dialable(contact: Contact): contact is CallableContact {
  if (
    contact.kind === 'liaison' ||
    !contact.personId ||
    !contact.phone ||
    !contact.contactToken ||
    contact.unavailableReason ||
    !contact.source
  )
    return false;
  return /^\+?[0-9]{6,15}$/.test(contact.phone.replace(/[\s().-]/g, ''));
}
export const contactRoles = { rider: 'Rider', driver: 'Driver', liaison: 'Case liaison' };

export function SupportCallOutcome({
  caseId,
  subtitle,
  contact,
  version,
  close,
  saved,
  reload,
}: {
  caseId: string;
  subtitle: string;
  contact: CallableContact;
  version: string;
  close: () => void;
  saved: () => void;
  reload: () => void;
}) {
  const { session } = useAuth();
  const [outcome, setOutcome] = useState<Call['outcome'] | ''>('');
  const [duration, setDuration] = useState('');
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [changed, setChanged] = useState(false);
  const saving = useRef(false);
  const key = useCaseCommandKey();
  const seconds = outcome === 'ended' && duration !== '' ? Number(duration) : null;
  const invalidDuration = seconds !== null && (!Number.isSafeInteger(seconds) || seconds < 0);
  const timestamp = time ? Date.parse(time + 'Z') : null;
  const invalidTime = timestamp !== null && (!Number.isFinite(timestamp) || timestamp > Date.now());
  const locked = busy || uncertain || changed;
  async function record() {
    if (saving.current || !outcome || invalidDuration || invalidTime || changed) return;
    const contactData = {
      participantKind: contact.kind,
      personId: contact.personId,
      contactToken: contact.contactToken,
      occurredAt: timestamp === null ? null : new Date(timestamp).toISOString(),
    };
    const body = (
      outcome === 'ended'
        ? { ...contactData, outcome, durationSeconds: seconds }
        : { ...contactData, outcome }
    ) satisfies Input;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const reply = await session.client.POST('/v1/ops/support-cases/{id}/calls', {
        params: {
          path: { id: caseId },
          header: {
            ...opsHeaders,
            'If-Match': version,
            'Idempotency-Key': key([caseId, version, body]),
          },
        },
        body,
      });
      if (reply.error) {
        setChanged([403, 409, 412].includes(reply.response.status));
        setUncertain(reply.response.status >= 500);
        setError(reply.error.error.message);
      } else {
        saved();
      }
    } catch {
      setUncertain(true);
      setError('The save could not be confirmed. Check your connection and retry the same report.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <SupportCaseDialog
      title="Record call outcome"
      subtitle={subtitle}
      stage="form"
      close={close}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={close} disabled={busy}>
            Back to call log
          </button>
          {changed ? (
            <button type="button" onClick={reload}>
              Reload case
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || !outcome || invalidDuration || invalidTime}
              onClick={() => void record()}
            >
              {uncertain ? 'Retry save' : 'Save outcome'}
            </button>
          )}
        </>
      }
    >
      <section>
        <h3>{contact.name ?? contactRoles[contact.kind]}</h3>
        <p>
          {contactRoles[contact.kind]} · {contact.phone}
        </p>
      </section>
      <p>Record the outcome you observed. Call time and duration are optional.</p>
      <label>
        Outcome
        <select
          value={outcome}
          disabled={locked}
          onChange={(e) => {
            setOutcome(e.target.value as Call['outcome'] | '');
            setError('');
          }}
        >
          <option value="">Choose an outcome</option>
          {Object.entries(outcomes).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {outcome === 'ended' && (
        <label>
          Call duration in seconds
          <input
            type="number"
            min="0"
            step="1"
            value={duration}
            disabled={locked}
            onChange={(e) => setDuration(e.target.value)}
          />
        </label>
      )}
      {invalidDuration && (
        <p role="alert">Enter a whole number of seconds, or leave the duration empty.</p>
      )}
      <label>
        Call time (Accra)
        <input
          type="datetime-local"
          value={time}
          disabled={locked}
          onChange={(e) => setTime(e.target.value)}
        />
      </label>
      {invalidTime && <p role="alert">Choose a call time in the past, or leave it empty.</p>}
      {error && <p role="alert">{error}</p>}
    </SupportCaseDialog>
  );
}
