import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import { accraReferenceStyle, readAccraReference } from './accra-reference';
import { useEffect, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { setMapCreditDefault } from './map-credits';
import { routePlaceLabels } from './route-place-labels';
import { MapLoading } from './MapLoading';
import { OpsArtwork } from './OpsArtwork';
import { mapStyleFromBootstrap } from '../api/map-config';
const apiBaseUrl = String(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

import type { LiveMapProps, MapMarker as Marker, MapPoint as Point } from './map-types';

const sourceId = 'trotxi-live-vehicles';
const routeSourceId = 'trotxi-route-draft';
const emptyLine: Point[] = [];
const noMarkers: Marker[] = [];
let protocolReady = false;
let workerReady = false;

// A loop can visit the same platform twice. Keep one readable pin and list all visits on click.
function groupVisits(markers: Marker[]) {
  if (!markers.some((marker) => marker.stopNumber !== undefined)) return markers;
  const pins = new Map<string, Marker>();
  return markers.flatMap((marker) => {
    if (marker.stopNumber === undefined) return [marker];
    const key = marker.latitude + ',' + marker.longitude;
    const existing = pins.get(key);
    if (existing) {
      existing.label = [existing.label, marker.label].filter(Boolean).join(' / ');
      return [];
    }
    const pin = { ...marker };
    pins.set(key, pin);
    return [pin];
  });
}

function asGeoJson(markers: Marker[]) {
  return {
    type: 'FeatureCollection',
    features: groupVisits(markers).map((marker) => ({
      type: 'Feature',
      id: marker.id,
      geometry: { type: 'Point', coordinates: [marker.longitude, marker.latitude] },
      properties: {
        label: marker.label ?? 'Vehicle',
        state: marker.state ?? 'live',
        ...(marker.stopNumber !== undefined ? { stopNumber: marker.stopNumber } : {}),
      },
    })),
  };
}

function ensureStopNumbers(instance: MapLibreMap, markers: Marker[]) {
  const id = 'trotxi-stop-numbers';
  if (!markers.some((marker) => marker.stopNumber !== undefined) || instance.getLayer(id)) return;
  instance.addLayer({
    id,
    type: 'symbol',
    source: sourceId,
    filter: ['has', 'stopNumber'],
    layout: {
      'text-field': ['to-string', ['get', 'stopNumber']],
      'text-font': ['Noto Sans Medium'],
      'text-size': 12,
      'text-padding': 1,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#ffffff' },
  });
}

function asLineGeoJson(points: Point[]) {
  return {
    type: 'FeatureCollection',
    features:
      points.length < 2
        ? []
        : [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: points.map((point) => [point.longitude, point.latitude]),
              },
              properties: {},
            },
          ],
  };
}

function frameLine(instance: MapLibreMap, points: Point[]) {
  if (points.length === 1) {
    instance.jumpTo({ center: [points[0].longitude, points[0].latitude], zoom: 14 });
  } else if (points.length > 1) {
    const bounds = new maplibregl.LngLatBounds();
    for (const point of points) bounds.extend([point.longitude, point.latitude]);
    instance.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
  }
}

export function LiveMap({
  markers,
  line = emptyLine,
  framePoints,
  onMapClick,
  positionsAvailable = true,
  layerControl,
  placeLabels,
  mapView,
}: LiveMapProps) {
  const [layerMenu, setLayerMenu] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true),
    [showLine, setShowLine] = useState(true);
  const visibleMarkers = showMarkers ? markers : noMarkers,
    visibleLine = showLine ? line : emptyLine;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const routePopup = useRef<maplibregl.Popup | null>(null);
  useEffect(() => {
    routePopup.current?.remove();
    routePopup.current = null;
  }, [framePoints]);
  const lastCamera = useRef(mapView?.initial);
  const notifyCamera = useRef(mapView?.changed);
  notifyCamera.current = mapView?.changed;
  const framedLine = useRef<Point[] | null>(null);
  const currentPlaces = useRef(placeLabels);
  currentPlaces.current = placeLabels;
  const applyPlaces = useRef(routePlaceLabels());
  useEffect(() => {
    if (map.current) applyPlaces.current(map.current, placeLabels);
  }, [placeLabels]);
  const clickHandler = useRef(onMapClick);
  clickHandler.current = onMapClick;
  const currentMarkers = useRef(visibleMarkers);
  currentMarkers.current = visibleMarkers;
  const currentFrame = useRef(framePoints);
  currentFrame.current = framePoints;
  const currentLine = useRef(visibleLine);
  currentLine.current = visibleLine;
  const [bootstrap, setBootstrap] = useState<unknown>(null);
  const [configReady, setConfigReady] = useState(false);
  const [usingReference, setUsingReference] = useState(false);
  const [referenceFailed, setReferenceFailed] = useState(false);
  const [appearance, setAppearance] = useState<'dark' | 'light'>(() =>
    document.querySelector('[data-theme]')?.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light',
  );
  const styleUrl = mapStyleFromBootstrap(bootstrap, appearance);
  const styleKey = appearance + ':' + (styleUrl ?? 'reference');
  const [readyStyle, setReadyStyle] = useState<string | null>(null);
  const [failedStyle, setFailedStyle] = useState<string | null>(null);
  const ready = readyStyle === styleKey;
  const failed = failedStyle === styleKey;

  useEffect(() => {
    const root = document.querySelector('[data-theme]');
    if (!root) return;
    const observer = new MutationObserver(() => {
      setAppearance(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${apiBaseUrl}/bootstrap`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    })
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error('map_config_unavailable')),
      )
      .then((body: unknown) => {
        // GET /bootstrap is a public object, not a {data: ...} envelope.
        const style = mapStyleFromBootstrap(body, appearance);
        if (!style) throw new Error('map_style_unavailable');
        setBootstrap(body);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setBootstrap(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setConfigReady(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!container.current || !configReady || failed) return;
    setReadyStyle(null);
    setFailedStyle(null);
    setUsingReference(!styleUrl);
    setReferenceFailed(false);
    if (!workerReady) {
      // Bundle MapLibre's ESM worker before the first map creates one. Vite's
      // hashed production chunks cannot resolve its default relative URL.
      maplibregl.setWorkerUrl(workerUrl);
      workerReady = true;
    }
    if (!protocolReady) {
      const protocol = new Protocol();
      maplibregl.addProtocol('pmtiles', protocol.tile);
      maplibregl.addProtocol('trotxi-reference', readAccraReference);
      protocolReady = true;
    }
    let instance: MapLibreMap;
    try {
      instance = new maplibregl.Map({
        container: container.current,
        style: styleUrl ?? accraReferenceStyle(appearance),
        center: lastCamera.current
          ? [lastCamera.current.center.longitude, lastCamera.current.center.latitude]
          : [-0.187, 5.6037],
        zoom: lastCamera.current?.zoom ?? 11,
        bearing: lastCamera.current?.bearing ?? 0,
        pitch: lastCamera.current?.pitch ?? 0,
        attributionControl: false,
      });
    } catch {
      setFailedStyle(styleKey);
      return;
    }
    if (lastCamera.current) framedLine.current = currentLine.current;
    if (notifyCamera.current) {
      const recordCamera = () => {
        const center = instance.getCenter();
        const view = {
          center: { latitude: center.lat, longitude: center.wrap().lng },
          zoom: instance.getZoom(),
          bearing: instance.getBearing(),
          pitch: instance.getPitch(),
        };
        lastCamera.current = view;
        notifyCamera.current?.(view);
      };
      instance.on('moveend', recordCamera);
      instance.on('idle', recordCamera);
    }
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    instance.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    const releaseCredits = setMapCreditDefault(
      container.current.querySelector('details.maplibregl-ctrl-attrib'),
    );
    let recovered = !styleUrl;
    let styleLoaded = false;
    const reveal = () => {
      if (styleLoaded) setReadyStyle(styleKey);
    };
    instance.on('idle', reveal);
    // setStyle removes all earlier overlays. Restore current geometry on each style.
    instance.on('style.load', () => {
      styleLoaded = true;
      applyPlaces.current(instance, currentPlaces.current);
      if (instance.getSource(routeSourceId)) return;
      instance.addSource(routeSourceId, {
        type: 'geojson',
        data: asLineGeoJson(currentLine.current),
      });
      instance.addLayer({
        id: routeSourceId,
        type: 'line',
        source: routeSourceId,
        paint: { 'line-color': '#bc783c', 'line-width': 5, 'line-opacity': 0.9 },
      });
      instance.addSource(sourceId, { type: 'geojson', data: asGeoJson(currentMarkers.current) });
      instance.addLayer({
        id: `${sourceId}-halo`,
        type: 'circle',
        source: sourceId,
        paint: {
          'circle-radius': ['case', ['has', 'stopNumber'], 15, 12],
          'circle-color': '#ffffff',
          'circle-opacity': 0.9,
        },
      });
      instance.addLayer({
        id: sourceId,
        type: 'circle',
        source: sourceId,
        paint: {
          'circle-radius': ['case', ['has', 'stopNumber'], 12, 7],
          'circle-color': [
            'match',
            ['get', 'state'],
            'stop',
            '#66527c',
            'stale_gps',
            '#c2513d',
            'unassigned',
            '#c98518',
            '#3d6751',
          ],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#17151b',
        },
      });
      ensureStopNumbers(instance, currentMarkers.current);
      if (!notifyCamera.current || framedLine.current !== currentLine.current) {
        frameLine(
          instance,
          currentFrame.current ?? [...currentLine.current, ...currentMarkers.current],
        );
        framedLine.current = currentLine.current;
      }
    });
    instance.on('click', sourceId, (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      const popup = new maplibregl.Popup({ offset: 12 })
        .setLngLat(feature.geometry.coordinates as [number, number])
        .setText(String(feature.properties?.label ?? 'Vehicle'))
        .addTo(instance);
      if (currentFrame.current) routePopup.current = popup;
    });
    instance.on('mouseenter', sourceId, () => {
      instance.getCanvas().style.cursor = 'pointer';
    });
    instance.on('mouseleave', sourceId, () => {
      instance.getCanvas().style.cursor = '';
    });
    instance.on('click', (event) => {
      if (instance.queryRenderedFeatures(event.point, { layers: [sourceId] }).length) return;
      clickHandler.current?.({ latitude: event.lngLat.lat, longitude: event.lngLat.lng });
    });
    instance.on('error', (event) => {
      // A failing basemap must not erase the latest real positions or route.
      if (
        event &&
        'sourceId' in event &&
        (event.sourceId === sourceId || event.sourceId === routeSourceId)
      )
        return;
      if (recovered) {
        if (!styleLoaded) setFailedStyle(styleKey);
        setReferenceFailed(true);
        return;
      }
      recovered = true;
      styleLoaded = false;
      setReadyStyle(null);
      setUsingReference(true);
      try {
        instance.setStyle(accraReferenceStyle(appearance), { diff: false });
      } catch {
        setFailedStyle(styleKey);
      }
    });
    const resize =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => instance.resize());
    if (container.current) resize?.observe(container.current);
    map.current = instance;
    return () => {
      releaseCredits();
      resize?.disconnect();
      instance.remove();
      map.current = null;
    };
  }, [configReady, styleUrl, appearance, styleKey, failed]);

  useEffect(() => {
    const source = map.current?.getSource(sourceId) as GeoJSONSource | undefined;
    source?.setData(asGeoJson(visibleMarkers));
    if (source && map.current) ensureStopNumbers(map.current, visibleMarkers);
  }, [visibleMarkers]);

  useEffect(() => {
    const source = map.current?.getSource(routeSourceId) as GeoJSONSource | undefined;
    source?.setData(asLineGeoJson(visibleLine));
    if (source && map.current && (!notifyCamera.current || framedLine.current !== visibleLine)) {
      frameLine(map.current, framePoints ?? [...visibleLine, ...currentMarkers.current]);
      framedLine.current = visibleLine;
    }
  }, [visibleLine, framePoints]);

  if (failed) {
    return (
      <MapFallback
        markers={markers}
        available={positionsAvailable}
        routePlanning={!!layerControl}
      />
    );
  }
  return (
    <div className="live-map-shell">
      {ready &&
        (layerControl ?? (
          <div className="rk-map-layer-controls">
            <button
              type="button"
              aria-label="Map layers"
              aria-expanded={layerMenu}
              onClick={() => setLayerMenu(!layerMenu)}
            >
              <OpsArtwork name="map-layers" workspace="home" />
            </button>
            {layerMenu && (
              <fieldset>
                <legend>Map layers</legend>
                <label>
                  <input
                    type="checkbox"
                    checked={showMarkers}
                    onChange={(e) => setShowMarkers(e.target.checked)}
                  />{' '}
                  Locations
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={showLine}
                    onChange={(e) => setShowLine(e.target.checked)}
                  />{' '}
                  Route
                </label>
              </fieldset>
            )}
          </div>
        ))}
      <div
        className="live-map"
        inert={!ready}
        ref={container}
        aria-label={onMapClick ? 'Route drawing map' : 'Live vehicle map'}
      />
      {!ready && <MapLoading />}
      {ready && usingReference && (
        <div className="map-meta" role="status">
          {referenceFailed ? 'Some map details are unavailable.' : 'Greater Accra · reference map'}
        </div>
      )}
    </div>
  );
}

function MapFallback({
  markers,
  available,
  routePlanning,
}: {
  routePlanning?: boolean;
  markers: Marker[];
  available: boolean;
}) {
  return (
    <div className="map-placeholder">
      <div className="map-copy">
        <strong>
          {routePlanning
            ? 'Route planning map'
            : available
              ? markers.filter((marker) => marker.state !== 'stop').length + ' buses reporting'
              : 'Accra network'}
        </strong>
        <div className="muted">The map could not be loaded.</div>
      </div>
    </div>
  );
}
