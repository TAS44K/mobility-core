import { useEffect, useRef, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { CallRegular } from '@fluentui/react-icons';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { collectPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import { ReadState } from '../components/WorkspaceDirectory';
import { when } from '../components/Page';
import type { components } from '../generated/api';
import type { CaseRecord } from './SupportCaseEscalation';
import { SupportCaseDialog } from './SupportCaseDialog';
import {
  SupportCallOutcome,
  contactRoles,
  dialable,
  outcomes,
  type CallableContact,
} from './SupportCallOutcome';
import './support-calls.css';

type Call = components['schemas']['SupportCall'];
type Contact = components['schemas']['SupportCallContact'];
type Stage = 'picker' | 'history' | 'report' | null;

export function SupportCaseCalls({
  row,
  tab,
  refresh,
  reopen,
}: {
  row: CaseRecord;
  tab: string;
  refresh: () => void;
  reopen?: (returnOnCancel: () => void) => void;
}) {
  const { session, account } = useAuth();
  const [stage, setStage] = useState<Stage>(null);
  const [draft, setDraft] = useState<{ contact: CallableContact; version: string }>();
  const [repeat, setRepeat] = useState<Call>();
  const [saved, setSaved] = useState(false);
  const ownerCanCall = !row.closedAt && row.ownerActive && row.ownerId === account?.id;
  const subtitle = [row.reference, row.personName].filter(Boolean).join(' · ');
  const contacts = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/support-cases/{id}/call-contacts', {
        params: { path: { id: row.id }, header: opsHeaders },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data.data.contacts;
    },
    [session, row.id, row.editToken],
    stage === 'picker' && ownerCanCall,
  );
  const history = useQuery(
    (signal) =>
      collectPages<Call>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/support-cases/{id}/calls', {
          params: { path: { id: row.id }, header: opsHeaders, query: { limit: 200, cursor } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }),
    [session, row.id],
    stage === 'history',
  );
  const historyVersion = useRef(row.editToken);
  useEffect(() => {
    if (stage === 'history' && !history.loading && historyVersion.current !== row.editToken) {
      historyVersion.current = row.editToken;
      history.retry();
    }
  }, [stage, row.editToken, history.loading, history.retry]);
  const close = () => {
    setStage(null);
    setDraft(undefined);
    setRepeat(undefined);
    setSaved(false);
  };
  const historyPage = () => {
    setStage('history');
    setDraft(undefined);
    setRepeat(undefined);
  };
  const pickerPage = (call?: Call) => {
    setRepeat(call);
    setSaved(false);
    setStage('picker');
  };
  const showContact = (contact: CallableContact) => {
    setDraft({ contact, version: row.editToken });
    setStage('report');
  };
  const available = !contacts.error && !contacts.loading && contacts.data;
  const viewContacts = available
    ? available.filter(
        (c) => !repeat || (c.kind === repeat.participantKind && c.personId === repeat.personId),
      )
    : [];
  const rider = viewContacts.find((c) => c.kind === 'rider');
  const currentCall = (contact: Contact | undefined) => {
    const kind = contact?.kind ?? repeat?.participantKind ?? 'rider';
    const label =
      kind === 'driver' ? 'Call driver' : kind === 'liaison' ? 'Call liaison' : 'Call rider';
    if (!contact || !ownerCanCall || !dialable(contact))
      return (
        <button type="button" disabled>
          {label}
        </button>
      );
    return (
      <a
        className="support-call-link"
        href={'tel:' + contact.phone.replace(/[\s().-]/g, '')}
        onClick={() => showContact(contact)}
      >
        <CallRegular aria-hidden="true" /> {label}
      </a>
    );
  };
  const historyRows =
    !history.error && history.data && (history.data.length > 0 || !history.loading)
      ? history.data
      : null;
  return (
    <>
      <div className="rk-actions">
        {tab === 'Overview' && ownerCanCall && (
          <Button onClick={() => pickerPage()}>Call participant</Button>
        )}
        <Button
          onClick={() => {
            setSaved(false);
            historyPage();
          }}
        >
          Call log
        </Button>
      </div>
      {stage === 'history' && (
        <SupportCaseDialog
          title="Case call log"
          subtitle={subtitle}
          stage="call-history"
          close={close}
          footer={
            <>
              <button type="button" onClick={close}>
                Close
              </button>
              {row.closedAt && reopen ? (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    reopen(historyPage);
                  }}
                >
                  Reopen to call
                </button>
              ) : (
                <button type="button" disabled={!ownerCanCall} onClick={() => pickerPage()}>
                  Call participant
                </button>
              )}
            </>
          }
        >
          {row.closedAt ? (
            <p>This case is closed. It must be reopened before another call can be recorded.</p>
          ) : (
            !ownerCanCall && (
              <p>The current case owner can call a participant and record an outcome.</p>
            )
          )}
          <ReadState
            query={{ ...history, error: history.error ? 'Call history is unavailable.' : '' }}
          />
          {history.loading && history.data && <p role="status">Refreshing call history…</p>}
          {historyRows &&
            (historyRows.length ? (
              <>
                <p role="status">
                  {saved && 'Call outcome recorded. '}
                  {historyRows.length} recorded {historyRows.length === 1 ? 'call' : 'calls'}
                </p>
                <ol aria-label="Recorded calls" className="support-call-history">
                  {historyRows.map((c) => (
                    <li key={c.id}>
                      <section className="support-call-record">
                        <h3>
                          {outcomes[c.outcome]} · {c.personName ?? contactRoles[c.participantKind]}
                        </h3>
                        <p>
                          {contactRoles[c.participantKind]} · Staff report by{' '}
                          {c.recordedByName ?? c.recordedById} · Recorded {when(c.recordedAt)}
                        </p>
                        <p className="support-call-timing">
                          <span>
                            Call time · {c.occurredAt ? when(c.occurredAt) : 'Not recorded'}
                          </span>
                          {c.outcome === 'ended' && (
                            <span>
                              Duration ·{' '}
                              {c.durationSeconds === null
                                ? 'Not recorded'
                                : c.durationSeconds +
                                  (c.durationSeconds === 1 ? ' second' : ' seconds')}
                            </span>
                          )}
                        </p>
                        {ownerCanCall && (
                          <button type="button" onClick={() => pickerPage(c)}>
                            Call again
                          </button>
                        )}
                      </section>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <section>
                <h3>No calls recorded.</h3>
                <p>0 recorded calls for this case.</p>
              </section>
            ))}
        </SupportCaseDialog>
      )}
      {stage === 'picker' && (
        <SupportCaseDialog
          title="Choose a participant"
          subtitle={subtitle}
          stage="call-contacts"
          close={close}
          footer={
            <>
              <button type="button" onClick={historyPage}>
                Back to call log
              </button>
              {currentCall(repeat ? viewContacts[0] : rider)}
            </>
          }
        >
          {ownerCanCall ? (
            <>
              <ReadState
                query={{
                  ...contacts,
                  error: contacts.error ? 'Participant contact details are unavailable.' : '',
                }}
              />
              {contacts.loading && contacts.data && (
                <p role="status">Refreshing contact details…</p>
              )}
              {available && !viewContacts.length && (
                <section>
                  <h3>{repeat ? 'Contact no longer linked' : 'No linked contacts'}</h3>
                  <p>
                    {repeat
                      ? 'The participant from this call is unavailable for redial.'
                      : 'There are no participants linked to this case.'}
                  </p>
                </section>
              )}
              {viewContacts.map((c) => (
                <section key={c.kind}>
                  <h3>{contactRoles[c.kind]}</h3>
                  {c.unavailableReason === 'not_linked' ? (
                    <p>No case-linked {c.kind}.</p>
                  ) : (
                    <>
                      {c.name && <p>{c.name}</p>}
                      {dialable(c) ? (
                        <>
                          <p>{c.phone}</p>
                          <div className="support-call-actions">
                            {c.kind !== 'rider' && !repeat && currentCall(c)}
                            <button
                              type="button"
                              aria-label={'Record outcome for ' + c.kind}
                              onClick={() => showContact(c)}
                            >
                              Record outcome
                            </button>
                          </div>
                        </>
                      ) : (
                        <p>Phone number unavailable.</p>
                      )}
                    </>
                  )}
                </section>
              ))}
              {contacts.error && <p>Contact details are unavailable until the read succeeds.</p>}
            </>
          ) : (
            <p>This case must be open and assigned to you to call a participant.</p>
          )}
        </SupportCaseDialog>
      )}
      {stage === 'report' && draft && (
        <SupportCallOutcome
          caseId={row.id}
          subtitle={subtitle}
          contact={draft.contact}
          version={draft.version}
          close={historyPage}
          saved={() => {
            setSaved(true);
            historyPage();
            refresh();
          }}
          reload={() => {
            refresh();
            historyPage();
          }}
        />
      )}
    </>
  );
}
