import { useMemo } from 'react';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import type { MapPoint, MapMarker } from '../components/map-types';
import { DirectoryMap } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';
import { RoutePlanningMap } from './RoutePlanningMap';
import './published-route-map.css';

type S = components['schemas'];

function validPoint(point: MapPoint) {
  return (
    Number.isFinite(point?.latitude) &&
    Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point?.longitude) &&
    Math.abs(point.longitude) <= 180
  );
}

type Props = {
  name?: string;
  pattern?: S['Pattern'];
  published: S['Pattern'][];
  version: S['PatternVersion'] | null;
  orderedStops: S['StopOccurrence'][] | null;
  catalogue: S['Stop'][] | null;
  vehicles: MapMarker[] | null;
  error: string;
  retry: () => void;
  showAll: boolean;
  onSelect: (id: string) => void;
  expanded: boolean;
  toggle: () => void;
};

export function PublishedRouteMap({
  name,
  pattern,
  published,
  version,
  orderedStops,
  catalogue,
  vehicles,
  error,
  retry,
  showAll,
  onSelect,
  expanded,
  toggle,
}: Props) {
  const { session } = useAuth();
  const geometryId = version?.geometryId;
  const versionId = version?.id;
  const geometry = useQuery<S['Geometry']>(
    async (signal) => {
      const response = await session.client.GET('/v1/route-geometries/{id}', {
        params: { path: { id: geometryId! }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      const data = response.data.data;
      if (
        data.id !== geometryId ||
        data.patternVersionId !== versionId ||
        !Array.isArray(data.points) ||
        !data.points.every(validPoint) ||
        !data.points.some(
          (p) => p.latitude !== data.points[0].latitude || p.longitude !== data.points[0].longitude,
        )
      ) {
        throw new Error('Route path unavailable.');
      }
      return data;
    },
    [session, geometryId, versionId],
    !!geometryId && !showAll,
  );
  const allStops = useMemo(
    () =>
      catalogue
        ?.filter((stop) => !stop.archived && validPoint(stop.location))
        .map((stop) => ({ id: stop.id, label: stop.name, ...stop.location })) ?? null,
    [catalogue],
  );
  const stops = useMemo(
    () =>
      orderedStops?.flatMap((stop, index) =>
        validPoint(stop.location)
          ? [
              {
                id: stop.id,
                label: index + 1 + ' · ' + stop.name,
                stopNumber: index + 1,
                ...stop.location,
              },
            ]
          : [],
      ) ?? null,
    [orderedStops],
  );
  const line =
    !showAll &&
    !geometry.error &&
    geometry.data &&
    geometry.data.id === geometryId &&
    geometry.data.patternVersionId === versionId
      ? geometry.data.points
      : undefined;

  const markers = showAll ? allStops : stops;
  const networkVehicles = showAll ? vehicles : null;
  const framePoints = useMemo(
    () => [...(line ?? []), ...(markers ?? []), ...(networkVehicles ?? [])],
    [line, markers, networkVehicles],
  );
  function notice() {
    if (!catalogue) return error ? 'Stop directory unavailable' : 'Loading routes…';
    if (!pattern && name) return 'No published direction';
    if (showAll || !pattern) return allStops?.length ? '' : 'No active stops';
    if (error) return 'Stops unavailable';
    if (!orderedStops) return 'Loading stops…';
    if (geometryId && geometry.error) return 'Route path unavailable';
    if (geometryId && !line) return 'Loading route path…';
    if (!orderedStops.length) return 'No published stops';
    if (!stops?.length) return 'No stop locations';
    if (orderedStops.length !== stops.length) return 'Some stop locations unavailable';
    if (!line) return 'No published path';
    return '';
  }
  const message = notice();
  const retryMap =
    !showAll && pattern && (error ? retry : geometryId && geometry.error ? geometry.retry : null);
  return (
    <DirectoryMap title="Route network · live">
      <div className="rk-route-map-tools">
        <div className="rk-route-map-context">
          <strong title={name}>{name ?? 'Route network'}</strong>
          <span role="status">{message}</span>
        </div>
        {retryMap && (
          <button type="button" onClick={retryMap}>
            Retry map
          </button>
        )}
        <select
          aria-label="Map direction"
          value={showAll ? '' : (pattern?.id ?? '')}
          disabled={!pattern}
          onChange={(event) => onSelect(event.target.value)}
        >
          {published.map((p) => (
            <option value={p.id} key={p.id}>
              {p.direction === 'outbound' ? 'Outbound' : 'Return'}
            </option>
          ))}
          <option value="">All stops</option>
        </select>
        <button
          type="button"
          aria-pressed={expanded}
          onClick={(event) => {
            const map = event.currentTarget.closest('.rk-directory-map');
            toggle();
            if (window.matchMedia('(max-width: 850px)').matches)
              requestAnimationFrame(() => map?.scrollIntoView({ block: 'start' }));
          }}
        >
          {expanded ? 'Collapse map' : 'Expand map'}
        </button>
      </div>
      <RoutePlanningMap stops={markers} vehicles={vehicles} line={line} framePoints={framePoints} />
    </DirectoryMap>
  );
}
