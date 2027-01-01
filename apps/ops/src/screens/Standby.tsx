import { RouteDemand } from './RouteDemand';
import { Link } from 'react-router-dom';
import { DirectoryPanel, Facts, Pills } from '../components/WorkspaceDirectory';
import { useDirectoryActivity } from './directory-activity';
import { RiderMetrics } from './RiderDirectory';
import { Button } from '@fluentui/react-components';
import { useEffect, useRef, useState } from 'react';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { useQuery } from '../hooks/useQuery';
import {
  Empty,
  ErrorState,
  LoadingRows,
  money,
  when,
  Panel,
  StatusBadge,
} from '../components/Page';
import { ActionDialog } from '../components/ActionDialog';
import { ReasonField } from '../components/ReasonField';
import { BulkStandbyOffers } from './BulkStandbyOffers';
import {
  canPrepareOffer,
  isExpiredOffer,
  offerPreparationIssue,
  estimateOffers,
  packagePrice,
  sendStandbyOffer,
  futureDate,
  nextTravelDay,
  offerExpiry,
  offerAmounts,
  offerFailure,
  amountIssue,
  weekdays,
  planLabel,
  suggestedCoverageEnd,
} from './standby-offers';
import { useStandbyPricing } from './useStandbyPricing';
import { OfferCoverageNotice } from './OfferCoverageNotice';

type Application = components['schemas']['StandbyApplication'];
type PageResult = components['schemas']['StandbyApplicationPage'];

const statuses = {
  submitted: 'Needs offer',
  offered: 'Offered',
  checkout_open: 'Checkout open',
  completed: 'Completed',
  withdrawn: 'Withdrawn',
  '': 'All statuses',
};

