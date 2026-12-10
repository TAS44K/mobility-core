import { useRef, useState } from 'react';
import { collectPages } from '../api/read-pages';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { ReviewDialog } from '../components/ReviewDialog';
import { ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';
import './support-case.css';

type Schedule = components['schemas']['OpsReportSchedule'];
type Frequency = Schedule['frequency'];
type Stage =
  | 'create'
  | 'frequency'
  | 'recipients'
  | 'review'
  | 'receipt'
  | 'invalid'
  | 'failed'
  | 'discard'
  | 'addRecipient'
  | 'removeRecipient';
type Person = Schedule['recipients'][number];

export const frequencyLabel: Record<Frequency, string> = {
  daily: 'Daily',
  weekly: 'Weekly · Monday',
  monthly: 'Monthly · 1st day',
};
const suggestedTime: Record<Frequency, string> = {
  daily: '08:30',
  weekly: '06:00',
  monthly: '07:00',
};
const titles: Record<Stage, string> = {
  create: 'Create report schedule',
  frequency: 'Delivery frequency',
  recipients: 'Manage recipients',
  review: 'Review schedule changes',
  receipt: 'Schedule created',
  invalid: 'Complete the schedule details',
  failed: 'Schedule could not be saved',
  discard: 'Discard schedule changes?',
  addRecipient: 'Add report recipient',
  removeRecipient: 'Remove this recipient?',
};

export function CreateReportSchedule({
  close,
  saved,
  view,
}: {
  close: () => void;
  saved: () => void;
  view: (id: string) => void;
}) {
  const { session } = useAuth();
  const [stage, go] = useState<Stage>('create');
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState<Frequency>('weekly');
  const [draftFrequency, setDraftFrequency] = useState<Frequency>('weekly');
  const [time, setTime] = useState(suggestedTime.weekly);
  const [recipients, setRecipients] = useState<Person[]>([]);
  const [draftRecipients, setDraftRecipients] = useState<Person[]>([]);
  const [selectedPerson, selectPerson] = useState<Person | null>(null);
  const [search, setSearch] = useState('');
  const [receipt, setReceipt] = useState<Schedule | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const requestId = useRef<string | null>(null);
  const directory = useQuery(
    (signal) =>
      collectPages<Person>(async (cursor) => {
        const result = await session.client.GET('/v1/ops/reports/schedule-recipients', {
          params: { header: opsHeaders, query: { limit: 100, cursor } },
          signal,
        });
        if (result.error) throw Error(result.error.error.message);
        return result.data;
      }),
    [session],
    stage === 'addRecipient',
  );
  const matches = directory.data?.filter((person) =>
    (person.name ?? person.id).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  const validName = !!name.trim();
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

  async function save() {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    requestId.current ??= crypto.randomUUID();
    try {
      const result = await session.client.POST('/v1/ops/reports/schedules', {
        params: { header: { ...opsHeaders, 'Idempotency-Key': requestId.current } },
        body: {
          name: name.trim(),
          report: 'network_performance',
          frequency,
          localTime: time,
          timezone: 'Africa/Accra',
          format: 'csv',
          recipientIds: recipients.map((person) => person.id).sort(),
        },
      });
      if (result.error) throw Error(result.error.error.message);
      setReceipt(result.data.data);
      saved();
      go('receipt');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The save could not be confirmed.');
      go('failed');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function cancelEditor() {
    if (name.trim() || time !== suggestedTime.weekly || frequency !== 'weekly' || recipients.length)
      go('discard');
    else close();
  }
  function leave() {
    if (writing.current) return;
    if (stage === 'receipt') close();
    else if (stage === 'create' || stage === 'review' || stage === 'invalid') cancelEditor();
    else if (stage === 'addRecipient' || stage === 'removeRecipient') go('recipients');
    else go('create');
  }
  function pickFrequency() {
    setDraftFrequency(frequency);
    go('frequency');
  }
  function pickRecipients() {
    setDraftRecipients([...recipients]);
    selectPerson(null);
    go('recipients');
  }
  const secondary = (text: string, action: () => void) => (
    <button type="button" disabled={busy} onClick={action}>
      {text}
    </button>
  );
  const primary = (text: string, action: () => void, disabled = false) => (
    <button type="button" className="support-primary" disabled={busy || disabled} onClick={action}>
      {text}
    </button>
  );
  const actions = {
    create: (
      <>
        {secondary('Cancel', cancelEditor)}
        {primary('Review new schedule', () =>
          go(validName && validTime && recipients.length > 0 ? 'review' : 'invalid'),
        )}
      </>
    ),
    frequency: (
      <>
        {secondary('Cancel', leave)}
        {primary('Apply frequency', () => {
          if (frequency !== draftFrequency) setTime(suggestedTime[draftFrequency]);
          setFrequency(draftFrequency);
          go('create');
        })}
      </>
    ),
    recipients: (
      <>
        {secondary('Cancel', () => go('create'))}
        {primary('Save recipients', () => {
          setRecipients(draftRecipients);
          go('create');
        })}
      </>
    ),
    addRecipient: (
      <>
        {secondary('Cancel', leave)}
        {primary(
          'Add recipient',
          () => {
            if (selectedPerson && !draftRecipients.some((p) => p.id === selectedPerson.id))
              setDraftRecipients([...draftRecipients, selectedPerson]);
            selectPerson(null);
            go('recipients');
          },
          directory.loading ||
            !!directory.error ||
            !selectedPerson ||
            !directory.data?.some((p) => p.id === selectedPerson.id) ||
            draftRecipients.some((p) => p.id === selectedPerson?.id),
        )}
      </>
    ),
    removeRecipient: (
      <>
        {secondary('Cancel', leave)}
        {primary(
          'Remove recipient',
          () => {
            setDraftRecipients(draftRecipients.filter((p) => p.id !== selectedPerson?.id));
            selectPerson(null);
            go('recipients');
          },
          !selectedPerson,
        )}
      </>
    ),
    discard: (
      <>
        {secondary('Keep editing', () => go('create'))}
        {primary('Discard changes', close)}
      </>
    ),
    invalid: (
      <>
        {secondary('Cancel', cancelEditor)}
        {primary('Edit schedule', () => go('create'))}
      </>
    ),
    review: (
      <>
        {secondary('Edit schedule', () => go('create'))}
        {primary(busy ? 'Saving…' : 'Save schedule', save)}
      </>
    ),
    failed: (
      <>
        {secondary('Keep editing', leave)}
        {primary('Try saving again', () => go('review'))}
      </>
    ),
    receipt: (
      <>
        {secondary('Close', close)}
        {primary('View new schedule', () => receipt && view(receipt.id), !receipt)}
      </>
    ),
  };

  return (
    <div className="rk-report-schedule-dialog" data-view={stage}>
      <ReviewDialog
        title={titles[stage]}
        subtitle={
          stage === 'receipt'
            ? (receipt?.name ?? '')
            : stage === 'create'
              ? 'Network performance'
              : name.trim() || 'Network performance'
        }
        busy={busy}
        close={leave}
        footer={actions[stage]}
      >
        {stage === 'create' && (
          <>
            <section>
              <label>
                Schedule name
                <input
                  placeholder="Enter schedule name"
                  autoComplete="off"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <small>Required</small>
            </section>
            <section>
              <h3>Frequency</h3>
              <p>{frequencyLabel[frequency]}</p>
              <small>Recurring delivery</small>
            </section>
            <section>
              <label>
                Delivery time
                <input
                  type="time"
                  required
                  step={60}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
              <small>Africa/Accra</small>
            </section>
            <section>
              <h3>Recipients</h3>
              <p>{recipients.length} selected</p>
              <small>Authorised reporting users</small>
            </section>
            {secondary('Choose frequency', pickFrequency)}
            {secondary('Choose recipients', pickRecipients)}
          </>
        )}
        {stage === 'frequency' && (
          <>
            <section aria-live="polite">
              <h3>Selected frequency</h3>
              <p>{frequencyLabel[draftFrequency]}</p>
              <small>Future recurring deliveries</small>
            </section>
            <fieldset aria-label="Delivery frequency">
              {(Object.keys(frequencyLabel) as Frequency[]).map((item) => (
                <label className="rk-report-choice" key={item}>
                  <input
                    type="radio"
                    name="report-frequency"
                    checked={draftFrequency === item}
                    onChange={() => setDraftFrequency(item)}
                  />
                  {frequencyLabel[item]} · {suggestedTime[item]} GMT
                </label>
              ))}
            </fieldset>
          </>
        )}
        {stage === 'recipients' && (
          <>
            <section>
              <h3>Selected recipients</h3>
              <p>{draftRecipients.length} selected</p>
              {draftRecipients.length > 0 && (
                <ul>
                  {draftRecipients.map((person) => (
                    <li key={person.id}>{person.name ?? person.id}</li>
                  ))}
                </ul>
              )}
            </section>
            <button
              type="button"
              disabled={draftRecipients.length >= 100}
              onClick={() => {
                selectPerson(null);
                setSearch('');
                go('addRecipient');
              }}
            >
              Add recipient
            </button>
            <button
              type="button"
              disabled={!draftRecipients.length}
              onClick={() => {
                selectPerson(draftRecipients.length === 1 ? draftRecipients[0] : null);
                go('removeRecipient');
              }}
            >
              Remove recipient
            </button>
            <p>Recipient access is checked when the schedule runs.</p>
            {draftRecipients.length >= 100 && (
              <p>100 recipients selected. Remove one to select another.</p>
            )}
          </>
        )}
        {stage === 'addRecipient' && (
          <>
            <section>
              <label>
                Find a recipient
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    selectPerson(null);
                  }}
                />
              </label>
            </section>
            <section aria-live="polite">
              <h3>Access</h3>
              <p>
                {directory.error
                  ? 'Unavailable'
                  : selectedPerson && directory.data?.some((p) => p.id === selectedPerson.id)
                    ? 'Authorised for network performance reports'
                    : 'Select a recipient to check access.'}
              </p>
              <small>Access is checked again when the schedule runs.</small>
            </section>
            <ReadState
              query={directory}
              empty={directory.data?.length === 0 ? 'No authorised reporting users.' : undefined}
            />
            {!!directory.data?.length && !directory.error && !matches?.length && (
              <p>No matching recipients.</p>
            )}
            {!directory.error &&
              matches?.map((person) => {
                const alreadySelected = draftRecipients.some((entry) => entry.id === person.id);
                return (
                  <label key={person.id} className="rk-report-choice">
                    <input
                      type="radio"
                      name="recipient"
                      disabled={alreadySelected}
                      checked={selectedPerson?.id === person.id}
                      onChange={() => selectPerson(person)}
                    />
                    {person.name ?? person.id}
                    {alreadySelected && ' · Already selected'}
                  </label>
                );
              })}
          </>
        )}
        {stage === 'removeRecipient' && (
          <section>
            <h3>Choose the recipient to remove</h3>
            {draftRecipients.map((person) => (
              <label className="rk-report-choice" key={person.id}>
                <input
                  type="radio"
                  name="remove-recipient"
                  checked={selectedPerson?.id === person.id}
                  onChange={() => selectPerson(person)}
                />
                {person.name ?? person.id}
              </label>
            ))}
            <p>This change applies when you save the schedule.</p>
          </section>
        )}
        {stage === 'discard' && (
          <section>
            <h3>Your unsaved edits will be discarded.</h3>
            <p>Keep editing to return to your draft.</p>
          </section>
        )}
        {(stage === 'review' || stage === 'receipt') && (
          <>
            {stage === 'receipt' && <strong>Your report schedule has been created.</strong>}
            <section>
              <h3>Frequency</h3>
              <p>{frequencyLabel[receipt?.frequency ?? frequency]}</p>
              {stage === 'review' && <small>Next recurring delivery</small>}
            </section>
            <section>
              <h3>Delivery time</h3>
              <p>{receipt?.localTime ?? time} GMT</p>
              {stage === 'review' && <small>Africa/Accra</small>}
            </section>
            <section>
              <h3>{stage === 'receipt' ? 'Recipients' : 'Format'}</h3>
              <p>{stage === 'receipt' ? receipt?.recipients.length : 'CSV'}</p>
              {stage === 'review' && <p>{recipients.length} selected</p>}
            </section>
            <p>These settings apply to future runs.</p>
          </>
        )}
        {stage === 'invalid' && (
          <section>
            <h3>Required details</h3>
            <ul>
              {!validName && <li>Enter a schedule name.</li>}
              {!validTime && <li>Choose a valid delivery time.</li>}
              {!recipients.length && <li>Choose at least one authorised recipient.</li>}
            </ul>
            <p>Your other changes have been kept.</p>
          </section>
        )}
        {stage === 'failed' && (
          <section role="alert">
            <h3>The save could not be confirmed</h3>
            <p>{error}</p>
            <p>Your draft is still available.</p>
          </section>
        )}
      </ReviewDialog>
    </div>
  );
}
