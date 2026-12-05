import { useState } from 'react';
import { opsHeaders } from '../api/session';
import { collectPages } from '../api/read-pages';
import { useAuth } from '../auth/AuthContext';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
import './operator-fleet.css';

type Asset = components['schemas']['OperatorFleetAsset'];
export function OperatorFleet({
  appearance,
  toggleAppearance,
}: {
  appearance: 'light' | 'dark';
  toggleAppearance: () => void;
}) {
  const { session } = useAuth();
  const [tab, setTab] = useState<'Vehicles' | 'Routes'>('Vehicles');
  const summary = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/ops/my-fleet', {
        params: { header: opsHeaders },
        signal,
      });
      if (r.error) throw new Error(r.error.error.message);
      return r.data.data;
    },
    [session],
  );
  const assets = useQuery(
    (signal) =>
      collectPages<Asset>(async (cursor) => {
        const endpoint =
          tab === 'Vehicles' ? '/v1/ops/my-fleet/vehicles' : '/v1/ops/my-fleet/routes';
        const r = await session.client.GET(endpoint, {
          params: { header: opsHeaders, query: { limit: 100, cursor } },
          signal,
        });
        if (r.error) throw new Error(r.error.error.message);
        return r.data;
      }),
    [session, tab],
    !!summary.data && !summary.error,
  );
  const company = summary.error ? null : summary.data;
  const message = summary.error || assets.error;
  return (
    <main className="operator-fleet" aria-label="My fleet">
      <header>
        <div>
          <small>Operating partner · Observer</small>
          <h1>{company?.name ?? 'My fleet'}</h1>
        </div>
        <div>
          <button type="button" onClick={toggleAppearance}>
            Switch to {appearance === 'dark' ? 'light' : 'dark'}
          </button>
          <button type="button" onClick={() => void session.logout()}>
            Sign out
          </button>
        </div>
      </header>
      {message && (
        <p role="alert">
          {message}{' '}
          <button
            type="button"
            onClick={() => {
              summary.retry();
              assets.retry();
            }}
          >
            Retry
          </button>
        </p>
      )}
      {summary.loading && !company && <p role="status">Loading your fleet…</p>}
      {company && (
        <>
          <dl>
            {[
              ['Owned vehicles', company.ownedVehicles],
              ['Operated routes', company.operatedRoutes],
              ['Active trips', company.activeTrips],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <nav aria-label="Fleet records">
            {(['Vehicles', 'Routes'] as const).map((label) => (
              <button
                type="button"
                key={label}
                aria-pressed={tab === label}
                onClick={() => setTab(label)}
              >
                {label}
              </button>
            ))}
          </nav>
          <section aria-label={tab}>
            <h2>{tab === 'Vehicles' ? 'Owned vehicles' : 'Operated routes'}</h2>
            {assets.loading && !assets.data && <p role="status">Loading records…</p>}
            {!assets.error && assets.data?.length === 0 && (
              <p>
                {tab === 'Vehicles'
                  ? 'No owned vehicles recorded.'
                  : 'No operated routes recorded.'}
              </p>
            )}
            {!assets.error && (
              <ul>
                {assets.data?.map((row) => (
                  <li key={row.id}>
                    <div>
                      <strong>{row.name}</strong>
                      {row.label && <span>{row.label}</span>}
                      {tab === 'Routes' && row.publishedDirections && (
                        <details>
                          <summary>Published stops</summary>
                          {row.publishedDirections.length === 0 && (
                            <p>No stop sequence is currently in effect.</p>
                          )}
                          {row.publishedDirections.map(({ direction, stops }) => (
                            <div key={direction}>
                              <strong>{direction === 'outbound' ? 'Outbound' : 'Return'}</strong>
                              <ol>
                                {stops.map((stop, index) => (
                                  <li key={index}>{stop.name}</li>
                                ))}
                              </ol>
                            </div>
                          ))}
                        </details>
                      )}
                    </div>
                    <div>
                      {row.seats !== null && <span>{row.seats} seats</span>}
                      <span>{row.running ? 'Trip in progress' : 'No active trip'}</span>
                      <span>
                        {row.nextDeparture
                          ? 'Next departure · ' +
                            new Intl.DateTimeFormat('en-GB', {
                              timeZone: 'Africa/Accra',
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            }).format(new Date(row.nextDeparture))
                          : 'No future departure recorded'}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
