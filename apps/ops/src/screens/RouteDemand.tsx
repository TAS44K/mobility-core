import { Button } from '@fluentui/react-components';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import { useQuery } from '../hooks/useQuery';
import { DirectoryPanel } from '../components/WorkspaceDirectory';
import { ErrorState, LoadingRows, when } from '../components/Page';
import type { components } from '../generated/api';
import { planLabel, pricingPages, weekdays, type StandbyApplication } from './standby-offers';
import { useStandbyPricing } from './useStandbyPricing';
import './route-demand.css';

type Request = components['schemas']['RouteInterest'];
type Leg = components['schemas']['CommuteLeg'];
type Prepare = (application: StandbyApplication) => void;

export function groupDemand(rows: Request[]) {
  const groups = new Map<string, Request[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.state !== 'pending' || seen.has(row.id)) continue;
    seen.add(row.id);
    const { origin, destination } = row.preferences;
    const key = JSON.stringify([origin.toLowerCase(), destination.toLowerCase()]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

export function RouteDemand({
  back,
  prepare,
  notice,
}: {
  back: () => void;
  prepare: Prepare;
  notice: string;
}) {
  const { session } = useAuth();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState('');
  const [matching, setMatching] = useState('');
  const query = useQuery(
    (signal) =>
      pricingPages<Request>(async (cursor) => {
        const res = await session.client.GET('/v1/ops/route-interests', {
          params: { header: opsHeaders, query: { cursor, limit: 100 } },
          signal,
        });
        if (res.error) throw new Error(res.error.error.message);
        return res.data;
      }),
    [session],
  );
  const groups = groupDemand(query.data ?? []).filter(([, rows]) =>
    rows.some((r) =>
      [r.preferences.origin, r.preferences.destination, r.riderName].some((value) =>
        value.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
    ),
  );
  const group = groups.find(([key]) => key === selected) ?? groups[0];
  const prefs = group?.[1][0]?.preferences;
  return (
    <div className="rk-two-panels rk-route-demand">
      <DirectoryPanel
        className="rk-scroll-panel"
        title="Route demand"
        subtitle="Open requests by pickup and destination"
      >
        <div className="rk-actions">
          <Button onClick={back}>Back to waitlist</Button>
          <Button disabled={query.loading} onClick={query.retry}>
            Refresh
          </Button>
        </div>
        <input
          type="search"
          placeholder="Find an area or rider"
          aria-label="Find an area or rider"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {query.error ? (
          <ErrorState message={query.error} retry={query.retry} />
        ) : query.loading ? (
          <LoadingRows />
        ) : groups.length ? (
          groups.map(([key, rows]) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === group?.[0]}
              className="demand-corridor"
              onClick={() => {
                setSelected(key);
                setMatching('');
              }}
            >
              <strong>
                {rows[0]!.preferences.origin} → {rows[0]!.preferences.destination}
              </strong>
              <span>
                {rows.length} {rows.length === 1 ? 'rider' : 'riders'}
              </span>
            </button>
          ))
        ) : (
          <p>{filter ? 'No matching requests.' : 'No new routes requested yet.'}</p>
        )}
        <div className="rk-actions">
          <Link to="/network?step=routes">Create a route</Link>
        </div>
      </DirectoryPanel>
      <DirectoryPanel
        className="rk-scroll-panel"
        title={prefs ? prefs.origin + ' → ' + prefs.destination : 'Rider preferences'}
        subtitle="Preferred departure times in Ghana"
      >
        {notice && <p role="status">{notice}</p>}
        {!query.error &&
          group?.[1].map((r) => {
            const p = r.preferences;
            return (
              <article key={r.id} className="demand-request">
                <strong>{r.riderName}</strong>
                <small>Requested {when(r.createdAt)}</small>
                <p>
                  {planLabel(p.plan)} · {p.travelDays.map((day) => weekdays[day - 1]).join(', ')}
                </p>
                <p>
                  Outbound {p.outboundTime} · Return {p.returnTime}
                </p>
                {p.notes && <p>{p.notes}</p>}
                {matching === r.id ? (
                  <Match request={r} prepare={prepare} cancel={() => setMatching('')} />
                ) : (
                  <Button onClick={() => setMatching(r.id)}>Match route</Button>
                )}
              </article>
            );
          })}
        {!group && (
          <p>Select a corridor to see travel days and match riders to a published service.</p>
        )}
      </DirectoryPanel>
    </div>
  );
}

function Match({
  request,
  prepare,
  cancel,
}: {
  request: Request;
  prepare: Prepare;
  cancel: () => void;
}) {
  const { session } = useAuth();
  const [routeId, setRouteId] = useState('');
  const [selected, setSelected] = useState({ outbound: '', return: '' });
  const routes = useQuery(
    (signal) =>
      pricingPages<components['schemas']['Route']>(async (cursor) => {
        const r = await session.client.GET('/v1/ops/routes', {
          params: { header: opsHeaders, query: { limit: 100, cursor } },
          signal,
        });
        if (r.error) throw new Error(r.error.error.message);
        return r.data;
      }),
    [session],
  );
  const route = routes.data?.find((r) => !r.archived && r.id === routeId);
  const pricing = useStandbyPricing(routeId);
  const data = pricing.data?.routeId === routeId ? pricing.data : null;
  const choices = new Map<string, { leg: Leg; label: string }>();
  for (const schedule of data?.schedules ?? []) {
    if (schedule.effectiveTo && schedule.effectiveTo < new Date().toISOString().slice(0, 10))
      continue;
    if (!schedule.weekdays.some((d) => request.preferences.travelDays.includes(d))) continue;
    for (const fare of data?.fares ?? []) {
      if (
        !fare.journey ||
        !fare.pickupOccurrenceId ||
        !fare.dropoffOccurrenceId ||
        fare.patternVersionId !== schedule.patternVersionId
      )
        continue;
      if (fare.effectiveTo && Date.parse(fare.effectiveTo) <= Date.now()) continue;
      const leg = {
        direction: fare.journey.direction,
        patternVersionId: schedule.patternVersionId,
        scheduleId: schedule.id,
        pickupOccurrenceId: fare.pickupOccurrenceId,
        dropoffOccurrenceId: fare.dropoffOccurrenceId,
      };
      const label = [
        schedule.localDeparture,
        fare.journey.pickup + ' → ' + fare.journey.dropoff,
        schedule.weekdays.map((d) => weekdays[d - 1]).join(', '),
        'from ' + schedule.effectiveFrom,
      ].join(' · ');
      choices.set(JSON.stringify(leg), { leg, label });
    }
  }
  const outbound = choices.get(selected.outbound),
    inbound = choices.get(selected.return);
  const missing = !['outbound', 'return'].every((d) =>
    [...choices.values()].some((v) => v.leg.direction === d),
  );
  return (
    <div className="demand-match">
      {routes.error ? (
        <ErrorState message={routes.error} retry={routes.retry} />
      ) : (
        <label>
          Published service
          <select
            value={routeId}
            onChange={(e) => {
              setRouteId(e.target.value);
              setSelected({ outbound: '', return: '' });
            }}
          >
            <option value="">Choose a route</option>
            {routes.data
              ?.filter((r) => !r.archived)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {route &&
        (pricing.error ? (
          <ErrorState message={pricing.error} retry={pricing.retry} />
        ) : pricing.loading ? (
          <LoadingRows />
        ) : missing ? (
          <p role="status">
            Set up both departures and stop fares for these travel days in{' '}
            <Link to="/network?step=schedules">Network</Link> first.
          </p>
        ) : (
          (['outbound', 'return'] as const).map((direction) => (
            <label key={direction}>
              {direction === 'outbound' ? 'Outbound service' : 'Return service'}
              <select
                value={selected[direction]}
                onChange={(e) => setSelected({ ...selected, [direction]: e.target.value })}
              >
                <option value="">Select stops and time</option>
                {[...choices]
                  .filter(([, choice]) => choice.leg.direction === direction)
                  .sort((a, b) => a[1].label.localeCompare(b[1].label))
                  .map(([key, c]) => (
                    <option key={key} value={key}>
                      {c.label}
                    </option>
                  ))}
              </select>
            </label>
          ))
        ))}
      <div className="rk-actions">
        <Button onClick={cancel}>Cancel</Button>
        <Button
          appearance="primary"
          disabled={!route || !outbound || !inbound || pricing.loading || !!pricing.error}
          onClick={() => {
            if (!route || !outbound || !inbound) return;
            prepare({
              id: request.id,
              riderId: request.riderId,
              riderName: request.riderName,
              createdAt: request.createdAt,
              routeName: route.name,
              state: 'submitted',
              offer: null,
              travelDays: request.preferences.travelDays,
              selection: {
                plan: request.preferences.plan,
                routeId,
                legs: [outbound.leg, inbound.leg],
                useCredit: false,
              },
            });
          }}
        >
          Review offer
        </Button>
      </div>
    </div>
  );
}
