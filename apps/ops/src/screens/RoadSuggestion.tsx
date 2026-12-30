import { Button } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { suggestRoad } from './suggest-road';
import { buildRouteGeometry } from './routeGeometry';
import type { MapPoint } from '../components/map-types';

type End = { id: string; location: MapPoint };
type Proposal = { key: string; line?: MapPoint[]; message?: string; distance?: string };

// Suggestions are transient. Only an explicit acceptance copies points into the draft.
export function useRoadSuggestion(
  enabled: boolean,
  leg: number,
  remaining: number,
  from?: End,
  to?: End,
) {
  const endpoints =
    from && to ? JSON.stringify([leg, from.id, from.location, to.id, to.location]) : '';
  const key = enabled ? endpoints : '';
  const [proposal, setProposal] = useState<Proposal>();
  const [manual, setManual] = useState('');
  const muted = manual !== '' && manual === key;
  useEffect(() => {
    setProposal(undefined);
    if (!key) return;
    if (muted || !from || !to) return;
    const controller = new AbortController();
    const start = from.location,
      end = to.location;
    const timer = window.setTimeout(() => {
      void suggestRoad(start, end, controller.signal)
        .then((points) => {
          if (controller.signal.aborted) return;
          const { points: line, stopDistancesMeters } = buildRouteGeometry(
            [{ location: start }, { location: end }],
            { 0: points },
          );
          const metres = stopDistancesMeters[1];
          const distance =
            metres < 1000 ? Math.round(metres) + ' m' : (metres / 1000).toFixed(1) + ' km';
          setProposal({ key, line, distance });
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            setProposal({
              key,
              message:
                error instanceof Error
                  ? error.message
                  : 'No suggestion available. Trace this leg manually.',
            });
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // A directory refresh may replace the stop objects while their coordinates stay the same.
  }, [key, muted]);
  const current = proposal?.key === key && !muted ? proposal : undefined;
  const tooLong = current?.line && current.line.length - 2 > remaining;
  return {
    enabled: !!key,
    line: tooLong ? undefined : current?.line,
    distance: current?.distance,
    error: tooLong ? 'This road exceeds the remaining route point limit.' : current?.message,
    muted,
    dismiss: () => setManual(endpoints),
    request: () => setManual(''),
  };
}

export function RoadSuggestion({
  road,
  accept,
  busy,
}: {
  road: ReturnType<typeof useRoadSuggestion>;
  accept: (points: MapPoint[]) => void;
  busy: boolean;
}) {
  if (!road.enabled) return null;
  if (road.muted)
    return (
      <Button type="button" onClick={road.request}>
        Suggest road
      </Button>
    );
  const path = road.line;

  return (
    <div className="rk-road-proposal rk-road-preview">
      <div>
        <strong>
          {path
            ? 'Suggested road · About ' + road.distance
            : road.error
              ? 'Trace manually'
              : 'Finding a road…'}
        </strong>
        <p role="status">
          {road.error ||
            (path
              ? 'Check the dashed path for turns, access and bus clearance before adding it to the draft.'
              : 'You can still draw the road on the map.')}
        </p>
      </div>
      <div className="rk-road-actions">
        {path && (
          <Button
            type="button"
            appearance="primary"
            disabled={busy}
            onClick={() => accept(path.slice(1, -1))}
          >
            Use suggested road
          </Button>
        )}
        <Button type="button" appearance="subtle" onClick={road.dismiss}>
          {road.error ? 'Dismiss' : 'Draw manually'}
        </Button>
      </div>
    </div>
  );
}

export function ClearLeg({
  count,
  disabled,
  clear,
}: {
  count: number;
  disabled: boolean;
  clear: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming)
    return (
      <Button type="button" disabled={disabled} onClick={() => setConfirming(true)}>
        Clear leg
      </Button>
    );
  return (
    <div className="rk-road-proposal">
      <strong>Clear this leg?</strong>
      <p>
        Remove {count} {count === 1 ? 'waypoint' : 'waypoints'} and reset the review. Both stops and
        other legs will stay in place.
      </p>
      <Button type="button" onClick={() => setConfirming(false)}>
        Keep path
      </Button>
      <Button type="button" disabled={disabled} onClick={clear}>
        Clear waypoints
      </Button>
    </div>
  );
}
