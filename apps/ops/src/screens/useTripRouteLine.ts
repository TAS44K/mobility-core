import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { opsHeaders } from '../api/session';
import type { MapPoint } from '../components/map-types';
import type { components } from '../generated/api';

type Stops = components['schemas']['StopOccurrence'][];
type RouteLine = { source: 'geometry' | 'stops' | 'unavailable'; points: MapPoint[] };

function orderedStops(stops?: Stops): RouteLine {
  const points = [...(stops ?? [])]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((stop) => stop.location);
  const first = points[0];
  return first &&
    points.some((point) => point.latitude !== first.latitude || point.longitude !== first.longitude)
    ? { source: 'stops', points }
    : { source: 'unavailable', points: [] };
}

export function useTripRouteLine(
  patternId?: string | null,
  versionId?: string | null,
  tripStops?: Stops,
  refreshId = 0,
) {
  const { session } = useAuth();
  const [result, setResult] = useState<{
    patternId: string;
    versionId: string;
    line: RouteLine;
  } | null>(null);
  const fallback = useMemo(() => orderedStops(tripStops), [tripStops]);
  useEffect(() => {
    setResult(null);
    if (!patternId || !versionId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    async function read(pattern: string, version: string): Promise<RouteLine> {
      const response = await session.client.GET(
        '/v1/ops/route-patterns/{id}/versions/{versionId}',
        {
          params: { path: { id: pattern, versionId: version }, header: opsHeaders },
          signal,
        },
      );
      const record = response.data?.data;
      if (!record) return { source: 'unavailable', points: [] };
      if (record.geometryId) {
        try {
          const geometry = await session.client.GET('/v1/route-geometries/{id}', {
            params: { path: { id: record.geometryId }, header: opsHeaders },
            signal,
          });
          const points = geometry.data?.data.points;
          if (points && points.length >= 2) return { source: 'geometry', points };
        } catch {
          // Recorded stops remain usable when the geometry service is unavailable.
        }
      }
      return orderedStops(record.stops);
    }
    void read(patternId, versionId)
      .catch((): RouteLine => ({ source: 'unavailable', points: [] }))
      .then((line) => {
        if (!signal.aborted) setResult({ patternId, versionId, line });
      });
    return () => controller.abort();
  }, [session, patternId, versionId, refreshId]);
  if (result && result.patternId === patternId && result.versionId === versionId)
    return result.line.source === 'unavailable' ? fallback : result.line;
  return !versionId && tripStops ? fallback : null;
}
