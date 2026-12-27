import { useSearchParams } from 'react-router-dom';
import { Button } from '@fluentui/react-components';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { useSearchText } from '../hooks/useSearchText';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import { SupportQueuePanel, type SupportQueueState } from './SupportQueueState';
import { OpsArtwork } from '../components/OpsArtwork';
import { SupportCaseIntake } from './SupportCaseIntake';
import { SupportReopenDecision } from './SupportReopenDecision';
import { SupportCaseReopen } from './SupportCaseReopen';
import { SupportCaseInspector } from './SupportCaseInspector';
import type { CaseRecord } from './SupportCaseEscalation';
import type { components } from '../generated/api';
import {
  DirectoryPanel,
  DirectoryMap,
  Metrics,
  Pills,
  Facts,
} from '../components/WorkspaceDirectory';
import { when } from '../components/Page';
type Incident = components['schemas']['OpsIncident'];
const caseFilters = [
  'All',
  'Open',
  'Awaiting reply',
  'Escalated',
  'My reviews',
  'Closed',
  'Reviews',
];
const owesReply = (row: CaseRecord) => row.nextReply === 'participant' || row.nextReply === 'staff';

function SupportMetrics({
  count,
  waiting,
  riders,
  unknown,
  escalated,
  pending,
}: {
  count?: number;
  waiting: number;
  riders: number;
  unknown: number;
  escalated?: number;
  pending: boolean;
}) {
  return (
    <Metrics
      workspace="support"
      items={[
        {
          label: 'Open cases',
          art: 'open-cases',
          value: count,
          note: pending
            ? 'Loading cases…'
            : count === undefined
              ? 'Queue unavailable'
              : count === 0
                ? 'No cases pending'
                : 'Open support and incident cases',
        },
        { label: 'First-response SLA', art: 'sla-met', note: 'Response target unavailable' },
        {
          label: 'Awaiting reply',
          art: 'awaiting-reply',
          value: count !== undefined && unknown === 0 ? waiting : undefined,
          note: pending
            ? 'Loading cases…'
            : count === undefined
              ? 'Queue unavailable'
              : unknown
                ? `${waiting} recorded · ${unknown} unknown`
                : waiting
                  ? `${riders} ${riders === 1 ? 'rider' : 'riders'} · ${waiting - riders} ${waiting - riders === 1 ? 'driver' : 'drivers'}`
                  : 'No replies due',
        },
        {
          label: 'Escalated',
          art: 'escalated',
          value: escalated,
          note:
            escalated === undefined
              ? 'Escalation records unavailable'
              : 'Awaiting supervisor review',
        },
      ]}
    />
  );
}
export function SupportBoard({
  query,
  review,
  navigation,
}: {
  query: {
    data: { incidents: Incident[] } | null;
    loading: boolean;
    error: string;
    retry: () => void;
  };
  review: (i: Incident) => void;
  navigation: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const latestParams = useRef(params);
  useLayoutEffect(() => {
    latestParams.current = params;
  }, [params]);
  function updateRoute(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(latestParams.current);
    change(next);
    latestParams.current = next;
    setParams(next, { replace: true });
  }
  const [q, setSearch] = useSearchText(params.get('search') ?? '', (value) => {
    updateRoute((next) => {
      if (value) next.set('search', value);
      else next.delete('search');
    });
  });
  const [ordinaryFilter, setOrdinaryFilter] = useState('All');
  const filter = params.get('caseFilter') === 'Awaiting reply' ? 'Awaiting reply' : ordinaryFilter;
  const id = params.get('case');
  const tabs = ['Overview', 'Timeline', 'Ownership', 'Conversation', 'Resolution'];
  const tab = tabs.find((item) => item === params.get('caseTab')) ?? 'Overview';
  function inspect(
    caseId: string | undefined,
    nextTab: string,
    clearSearch = false,
    nextFilter = filter,
  ) {
    setOrdinaryFilter(nextFilter === 'Awaiting reply' ? 'All' : nextFilter);
    updateRoute((next) => {
      if (caseId) next.set('case', caseId);
      else next.delete('case');
      if (nextTab === 'Overview') next.delete('caseTab');
      else next.set('caseTab', nextTab);
      if (clearSearch) next.delete('search');
      if (nextFilter === 'Awaiting reply') next.set('caseFilter', nextFilter);
      else next.delete('caseFilter');
    });
  }
  const [reopen, setReopen] = useState<{ row: CaseRecord; returnOnCancel?: () => void }>();
  const [decisionTarget, setDecisionTarget] = useState<CaseRecord>();
  const [decisionReceipt, setDecisionReceipt] = useState<{ id: string; text: string }>();
  const [dismissedState, setDismissedState] = useState('');
  const searchField = useRef<HTMLInputElement>(null);
  const { session, account } = useAuth(),
    [intake, setIntake] = useState(false);
  const cases = useQuery(
    async (signal) => {
      const all: CaseRecord[] = [];
      for await (const page of readPages<CaseRecord>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/support-cases', {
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
  );
  const rows = query.error ? [] : (query.data?.incidents ?? []),
    records = cases.error ? [] : (cases.data ?? []),
    needle = q.trim().toLowerCase();
  const hasMatch = (fields: (string | null | undefined)[]) =>
    fields.some((v) => v?.toLowerCase().includes(needle));
  const matched = rows.filter(
    (r) =>
      hasMatch([r.id, r.driverName, r.category, r.note, r.vehicleId, r.tripId]) &&
      (filter === 'All' ||
        (filter === 'Open' && r.status !== 'resolved') ||
        (filter === 'Closed' && r.status === 'resolved')),
  );
  const support = records.filter(
    (r) =>
      hasMatch([
        r.reference,
        r.personName,
        r.subject,
        r.ownerName,
        r.routeName,
        r.escalation?.supervisorName,
        r.handoff?.recipientName,
      ]) &&
      (filter === 'All' ||
        (filter === 'Open' && !r.closedAt) ||
        (filter === 'Closed' && !!r.closedAt) ||
        (filter === 'Escalated' && !!r.escalation) ||
        (filter === 'Awaiting reply' && !r.closedAt && owesReply(r)) ||
        (filter === 'My reviews' &&
          ((r.escalation?.recipientActive && r.escalation.supervisorId === account?.id) ||
            (r.reopenReview?.status === 'pending' &&
              r.reopenReview.recipientActive &&
              r.reopenReview.supervisorId === account?.id)))),
  );
  const ordered = [
    ...matched.map((i) => ({
      id: i.id,
      at: i.createdAt,
      label: i.category.replaceAll('_', ' '),
      detail: [i.driverName, i.status].filter(Boolean).join(' · '),
    })),
    ...support.map((r) => ({
      id: r.id,
      at: r.createdAt,
      label: r.subject,
      detail: [
        r.reference,
        r.personName,
        ...(filter === 'Awaiting reply'
          ? [r.nextReply === 'staff' ? 'Support reply due' : 'Participant reply due']
          : []),
        r.closedAt ? 'Closed' : r.escalation ? 'Escalated' : r.reopenedAt ? 'Reopened' : 'Open',
        r.closedAt && r.reopenReview?.status === 'pending' ? 'Reopening review pending' : null,
        r.handoff?.status === 'pending' && r.handoff.recipientId === account?.id
          ? 'Handoff for you'
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  const activeId =
    id && ordered.some((r) => r.id === id)
      ? id
      : filter === 'Awaiting reply' || (id && filter === 'All' && !needle)
        ? undefined
        : ordered[0]?.id;
  const incident = matched.find((r) => r.id === activeId),
    current = support.find((r) => r.id === activeId);
  const caseFilter = filter === 'My reviews' || filter === 'Escalated';
  const sources = caseFilter ? [cases] : [query, cases];
  const errors = [...new Set(sources.flatMap((source) => (source.error ? [source.error] : [])))];
  const pending = sources.some((source) => source.loading);
  const knownOpen =
    !query.loading && !cases.loading && query.data && cases.data && !query.error && !cases.error
      ? rows.filter((row) => row.status !== 'resolved').length +
        records.filter((row) => !row.closedAt).length
      : undefined;
  const openRecords = records.filter((row) => !row.closedAt);
  const awaiting = openRecords.filter(owesReply);
  const unknownReply =
    rows.filter((row) => row.status !== 'resolved').length +
    openRecords.filter((row) => row.nextReply == null).length;
  let state: SupportQueueState | undefined;
  if (filter !== 'Reviews' && (!ordered.length || (filter === 'Awaiting reply' && !activeId))) {
    if (errors.length) state = 'unavailable';
    else if (pending) state = 'loading';
    else if (filter === 'Awaiting reply') state = 'awaiting';
    else if (!caseFilter || needle) {
      state = needle || filter === 'Closed' || caseFilter ? 'filtered' : 'empty';
    }
  }
  const stateKey = [state, filter, needle].join('|');
  const displayPanel = dismissedState === stateKey ? undefined : state;
  const queueSummary = {
    unavailable: 'Queue unavailable',
    loading: 'Loading cases…',
    empty: 'No cases pending',
    filtered: '0 matches',
    awaiting: 'Recorded matches: ' + support.length,
  };
  function retryMissing() {
    setDismissedState('');
    for (const source of sources) if (source.error) source.retry();
  }
  function returnToQueue() {
    inspect(undefined, 'Overview', true, 'All');
    setDismissedState([state, 'All', ''].join('|'));
    searchField.current?.focus();
  }
  function clearFilter() {
    if (needle) setSearch('');
    else inspect(undefined, 'Overview', true, 'All');
    setDismissedState('');
    searchField.current?.focus();
  }
  function selectCase(id: string) {
    inspect(id, 'Overview', true, 'All');
    setIntake(false);
    cases.retry();
  }
  return (
    <main className="rk-directory-page">
      <SupportMetrics
        count={knownOpen}
        waiting={awaiting.length}
        riders={awaiting.filter((row) => row.personRole === 'commuter').length}
        unknown={unknownReply}
        pending={query.loading || cases.loading}
        escalated={
          !cases.loading && cases.data && !cases.error
            ? records.filter((r) => !!r.escalation).length
            : undefined
        }
      />
      <div className="rk-directory-board rk-support-board">
        <DirectoryPanel
          title="Support queue"
          className="rk-scroll-panel"
          actions={
            <Button
              aria-label={displayPanel && state === 'empty' ? 'Create a support case' : undefined}
              onClick={() => setIntake(true)}
            >
              New case
            </Button>
          }
        >
          <label className="rk-roster-search">
            <OpsArtwork workspace="home" name="roster-search" />
            <input
              ref={searchField}
              type="search"
              aria-label="Find a case or person"
              placeholder="Find a case or person"
              value={q}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <Pills
            items={caseFilters}
            label="Case filters"
            selected={filter}
            onSelect={(next) => {
              if (next === 'Awaiting reply') inspect(undefined, 'Overview', false, next);
              else inspect(id ?? undefined, tab, false, next);
              setDismissedState('');
            }}
          />
          {state && (
            <p className="rk-directory-empty">
              {queueSummary[state]}
              {state === 'filtered' &&
                knownOpen !== undefined &&
                ` · ${knownOpen} open ${knownOpen === 1 ? 'case' : 'cases'}`}
            </p>
          )}
          {(!state || !displayPanel) && errors.length > 0 && filter !== 'Reviews' && (
            <div role="alert">
              {errors.map((error) => (
                <p key={error}>{error}</p>
              ))}
              <Button onClick={retryMissing}>Retry</Button>
            </div>
          )}
          {filter === 'Awaiting reply' && knownOpen !== undefined && unknownReply > 0 && (
            <p className="rk-directory-empty">
              Reply status unrecorded for {unknownReply} open{' '}
              {unknownReply === 1 ? 'record' : 'records'}.
            </p>
          )}
          {!state && !ordered.length && (
            <p className="rk-directory-empty">
              {filter === 'Reviews'
                ? 'Journey reviews are unavailable.'
                : filter === 'Awaiting reply'
                  ? needle
                    ? 'No recorded replies match this search.'
                    : 'No recorded replies due.'
                  : filter === 'My reviews'
                    ? 'No cases await your review.'
                    : 'No cases await escalation review.'}
            </p>
          )}
          <div className="rk-directory-list">
            {ordered.map((r) => (
              <button
                type="button"
                className="rk-record"
                aria-pressed={r.id === activeId}
                key={r.id}
                onClick={() => inspect(r.id, tab)}
              >
                <b>{r.label}</b>
                <small>{r.detail}</small>
              </button>
            ))}
          </div>
          {navigation}
        </DirectoryPanel>
        {displayPanel ? (
          <SupportQueuePanel
            state={displayPanel}
            search={q.trim()}
            errors={errors}
            back={returnToQueue}
            clear={state === 'awaiting' ? returnToQueue : clearFilter}
            matches={support.length}
            unknownReplies={unknownReply}
            retry={retryMissing}
            create={() => setIntake(true)}
          />
        ) : (
          <>
            <DirectoryMap
              title="Incident hotspots · live"
              markers={matched.flatMap((r) =>
                r.location
                  ? [
                      {
                        ...r.location,
                        id: r.id,
                        label: r.category.replaceAll('_', ' '),
                        state: 'incident',
                      },
                    ]
                  : [],
              )}
              available={query.data !== null}
            />
            <DirectoryPanel
              title={
                current?.subject ??
                (incident ? incident.category.replaceAll('_', ' ') : 'Case inspector')
              }
            >
              <Pills
                label="Case inspector"
                items={tabs}
                selected={tab}
                onSelect={(next) => inspect(activeId, next)}
              />
              {current ? (
                <SupportCaseInspector
                  key={current.id}
                  row={current}
                  reviewReopening={() => setDecisionTarget(current)}
                  decisionReceipt={
                    decisionReceipt?.id === current.id ? decisionReceipt.text : undefined
                  }
                  tab={tab}
                  refresh={cases.retry}
                  reopen={(returnOnCancel) => setReopen({ row: current, returnOnCancel })}
                  handoffSaved={() => {
                    inspect(current.id, 'Ownership', true, 'All');
                    cases.retry();
                  }}
                  saved={() => {
                    inspect(current.id, 'Ownership', true, 'Escalated');
                  }}
                />
              ) : incident ? (
                <>
                  <Facts
                    rows={
                      tab === 'Timeline'
                        ? [
                            ['Reported', when(incident.createdAt)],
                            ['Handled', when(incident.handledAt)],
                          ]
                        : tab === 'Ownership'
                          ? [
                              ['Reported by', incident.driverName],
                              ['Handled by', incident.handledBy],
                            ]
                          : tab === 'Conversation'
                            ? [['Original report', incident.note]]
                            : tab === 'Resolution'
                              ? [
                                  ['Status', incident.status],
                                  ['Resolution', incident.resolution],
                                ]
                              : [
                                  ['Reported by', incident.driverName],
                                  ['Status', incident.status],
                                  ['Incident', incident.note],
                                  ['Vehicle', incident.vehicleId],
                                ]
                    }
                  />
                  <div className="rk-actions">
                    <Button onClick={() => review(incident)}>Open case</Button>
                  </div>
                </>
              ) : (
                <p className="rk-directory-empty">
                  {id && !pending && filter === 'All' && !needle
                    ? 'The selected case is unavailable. Select another case in the queue.'
                    : 'Select a case to see its history and resolution.'}
                </p>
              )}
            </DirectoryPanel>
          </>
        )}
      </div>
      {decisionTarget && (
        <SupportReopenDecision
          row={decisionTarget}
          close={() => setDecisionTarget(undefined)}
          reload={() => {
            setDecisionTarget(undefined);
            selectCase(decisionTarget.id);
          }}
          complete={(decision) => {
            setDecisionReceipt({
              id: decisionTarget.id,
              text:
                decision === 'approve'
                  ? 'Reopening approved.'
                  : 'Reopening declined. The case remains closed.',
            });
            setDecisionTarget(undefined);
            selectCase(decisionTarget.id);
          }}
        />
      )}
      {reopen && (
        <SupportCaseReopen
          key={reopen.row.id}
          row={reopen.row}
          archived={!reopen.returnOnCancel}
          close={() => {
            setReopen(undefined);
            reopen.returnOnCancel?.();
          }}
          committed={() => selectCase(reopen.row.id)}
          back={() => {
            setReopen(undefined);
            selectCase(reopen.row.id);
          }}
        />
      )}
      {intake && (
        <SupportCaseIntake
          rows={records}
          refresh={cases.retry}
          close={() => setIntake(false)}
          done={selectCase}
        />
      )}
    </main>
  );
}
