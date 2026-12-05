import { lazy, Suspense, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LiveMapProps, MapMarker } from '../components/map-types';
import { OpsArtwork } from '../components/OpsArtwork';
import { RouteDraftNotice } from './RouteDraftNotice';
import { projectedRuns, useDirectoryActivity } from './directory-activity';
import './route-map-layers.css';

const LiveMap = lazy(() =>
  import('../components/LiveMap').then((module) => ({ default: module.LiveMap })),
);

const choices = [
  { key: 'stops', name: 'Stop markers', description: 'Show the existing stop locations.' },
  { key: 'vehicles', name: 'Vehicle markers', description: 'Show the current vehicle markers.' },
  { key: 'places', name: 'Place labels', description: 'Show geographic place names.' },
] as const;

const allLayers = { stops: true, vehicles: true, places: true };

type MapProps = Pick<LiveMapProps, 'line' | 'onMapClick' | 'mapView'> & {
  stops: MapMarker[] | null;
};

function describeMarkers(name: string, rows: MapMarker[] | null, visible: boolean) {
  if (!visible) return name + ' hidden';
  return rows === null ? name + ' unavailable' : name + ' shown: ' + rows.length;
}

export function RoutePlanningMap({
  stops,
  vehicles,
  ...mapProps
}: MapProps & { vehicles: MapMarker[] | null }) {
  const [layers, setLayers] = useState(allLayers);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const markers = [
    ...(layers.stops ? (stops ?? []) : []).map((s) => ({
      ...s,
      id: 'stop:' + s.id,
      state: 'stop',
    })),
    ...(layers.vehicles ? (vehicles ?? []) : []).map((v) => ({ ...v, id: 'vehicle:' + v.id })),
  ];
  const control = (
    <div className="rk-map-layer-controls rk-route-layer-control">
      <button
        type="button"
        aria-label="Map layers"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <OpsArtwork name="map-layers" workspace="home" />
      </button>
    </div>
  );
  return (
    <>
      <Suspense
        fallback={
          <div className="live-map-shell">
            {control}
            <div className="map-loading">Opening network map…</div>
          </div>
        }
      >
        <LiveMap
          {...mapProps}
          markers={markers}
          positionsAvailable={stops !== null && vehicles !== null}
          placeLabels={layers.places}
          layerControl={control}
        />
      </Suspense>
      <p className="rk-route-map-summary" aria-label="Visible map layers" role="status">
        {[
          describeMarkers('Stop markers', stops, layers.stops),
          describeMarkers('Vehicle markers', vehicles, layers.vehicles),
          layers.places ? 'Place labels shown' : 'Place labels hidden',
        ].join('. ')}
      </p>
      {open &&
        createPortal(
          <RouteDraftNotice
            title="Map layers"
            context="Route planning · Map appearance"
            closeLabel="Close map layers"
            close={close}
            guidance="Map appearance only. Route, stop and vehicle records are unchanged."
            actions={
              <>
                <button type="button" onClick={close}>
                  Done
                </button>
                <button type="button" onClick={() => setLayers(allLayers)}>
                  Show all layers
                </button>
              </>
            }
          >
            <div className="rk-route-layer-options">
              {choices.map(({ key, name, description }) => (
                <button
                  key={key}
                  type="button"
                  role="switch"
                  aria-label={name}
                  aria-checked={layers[key]}
                  onClick={() => setLayers((previous) => ({ ...previous, [key]: !previous[key] }))}
                >
                  <span className="rk-route-layer-name">{name}</span>
                  <span className="rk-route-layer-description">{description}</span>
                  <span className="rk-route-layer-badge" aria-hidden="true">
                    {layers[key] ? 'On' : 'Off'}
                  </span>
                </button>
              ))}
            </div>
          </RouteDraftNotice>,
          document.body,
        )}
    </>
  );
}

export function SetupRouteMap({ patternId, ...mapProps }: MapProps & { patternId?: string }) {
  const board = useDirectoryActivity();
  const vehicles =
    board.data && !board.error
      ? projectedRuns(
          patternId ? board.data.filter((run) => run.patternId === patternId) : board.data,
        )
      : null;
  return <RoutePlanningMap {...mapProps} vehicles={vehicles} />;
}
