import { useState } from 'react';
import type { components } from '../generated/api';
import { timetableFacts } from './route-timetable';
import { RouteDraftNotice } from './RouteDraftNotice';

type S = components['schemas'];

export function NewRouteSetup({
  routes,
  patterns,
  schedules,
  initialRouteId,
  close,
  apply,
}: {
  routes: S['Route'][];
  patterns: S['Pattern'][];
  schedules: S['Schedule'][];
  initialRouteId?: string;
  close: () => void;
  apply: (source: S['Route']) => void;
}) {
  const [id, setId] = useState(initialRouteId ?? '');
  const sources = routes.filter((r) => !r.archived);
  const source = sources.find((r) => r.id === id);
  const versions = new Set(
    patterns
      .filter((p) => p.routeId === source?.id && p.publishedVersionId)
      .map((p) => p.publishedVersionId),
  );
  const day = new Date().toISOString().slice(0, 10);
  const current = schedules.filter(
    (s) =>
      versions.has(s.patternVersionId) &&
      s.effectiveFrom <= day &&
      (!s.effectiveTo || s.effectiveTo >= day),
  );
  const facts = timetableFacts(current);
  return (
    <RouteDraftNotice
      title="Configure the new draft"
      context="Routes & stops · Draft workflow"
      fields={[
        [
          'Source route',
          <select
            className="rk-route-source-select"
            aria-label="Source route"
            value={source?.id ?? ''}
            onChange={(e) => setId(e.target.value)}
          >
            <option value="">Choose an active route</option>
            {sources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>,
        ],
        [
          'Source operating window',
          source
            ? current.length
              ? facts[0][1] + ' · ' + facts[1][1]
              : 'No scheduled departures'
            : '—',
        ],
        ['Settings to copy', 'Route name, description and driver request preference.'],
      ]}
      guidance="Applying copies these settings. Add stops and departures separately."
      closeLabel="Close route setup"
      close={close}
      actions={
        <>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="button" disabled={!source} onClick={() => source && apply(source)}>
            Use route settings
          </button>
        </>
      }
    />
  );
}
