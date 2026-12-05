import { useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { readPages } from '../api/read-pages';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
import { SupportCaseDialog, useCaseCommandKey } from './SupportCaseDialog';
import { priorities, type CaseRecord } from './SupportCaseEscalation';
export const caseCategories = {
  account_booking: 'Account & booking',
  journey: 'Journey',
  payment: 'Payment',
  access: 'Access',
  other: 'Other',
} as const;
type Request = components['schemas']['SupportCaseInput'];
type Route = components['schemas']['Route'];
export function SupportCaseIntake({
  rows,
  done,
  close,
  refresh,
}: {
  rows: CaseRecord[];
  done: (id: string) => void;
  close: () => void;
  refresh: () => void;
}) {
  const { session } = useAuth(),
    [query, setQuery] = useState(''),
    [personId, setPerson] = useState(''),
    [subject, setSubject] = useState('');
  const [category, setCategory] = useState<Request['category']>('account_booking'),
    [routeId, setRoute] = useState(''),
    [priority, setPriority] = useState<Request['priority']>('normal'),
    [description, setDescription] = useState('');
  const [related, setRelated] = useState<CaseRecord | null>(null),
    [result, setResult] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    key = useCaseCommandKey();
  const people = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/riders', {
        params: {
          header: opsHeaders,
          query: { ...(query.trim() ? { q: query.trim() } : {}), limit: 30 },
        },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data;
    },
    [session, query],
  );
  const routes = useQuery(
    async (signal) => {
      const list: Route[] = [];
      for await (const page of readPages<Route>(async (cursor) => {
        const r = await session.client.GET('/v1/routes', {
          params: { header: opsHeaders, query: { cursor, limit: 200 } },
          signal,
        });
        if (r.error) throw Error(r.error.error.message);
        return r.data;
      }))
        list.push(...page);
      return list.filter((r) => !r.archived);
    },
    [session],
  );
  const person = people.data?.data.find((p) => p.id === personId);
  const ready = !!person && !!subject.trim() && !!description.trim() && !people.error;
  async function create() {
    if (!ready || lock.current) return;
    setError('');
    const existing = rows.find((r) => r.personId === personId && !r.closedAt);
    if (existing && related?.id !== existing.id) {
      setRelated(existing);
      return;
    }
    const body: Request = {
      personId,
      relatedCaseId: related?.id ?? null,
      subject: subject.trim(),
      category,
      priority,
      description: description.trim(),
      routeId: routeId || null,
    };
    lock.current = true;
    setBusy(true);
    try {
      const reply = await session.client.POST('/v1/ops/support-cases', {
        params: { header: { ...opsHeaders, 'Idempotency-Key': key(body) } },
        body,
      });
      if (reply.error) {
        if (reply.response.status === 409) {
          refresh();
          setRelated(null);
        }
        throw Error(reply.error.error.message);
      }
      setResult(reply.data.data.id);
      refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The case could not be confirmed. Retry to check its receipt.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const saved = rows.find((r) => r.id === result);
  return (
    <SupportCaseDialog
      title={
        result ? 'Support case created' : related ? 'Related case found' : 'Create support case'
      }
      subtitle={
        result
          ? (saved?.reference ?? 'Case saved') + ' · ' + (person?.displayName ?? personId)
          : 'New record · Manual intake'
      }
      stage={!related && !result ? 'intake' : 'review'}
      close={close}
      busy={busy}
      footer={
        <>
          <button
            type="button"
            onClick={() => (related && !result ? done(related.id) : close())}
            disabled={busy}
          >
            {result ? 'Close' : related ? 'View related case' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => (result ? done(result) : void create())}
            disabled={!result && (!ready || busy)}
          >
            {result
              ? 'View case'
              : busy
                ? 'Creating…'
                : related
                  ? 'Create separate case'
                  : 'Create case'}
          </button>
        </>
      }
    >
      {result ? (
        <>
          <section>
            <h3>{saved?.reference ?? 'Support case'} is now open</h3>
            <p>
              {subject} · {priorities[priority]} priority
            </p>
          </section>
          <section>
            <h3>Next step</h3>
            <p>Assign a case owner and contact the rider.</p>
            <p>The request is saved. No message has been sent yet.</p>
          </section>
        </>
      ) : related ? (
        <>
          <section>
            <h3>{person?.displayName ?? 'This rider'} already has an open case</h3>
            <p>
              {related.reference} · {related.subject}
            </p>
          </section>
          <p>Review the existing record or create a separate case for a different issue.</p>
        </>
      ) : (
        <>
          <label>
            Find a rider
            <input
              type="search"
              maxLength={100}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPerson('');
              }}
              placeholder="Name, phone or email"
            />
          </label>
          <label>
            Person
            <select
              aria-label="Person"
              value={personId}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">{people.loading ? 'Loading riders…' : 'Choose a rider'}</option>
              {people.data?.data
                .filter((p) => p.role === 'commuter' || p.role === 'driver')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName} · {p.id}
                  </option>
                ))}
            </select>
          </label>
          {people.data?.page.nextCursor && <p>Refine your search to find another rider.</p>}
          {people.error && (
            <p role="alert">
              {people.error}{' '}
              <button type="button" onClick={people.retry}>
                Retry riders
              </button>
            </p>
          )}
          <label>
            Subject
            <input value={subject} maxLength={160} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label>
            Category
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as Request['category'])}
            >
              {Object.entries(caseCategories).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Route
            <select aria-label="Route" value={routeId} onChange={(e) => setRoute(e.target.value)}>
              <option value="">
                {routes.loading
                  ? 'Loading routes…'
                  : routes.error
                    ? 'Routes unavailable'
                    : 'No route recorded'}
              </option>
              {routes.data?.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          {routes.error && (
            <p role="alert">
              {routes.error}{' '}
              <button type="button" onClick={routes.retry}>
                Retry routes
              </button>
            </p>
          )}
          <label>
            Priority
            <select
              aria-label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as CaseRecord['priority'])}
            >
              {Object.entries(priorities).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Description
            <textarea
              rows={2}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </SupportCaseDialog>
  );
}