export function Standby() {
  const { session, account } = useAuth();
  const [routeId, setRouteId] = useState('');
  const [state, setState] = useState<Application['state'] | ''>('submitted');
  const [plan, setPlan] = useState<'' | 'weekly' | 'biweekly' | 'monthly'>('');
  const [day, setDay] = useState('');
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [previous, setPrevious] = useState<(string | undefined)[]>([]);
  const [checked, setChecked] = useState<Application[]>([]);
  const [batch, setBatch] = useState<Application[] | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [demand, setDemand] = useState(false);
  const [demandRevision, refreshDemand] = useState(0);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'All requests' | 'Selected request' | 'Offer status'>(
    'All requests',
  );
  const [focusedId, setFocusedId] = useState('');
  // Keep the selected rider in place when the detail panel changes.
  const directory = useRef<HTMLElement>(null);
  const riderList = useRef<HTMLDivElement>(null);
  const applications = useRef<HTMLElement>(null);
  const services = useDirectoryActivity();
  const filters = JSON.stringify([account?.id, routeId, state, plan, day, name]);
  const filterVersion = useRef(filters);
  useEffect(() => {
    if (directory.current) directory.current.scrollTop = 0;
    if (riderList.current) riderList.current.scrollTop = 0;
  }, [cursor, filters]);
  const changePage = (next: string | undefined) => {
    setFocusedId('');
    setCursor(next);
    // At phone widths the document scrolls around a separately scrollable list.
    if (window.innerWidth <= 850) directory.current?.scrollIntoView?.({ block: 'start' });
  };
  useEffect(() => {
    if (applications.current) applications.current.scrollTop = 0;
  }, [view, focusedId, cursor, filters]);
  // Reset cursor and selection in the same render as a changed filter so no
  // request can pair a previous filter's cursor with the new filters.
  if (filterVersion.current !== filters) {
    filterVersion.current = filters;
    setCursor(undefined);
    setPrevious([]);
    setChecked([]);
    setFocusedId('');
    setView('All requests');
  }
  useEffect(() => {
    setChecked([]);
    setBatch(null);
    setBulkOpen(false);
    setSelected(null);
    setFocusedId('');
    setView('All requests');
  }, [session, account?.id]);
  const [selected, setSelected] = useState<Application | null>(null);
  const [days, setDays] = useState(2);
  const [coverageStart, setCoverageStart] = useState(futureDate(3));
  const [coverageEnd, setCoverageEnd] = useState(futureDate(33));
  const [price, setPrice] = useState<string | null>('');
  const [reviewPrice, setReviewPrice] = useState(false);
  const editPrice = (value: string | null) => {
    setPrice(value);
    setReviewPrice(false);
  };
  const [outboundCredit, setOutboundCredit] = useState('');
  const [returnCredit, setReturnCredit] = useState('');
  const [reason, setReason] = useState('');
  const [offerAttempt, setOfferAttempt] = useState<{
    applicationId: string;
    key: string;
    body: components['schemas']['StandbyOfferInput'];
  } | null>(null);
  const pricing = useStandbyPricing(selected?.selection.routeId);
  const estimates =
    selected && pricing.data?.routeId === selected.selection.routeId
      ? estimateOffers(selected, pricing.data, coverageStart, coverageEnd)
      : [];
  // After a send with no answer, the terms stay as sent so a retry repeats them.
  const locked = offerAttempt !== null;
  const fareTotal = packagePrice(null, estimates);
  const agreedPrice = packagePrice(price, estimates, offerAttempt?.body);
  const amountError = locked
    ? ''
    : amountIssue(estimates, agreedPrice, outboundCredit, returnCredit);
  // Directions the API would refuse to price: no fare in force for the exact stops.
  const unpriced = estimates.filter((e) => !e.fare).map((e) => e.direction);
  const query = useQuery<PageResult>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/standby', {
        params: {
          header: opsHeaders,
          query: {
            limit: 30,
            cursor,
            routeId: routeId || undefined,
            state: state || undefined,
            plan: plan || undefined,
            day: day ? Number(day) : undefined,
            q: name || undefined,
          },
        },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data;
    },
    [session, filters, cursor],
  );

  const summary = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/riders/summary', {
        params: { header: opsHeaders },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data.data;
    },
    [session],
  );
  const rows = query.data?.data ?? [];
  const focused = rows.find((row) => row.id === focusedId);
  const offer = focused?.offer;
  const emptyOfferQueue = state === 'submitted' && !name && !routeId && !plan && !day;
  const clearSearch = () => {
    setName('');
    setSearch('');
    searchInput.current?.focus();
  };
  const selectedRoute = query.data?.routeDemand?.find((r) => r.routeId === routeId);
  const activeFilters = [statuses[state], plan && planLabel(plan), day && weekdays[Number(day) - 1]]
    .filter(Boolean)
    .join(' · ');
  const prepare = (application: Application) => {
    if (!canPrepareOffer(application) || batch) return;
    setNotice('');
    setOfferAttempt(null);
    editPrice('');
    setOutboundCredit('');
    setReturnCredit('');
    setReason('');
    const start = nextTravelDay(application.travelDays);
    setCoverageStart(start);
    setCoverageEnd(suggestedCoverageEnd(start, application.selection.plan));
    setSelected(application);
  };
  function prepareButton(application: Application, appearance: 'primary' | 'outline') {
    const expired = isExpiredOffer(application);
    if (!expired && application.state !== 'submitted') return null;
    return (
      <Button
        appearance={appearance}
        disabled={!!batch || !canPrepareOffer(application)}
        onClick={() => prepare(application)}
      >
        {expired ? 'Prepare new offer' : 'Prepare offer'}
      </Button>
    );
  }
  function renderWaitlist() {
    return (
      <div className="rk-two-panels">
        <DirectoryPanel
          ref={directory}
          className="rk-scroll-panel"
          title="Rider directory"
          subtitle={query.data ? `${rows.length} on this page` : 'Waitlist & offers'}
        >
          <Button
            disabled={!!batch}
            onClick={() => {
              setDemand(true);
              setNotice('');
            }}
          >
            Route demand
          </Button>
          {(state === 'submitted' || state === 'offered') && (
            <Button
              appearance="subtle"
              onClick={() => setState(state === 'submitted' ? 'offered' : 'submitted')}
            >
              {state === 'submitted'
                ? 'View sent and expired offers'
                : 'View requests needing offers'}
            </Button>
          )}
          <form
            className="standby-search"
            onSubmit={(event) => {
              event.preventDefault();
              setName(search.trim());
              setView('All requests');
            }}
          >
            <input
              ref={searchInput}
              type="search"
              aria-label="Rider name"
              placeholder="Find a rider"
              maxLength={100}
              value={search}
              onChange={(event) => {
                const value = event.target.value;
                setSearch(value);
                // The native clear button and Escape both empty the search input.
                if (name && !value.trim()) {
                  setName('');
                  setView('All requests');
                }
              }}
            />
            <Button type="submit">Search</Button>
          </form>
          <details className="rk-waitlist-options">
            <summary>
              Filters <small>{activeFilters}</small>
            </summary>
            <div className="filter-bar">
              <label>
                Status
                <select value={state} onChange={(e) => setState(e.target.value as typeof state)}>
                  {Object.entries(statuses).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Plan
                <select value={plan} onChange={(e) => setPlan(e.target.value as typeof plan)}>
                  <option value="">All plans</option>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Biweekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </label>
              <label>
                Travel day
                <select value={day} onChange={(e) => setDay(e.target.value)}>
                  <option value="">Any day</option>
                  {weekdays.map((d, i) => (
                    <option key={d} value={i + 1}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                onClick={() => {
                  setRouteId('');
                  setState('submitted');
                  setPlan('');
                  setDay('');
                  setName('');
                  setSearch('');
                }}
              >
                Reset filters
              </Button>
            </div>
          </details>
          {query.error && <ErrorState message={query.error} retry={query.retry} />}
          {(query.loading || Boolean(query.data?.routeDemand?.length) || Boolean(routeId)) && (
            <details className="rk-waitlist-options">
              <summary>
                Demand by route{' '}
                <small>{routeId ? (selectedRoute?.routeName ?? 'One route') : 'All routes'}</small>
              </summary>
              <div className="panel-body">
                <p className="muted">
                  Requests across all pages, sorted by demand. These seats are unconfirmed.
                </p>
                <div className="standby-route-groups" aria-label="Route groups">
                  <Button aria-pressed={!routeId} onClick={() => setRouteId('')}>
                    All routes
                  </Button>
                  {query.data?.routeDemand?.map((group) => (
                    <Button
                      key={group.routeId}
                      aria-pressed={routeId === group.routeId}
                      onClick={() => setRouteId(group.routeId)}
                    >
                      {group.routeName} ({group.requests})
                    </Button>
                  ))}
                </div>
                {routeId && <p>One route selected. Use All routes to remove this filter.</p>}
              </div>
            </details>
          )}
          {!query.loading && !query.error && !rows.length && (
            <p className="rk-directory-empty">No matching requests.</p>
          )}
          <div ref={riderList} className="rk-directory-list">
            {rows.map((row) => (
              <button
                type="button"
                className="rk-record"
                key={row.id}
                aria-pressed={focused?.id === row.id}
                onClick={() => {
                  setFocusedId(row.id);
                  setView('Selected request');
                  if (window.innerWidth <= 850)
                    applications.current?.scrollIntoView?.({ block: 'start' });
                }}
              >
                <b>{row.riderName}</b>
                <small>
                  {row.routeName} · {planLabel(row.selection.plan)}
                  {isExpiredOffer(row) && ' · Expired'}
                </small>
              </button>
            ))}
          </div>
          <div className="rk-actions">
            <Link to="/riders">Rider directory</Link>
          </div>
        </DirectoryPanel>
        <DirectoryPanel
          ref={applications}
          className="rk-scroll-panel rk-applications"
          title="Waitlist & offers"
          subtitle="Select a rider to review a request or prepare an offer."
        >
          <Pills
            label="Waitlist views"
            items={['All requests', 'Selected request', 'Offer status'] as const}
            selected={view}
            onSelect={(next) => {
              setView(next);
            }}
          />
          {notice && <p role="status">{notice}</p>}
          {view !== 'All requests' && (
            <Facts
              rows={[
                ['Waitlisted riders', summary.data?.waitingRiders ?? null],
                [
                  'Reservations today',
                  services.data
                    ? services.data
                        .filter((row) => row.status !== 'cancelled')
                        .reduce((total, row) => total + row.confirmed, 0)
                    : null,
                ],
                ['Selected request', focused?.riderName ?? null],
                [
                  'Request status',
                  focused && isExpiredOffer(focused)
                    ? 'Expired'
                    : (focused?.state.replaceAll('_', ' ') ?? null),
                ],
              ]}
            />
          )}
          {view === 'All requests' ? (
            <Panel
              title="Applications"
              action={
                <Button
                  onClick={() => {
                    setChecked([]);
                    query.retry();
                  }}
                >
                  Refresh
                </Button>
              }
            >
              {(Boolean(query.data?.data.length) || Boolean(batch)) && (
                <div className="filter-bar">
                  <span>{checked.length} selected (maximum 25, one route per batch)</span>
                  <Button
                    disabled={
                      !routeId ||
                      !!batch ||
                      query.loading ||
                      !!query.error ||
                      checked.length >= 25 ||
                      !rows.some((a) => canPrepareOffer(a) && a.selection.routeId === routeId)
                    }
                    title="Select a route, then add up to 25 requests from this page"
                    onClick={() =>
                      setChecked((current) => {
                        const rows = new Map(current.map((a) => [a.id, a]));
                        for (const application of query.data?.data ?? []) {
                          if (rows.size >= 25) break;
                          if (
                            canPrepareOffer(application) &&
                            application.selection.routeId === routeId
                          )
                            rows.set(application.id, application);
                        }
                        return [...rows.values()];
                      })
                    }
                  >
                    Select this page
                  </Button>
                  <Button
                    disabled={!checked.length || !!batch || query.loading || !!query.error}
                    onClick={() => {
                      setBatch(checked);
                      setBulkOpen(true);
                      setNotice('');
                    }}
                  >
                    Prepare bulk offers
                  </Button>
                  <Button disabled={!checked.length} onClick={() => setChecked([])}>
                    Clear selection
                  </Button>
                  {batch && <Button onClick={() => setBulkOpen(true)}>Resume bulk offers</Button>}
                </div>
              )}
              {query.loading && !query.data ? (
                <LoadingRows />
              ) : query.error && !query.data ? (
                <Empty>Applications are unavailable. Retry to load this queue.</Empty>
              ) : !query.data?.data.length ? (
                <Empty>
                  <strong role="status">
                    {name
                      ? 'No applications match this search.'
                      : emptyOfferQueue
                        ? 'No offers waiting to be prepared.'
                        : 'No applications match this view.'}
                  </strong>
                  <p>
                    {name
                      ? 'Try a different rider name or clear the search to keep your filters.'
                      : emptyOfferQueue
                        ? 'New rider applications will appear here when they are ready for an offer.'
                        : 'Try a different status or clear your filters.'}
                  </p>
                  {name ? (
                    <Button onClick={clearSearch}>Clear search</Button>
                  ) : (
                    <Button
                      onClick={() => {
                        setRouteId('');
                        setState('');
                        setPlan('');
                        setDay('');
                        setName('');
                        setSearch('');
                      }}
                    >
                      View all applications
                    </Button>
                  )}
                </Empty>
              ) : (
                <div className="rk-applications-table">
                  <table className="data-table" aria-label="Waitlist applications">
                    <thead>
                      <tr>
                        <th>Select</th>
                        <th>Rider and route</th>
                        <th>Plan and days</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {query.data.data.map((application) => (
                        <tr key={application.id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${application.riderName}`}
                              checked={checked.some((a) => a.id === application.id)}
                              disabled={
                                !canPrepareOffer(application) ||
                                !!batch ||
                                (!checked.some((a) => a.id === application.id) &&
                                  (checked.length >= 25 ||
                                    (checked.length > 0 &&
                                      checked[0]!.selection.routeId !==
                                        application.selection.routeId)))
                              }
                              onChange={(e) =>
                                setChecked((old) =>
                                  e.target.checked
                                    ? [...old, application]
                                    : old.filter((a) => a.id !== application.id),
                                )
                              }
                            />
                          </td>
                          <td>
                            <strong>{application.riderName}</strong>
                            <small>{application.routeName}</small>
                          </td>
                          <td>
                            {planLabel(application.selection.plan)}
                            <small>
                              {application.travelDays.map((d) => weekdays[d - 1]).join(', ') ||
                                'No travel days recorded.'}
                            </small>
                            {offerPreparationIssue(application) && (
                              <small>{offerPreparationIssue(application)}</small>
                            )}
                          </td>
                          <td>
                            <StatusBadge
                              value={isExpiredOffer(application) ? 'expired' : application.state}
                            />
                            {application.offer && (
                              <small>Expiry · {when(application.offer.expiresAt)}</small>
                            )}
                          </td>
                          <td>{prepareButton(application, 'outline')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="filter-bar rk-applications-pages">
                <Button
                  disabled={!previous.length || query.loading}
                  onClick={() => {
                    changePage(previous.at(-1));
                    setPrevious((old) => old.slice(0, -1));
                  }}
                >
                  Previous page
                </Button>
                <span>Page {previous.length + 1}</span>
                <Button
                  disabled={!query.data?.page.nextCursor || query.loading}
                  onClick={() => {
                    setPrevious((old) => [...old, cursor]);
                    changePage(query.data!.page.nextCursor!);
                  }}
                >
                  Next page
                </Button>
              </div>
            </Panel>
          ) : !focused ? (
            <p className="rk-directory-empty">
              {query.error || (query.loading ? 'Loading requests…' : 'Select a request to review.')}
            </p>
          ) : view === 'Selected request' ? (
            <>
              <Facts
                rows={[
                  ['Route', focused.routeName],
                  ['Plan', planLabel(focused.selection.plan)],
                  [
                    'Travel days',
                    focused.travelDays.map((d) => weekdays[d - 1]).join(', ') ||
                      'No travel days recorded.',
                  ],
                  ['Requested', when(focused.createdAt)],
                ]}
              />
              {offerPreparationIssue(focused) && <p>{offerPreparationIssue(focused)}</p>}
              <div className="rk-actions">
                {prepareButton(focused, 'primary')}
                {offer && <Button onClick={() => setView('Offer status')}>View offer</Button>}
              </div>
            </>
          ) : offer ? (
            <>
              <Facts
                rows={[
                  [
                    'Offer status',
                    isExpiredOffer(focused)
                      ? 'Expired'
                      : offer.state === 'cancelled' && focused?.state === 'submitted'
                        ? 'Withdrawn'
                        : offer.state.replaceAll('_', ' '),
                  ],
                  ['Expires', when(offer.expiresAt)],
                  ['Price', offer.terms ? money(offer.terms.price) : null],
                  ['Coverage starts', offer.terms?.coverageStart ?? null],
                  ['Coverage ends', offer.terms?.coverageEnd ?? null],
                ]}
              />
              {isExpiredOffer(focused) && (
                <>
                  {offerPreparationIssue(focused) && <p>{offerPreparationIssue(focused)}</p>}
                  {prepareButton(focused, 'primary')}
                </>
              )}
            </>
          ) : (
            <p className="rk-directory-empty">This request has no recorded offer.</p>
          )}
          {view === 'All requests' && focused && (
            <Button className="rk-waitlist-review" onClick={() => setView('Selected request')}>
              Review request
            </Button>
          )}
        </DirectoryPanel>
      </div>
    );
  }
  return (
    <main className="rk-directory-page rk-waitlist">
      <RiderMetrics summary={summary.data} />
      {demand ? (
        <RouteDemand
          key={account?.id + ':' + demandRevision}
          notice={notice}
          back={() => {
            setDemand(false);
            setNotice('');
          }}
          prepare={prepare}
        />
      ) : (
        renderWaitlist()
      )}
      {batch && (
        <BulkStandbyOffers
          applications={batch}
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          onDiscard={() => {
            setBatch(null);
            setBulkOpen(false);
          }}
          onCompleted={(sentCount) => {
            setNotice(
              `${sentCount} of ${batch.length} offers sent. Unsent requests were left unchanged. Riders can review their terms before paying.`,
            );
            setBatch(null);
            setBulkOpen(false);
            setChecked([]);
            query.retry();
          }}
        />
      )}
      <ActionDialog
        presentation="offer"
        open={selected !== null}
        title={
          selected
            ? 'Prepare subscription offer for ' + selected.riderName
            : 'Prepare subscription offer'
        }
        description="Terms cannot be edited after sending. Coverage ends at the start of the end date. Payment does not guarantee a particular trip seat; normal confirmation and capacity rules still apply."
        confirmLabel={locked ? 'Retry offer' : 'Send offer'}
        confirmDisabled={
          !locked &&
          (!!amountError ||
            reviewPrice ||
            unpriced.length > 0 ||
            pricing.loading ||
            !!pricing.error ||
            estimates.length !== 2 ||
            !offerExpiry(coverageStart, days) ||
            estimates.some((e) => !e.scheduleCoversPeriod || e.rides === 0) ||
            !reason.trim())
        }
        onClose={() => {
          setSelected(null);
          setOfferAttempt(null);
        }}
        onConfirm={async () => {
          if (!selected || !canPrepareOffer(selected)) return;
          const expiresAt = offerAttempt?.body.expiresAt ?? offerExpiry(coverageStart, days);
          if (!expiresAt) throw new Error('Choose today or a future start with time to pay.');
          const attempt =
            offerAttempt?.applicationId === selected.id
              ? offerAttempt
              : {
                  applicationId: selected.id,
                  key: crypto.randomUUID(),
                  body: {
                    expiresAt,
                    coverageStart,
                    coverageEnd,
                    ...offerAmounts(estimates, agreedPrice, outboundCredit, returnCredit),
                    reason: reason.trim(),
                  },
                };
          setOfferAttempt(attempt);
          const response = await sendStandbyOffer(
            session,
            selected,
            attempt,
            demand ? selected.selection : undefined,
          );
          if (response.error) {
            // A refusal on the first attempt unlocks edits. A later refusal
            // cannot establish whether an earlier unanswered write succeeded.
            const status = response.response?.status ?? 0;
            if (!locked && status >= 400 && status < 500) setOfferAttempt(null);
            throw new Error(offerFailure(response.error.error));
          }
          setOfferAttempt(null);
          setSelected(null);
          if (demand) {
            setNotice(
              'Offer sent to ' + selected.riderName + '. Track it under Offered in the waitlist.',
            );
            refreshDemand((value) => value + 1);
          } else if (isExpiredOffer(selected)) {
            setNotice('New offer sent to ' + selected.riderName + '.');
          }
          setChecked((current) => current.filter((application) => application.id !== selected.id));
          setFocusedId('');
          setView('All requests');
          query.retry();
        }}
      >
        {/* Not a <fieldset>: Safari lost focus from inputs inside one in this
            dialog. Each control is locked on its own instead. */}
        <div className="offer-terms" role="group" aria-label="Agreed terms">
          {selected && isExpiredOffer(selected) && (
            <p>
              The previous offer expired. Check the new dates and price. The rider must accept the
              new offer before paying.
            </p>
          )}
          <h3 className="offer-terms-title">Agreed terms</h3>
          <p>
            {selected?.routeName} · {selected && planLabel(selected.selection.plan)} ·{' '}
            {selected?.travelDays.map((d) => weekdays[d - 1]).join(', ')}
          </p>
          <label>
            Coverage start
            <input
              disabled={locked}
              type="date"
              required
              min={futureDate(0)}
              value={coverageStart}
              onChange={(e) => {
                setCoverageStart(e.target.value);
                setReviewPrice(!!price?.trim());
              }}
            />
          </label>
          <label>
            Coverage end (exclusive)
            <input
              disabled={locked}
              type="date"
              required
              value={coverageEnd}
              onChange={(e) => {
                setCoverageEnd(e.target.value);
                setReviewPrice(!!price?.trim());
              }}
            />
          </label>
          {coverageStart === futureDate(0) && (
            <p>Same-day offers must be paid before the first included trip leaves.</p>
          )}
          {coverageStart && !locked && !offerExpiry(coverageStart, days) && (
            <p role="status">Choose today or a future start with time to pay.</p>
          )}
          {pricing.error && <ErrorState message={pricing.error} retry={pricing.retry} />}
          {!locked && selected && (
            <OfferCoverageNotice
              navigation={
                price !== '' ||
                outboundCredit ||
                returnCredit ||
                reason ||
                days !== 2 ||
                coverageStart !== nextTravelDay(selected.travelDays) ||
                coverageEnd !== suggestedCoverageEnd(coverageStart, selected.selection.plan)
                  ? 'confirm'
                  : 'direct'
              }
              estimates={estimates}
              start={coverageStart}
              end={coverageEnd}
              routeId={selected.selection.routeId}
              travelDays={selected.travelDays}
            />
          )}
          {unpriced.length > 0 && (
            <p role="status">
              No fare is published for the {unpriced.join(' and ')} stops on {coverageStart}.
              Publish an exact stop-pair fare in Routes &amp; stops, then send the offer.
            </p>
          )}
          {estimates.map((estimate) => (
            <p key={estimate.direction}>
              {estimate.direction}:{' '}
              {estimate.scheduleCoversPeriod ? `${estimate.rides} rides` : 'Coverage incomplete'}.{' '}
              {estimate.fare
                ? `${estimate.fare.journey?.pickup ?? 'Pickup'} → ${estimate.fare.journey?.dropoff ?? 'Drop-off'}, GHS ${(estimate.fare.amount.amountMinor / 100).toFixed(2)} per ride.`
                : 'Publish an exact stop-pair fare in Routes & stops first.'}
            </p>
          ))}
          {!locked && fareTotal && (
            <Button type="button" aria-pressed={price === null} onClick={() => editPrice(null)}>
              Use fare-based total (GHS {fareTotal})
            </Button>
          )}
          <label>
            Agreed package price (GHS)
            <input
              disabled={locked}
              type="text"
              inputMode="decimal"
              required
              value={agreedPrice}
              onChange={(e) => editPrice(e.target.value)}
            />
          </label>
          {reviewPrice && !locked && (
            <div className="rk-coverage-notice">
              <p>The coverage dates changed. Update the price or confirm the agreed amount.</p>
              <Button type="button" disabled={!fareTotal} onClick={() => setReviewPrice(false)}>
                Keep GHS {price} for these dates
              </Button>
            </div>
          )}
          <label>
            Credit per unused outbound ride (GHS)
            <input
              disabled={locked}
              type="text"
              inputMode="decimal"
              required
              value={outboundCredit}
              onChange={(e) => setOutboundCredit(e.target.value)}
            />
          </label>
          <label>
            Credit per unused return ride (GHS)
            <input
              disabled={locked}
              type="text"
              inputMode="decimal"
              required
              value={returnCredit}
              onChange={(e) => setReturnCredit(e.target.value)}
            />
          </label>
          {amountError && (
            <p role="alert" className="rk-coverage-notice">
              {amountError}
            </p>
          )}
          <label>
            Offer duration
            <select
              disabled={locked}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              <option value={1}>1 day</option>
              <option value={2}>2 days</option>
              <option value={3}>3 days</option>
            </select>
          </label>
          <ReasonField value={reason} onChange={setReason} disabled={locked} />
        </div>
        {offerAttempt && <p>The last attempt is saved. Retry sends exactly the same terms.</p>}
      </ActionDialog>
    </main>
  );
}
