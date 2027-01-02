import { act, render, screen, waitFor } from '@testing-library/react';
import * as maplibregl from 'maplibre-gl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveMap } from './LiveMap';
import { addMapFullscreen } from './map-fullscreen';

vi.mock('./map-fullscreen', () => ({ addMapFullscreen: vi.fn() }));

const maps = vi.hoisted(() => {
  const instances: MockMap[] = [];
  const events: string[] = [];
  class MockMap {
    handlers = new Map<string, ((detail?: unknown) => void)[]>();
    sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
    layers = new Set<string>();
    setStyle = vi.fn();
    addControl = vi.fn();
    jumpTo = vi.fn();
    fitBounds = vi.fn();
    remove = vi.fn();
    canvas = document.createElement('div');
    getCanvasContainer = () => this.canvas;
    getCenter = () => ({ lat: 5.6, wrap: () => ({ lng: -0.18 }) });
    getZoom = () => 12;
    getBearing = () => 0;
    getPitch = () => 0;
    getCanvas = () => ({ style: { cursor: '' } });
    queryRenderedFeatures = () => [];
    constructor(public options: { style: unknown }) {
      events.push('map');
      instances.push(this);
    }
    on(event: string, layerOrHandler: string | (() => void), handler?: () => void) {
      const callback = typeof layerOrHandler === 'function' ? layerOrHandler : handler!;
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), callback]);
    }
    emit(event: string, detail?: unknown) {
      for (const handler of this.handlers.get(event) ?? []) handler(detail);
    }
    addSource(id: string) {
      this.sources.set(id, { setData: vi.fn() });
    }
    addLayer(layer: { id: string }) {
      this.layers.add(layer.id);
    }
    getLayer(id: string) {
      return this.layers.has(id);
    }
    getSource(id: string) {
      return this.sources.get(id);
    }
  }
  class MockMarker {
    element = document.createElement('div');
    getElement = () => this.element;
    position!: [number, number];
    dragEnd = () => {};
    constructor(public options: { draggable: boolean }) {}
    setLngLat(coords: [number, number]) {
      this.position = coords;
      return this;
    }
    getLngLat() {
      return { wrap: () => ({ lng: this.position[0], lat: this.position[1] }) };
    }
    addTo(map: MockMap) {
      map.canvas.appendChild(this.element);
      pins.push(this);
      return this;
    }
    on(event: string, fn: () => void) {
      if (event === 'dragend') this.dragEnd = fn;
    }
    remove() {
      this.element.remove();
    }
  }
  const pins: MockMarker[] = [];
  return { events, instances, MockMap, MockMarker, pins };
});

vi.mock('maplibre-gl', () => ({
  Map: maps.MockMap,
  Marker: maps.MockMarker,
  NavigationControl: class {},
  AttributionControl: class {},
  LngLatBounds: class {
    extend() {}
  },
  addProtocol: vi.fn(),
  setWorkerUrl: vi.fn(() => maps.events.push('worker')),
}));
vi.mock('pmtiles', () => ({
  Protocol: class {
    tile = vi.fn();
  },
}));

describe('live map degradation', () => {
  beforeEach(() => {
    maps.events.length = 0;
    maps.instances.length = 0;
    maps.pins.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ mapTiles: { styleUrl: 'https://tiles.example/style.json' } }),
      }),
    );
  });

  it('configures a bundled worker before creating the map', async () => {
    render(<LiveMap markers={[]} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    expect(maplibregl.setWorkerUrl).toHaveBeenCalledWith(expect.stringContaining('worker'));
    expect(maps.events).toEqual(['worker', 'map']);
    expect(addMapFullscreen).not.toHaveBeenCalled();
  });

  it('enlarges the whole HQ map shell and keeps the instance when positions change', async () => {
    const { rerender } = render(<LiveMap fullscreen markers={[]} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const shell = screen.getByLabelText('Live vehicle map').parentElement;
    expect(addMapFullscreen).toHaveBeenCalledWith(maps.instances[0], shell);
    rerender(<LiveMap fullscreen markers={[{ id: 'bus', latitude: 5.6, longitude: -0.2 }]} />);
    expect(addMapFullscreen).toHaveBeenCalledTimes(1);
    expect(maps.instances).toHaveLength(1);
  });

  it('updates a single stop pin, consumes its drag and only zooms for new focus requests', async () => {
    const focus = { latitude: 5.6, longitude: -0.2 };
    const moved = { latitude: 5.62, longitude: -0.19 };
    const onMove = vi.fn(),
      latest = vi.fn(),
      onMapClick = vi.fn();
    const { rerender } = render(<LiveMap markers={[]} stopPin={{ point: focus, focus, onMove }} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    expect(screen.getByLabelText('Stop placement map')).toBeInTheDocument();
    expect(maps.pins).toHaveLength(0);
    act(() => {
      map.emit('style.load');
      map.emit('idle');
    });
    const pin = maps.pins[0];
    expect(pin.element).toHaveAttribute('aria-label', 'Stop pin');
    expect(pin.options.draggable).toBe(true);
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [-0.2, 5.6], zoom: 15 });
    rerender(
      <LiveMap
        markers={[]}
        stopPin={{ point: focus, focus, onMove: latest }}
        onMapClick={onMapClick}
      />,
    );
    pin.element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    pin.setLngLat([-0.19, 5.62]).dragEnd();
    const click = {
      originalEvent: new MouseEvent('click'),
      lngLat: { lat: 5.64, wrap: () => ({ lng: -0.19 }) },
    };
    map.emit('click', click);
    expect(onMapClick).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith(moved);
    rerender(
      <LiveMap
        markers={[]}
        stopPin={{ point: moved, focus, onMove: latest }}
        onMapClick={onMapClick}
      />,
    );
    expect(map.jumpTo).toHaveBeenCalledTimes(1);
    expect(maps.pins).toHaveLength(1);
    map.canvas.dispatchEvent(new Event('pointerdown'));
    map.emit('click', click);
    expect(onMapClick).toHaveBeenCalledWith({ latitude: 5.64, longitude: -0.19 });
    rerender(<LiveMap markers={[]} stopPin={{ point: moved, focus: moved, onMove: latest }} />);
    expect(map.jumpTo).toHaveBeenLastCalledWith({ center: [-0.19, 5.62], zoom: 15 });
    rerender(<LiveMap markers={[]} stopPin={{ point: null, onMove: latest }} />);
    expect(map.canvas.childElementCount).toBe(0);
  });

  it('restores the current pin after a basemap fallback without replaying old focus', async () => {
    const focus = { latitude: 5.6, longitude: -0.2 };
    const pin = { point: focus, focus, onMove: vi.fn() };
    const { rerender } = render(<LiveMap markers={[]} stopPin={pin} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    const reveal = () =>
      act(() => {
        map.emit('style.load');
        map.emit('idle');
      });
    reveal();
    act(() => map.emit('error'));
    expect(map.canvas.childElementCount).toBe(0);
    rerender(
      <LiveMap markers={[]} stopPin={{ ...pin, point: { latitude: 5.63, longitude: -0.21 } }} />,
    );
    reveal();
    expect(map.canvas.childElementCount).toBe(1);
    expect(maps.pins.at(-1)?.position).toEqual([-0.21, 5.63]);
    expect(map.jumpTo).toHaveBeenCalledTimes(1);
  });

  it('frames the separate suggestion when a style loads and clears only the preview on dismissal', async () => {
    const line = [
      { latitude: 5.5, longitude: -0.1 },
      { latitude: 5.6, longitude: -0.2 },
    ];
    const preview = [line[0], { latitude: 5.55, longitude: -0.14 }, line[1]];
    const { rerender } = render(<LiveMap markers={[]} line={line} previewLine={preview} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    act(() => map.emit('style.load'));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.layers.has('trotxi-road-preview')).toBe(true);
    act(() => map.emit('resize'));
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    map.fitBounds.mockClear();
    const source = map.sources.get('trotxi-road-preview')!;
    rerender(<LiveMap markers={[]} line={line} previewLine={[...preview].reverse()} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(source.setData).toHaveBeenCalledWith(
      expect.objectContaining({
        features: [
          expect.objectContaining({
            geometry: {
              type: 'LineString',
              coordinates: [
                [-0.2, 5.6],
                [-0.14, 5.55],
                [-0.1, 5.5],
              ],
            },
          }),
        ],
      }),
    );
    rerender(<LiveMap markers={[]} line={line} />);
    expect(source.setData).toHaveBeenLastCalledWith({ type: 'FeatureCollection', features: [] });
    expect(map.sources.get('trotxi-route-draft')!.setData).not.toHaveBeenCalled();
  });

  it('hides only the placeholder under a suggested road and restores the line on dismissal', async () => {
    const line = [5.55, 5.6, 5.65, 5.7].map((latitude) => ({ latitude, longitude: -0.2 }));
    const { rerender } = render(<LiveMap markers={[]} line={line} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    act(() => map.emit('style.load'));
    const draft = map.sources.get('trotxi-route-draft')!;
    rerender(<LiveMap markers={[]} line={line} previewEdge={1} previewLine={[line[1], line[2]]} />);
    expect(draft.setData.mock.lastCall?.[0].features).toMatchObject([
      {
        geometry: {
          coordinates: [
            [-0.2, 5.55],
            [-0.2, 5.6],
          ],
        },
      },
      {
        geometry: {
          coordinates: [
            [-0.2, 5.65],
            [-0.2, 5.7],
          ],
        },
      },
    ]);
    rerender(<LiveMap markers={[]} line={line} />);
    expect(draft.setData.mock.lastCall?.[0].features).toHaveLength(1);
  });

  it('numbers route visits and fits only the requested points until the selection changes', async () => {
    const bus = { id: 'bus', latitude: 5.9, longitude: -0.1 };
    const stop = {
      label: '3 · Central',
      id: 'visit',
      latitude: 5.5,
      longitude: -0.2,
      state: 'stop',
      stopNumber: 3,
    };
    const frame = [stop];
    const { rerender } = render(<LiveMap markers={[bus]} framePoints={[]} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    act(() => map.emit('style.load'));
    expect(map.layers.has('trotxi-stop-numbers')).toBe(false);
    const revisited = { ...stop, id: 'next', stopNumber: 9, label: '9 · Central' };
    rerender(<LiveMap markers={[bus, stop, revisited]} framePoints={frame} />);
    expect(map.layers.has('trotxi-stop-numbers')).toBe(true);
    expect(map.sources.get('trotxi-live-vehicles')!.setData).toHaveBeenCalledWith(
      expect.objectContaining({
        features: expect.arrayContaining([
          expect.objectContaining({
            properties: expect.objectContaining({
              stopNumber: 3,
              label: '3 · Central / 9 · Central',
            }),
          }),
        ]),
      }),
    );
    expect(map.jumpTo).toHaveBeenCalledWith({ center: [-0.2, 5.5], zoom: 14 });
    rerender(<LiveMap markers={[bus]} framePoints={frame} />);
    expect(map.jumpTo).toHaveBeenCalledTimes(1);
    expect(map.fitBounds).not.toHaveBeenCalled();
    rerender(<LiveMap markers={[bus, stop]} framePoints={[stop, bus]} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('covers the map through bootstrap and tile loading, then keeps it visible during later updates', async () => {
    let release!: () => void;
    vi.stubGlobal(
      'fetch',
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, json: async () => ({}) });
        }),
    );
    const { container } = render(<LiveMap markers={[]} />);
    const canvas = screen.getByLabelText('Live vehicle map');
    expect(screen.getByRole('status')).toHaveTextContent('Loading map');
    expect(container.querySelector('.map-placeholder')).toBeNull();
    expect(canvas).toHaveAttribute('inert');
    await act(async () => release());
    const map = maps.instances[0];
    act(() => map.emit('style.load'));
    expect(canvas).toHaveAttribute('inert');
    act(() => map.emit('idle'));
    expect(canvas).not.toHaveAttribute('inert');
    act(() => map.emit('sourcedataloading'));
    expect(screen.queryByText('Loading map…')).toBeNull();
  });

  it('keeps position and route overlays when a tile fails after load', async () => {
    render(<LiveMap markers={[{ id: 'bus', latitude: 5.6, longitude: -0.2 }]} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    act(() => map.emit('style.load'));
    expect(map.sources.has('trotxi-live-vehicles')).toBe(true);
    expect(map.sources.has('trotxi-route-draft')).toBe(true);
    act(() => map.emit('error'));
    expect(screen.getByRole('status')).toHaveTextContent('Loading map');
    act(() => map.emit('idle'));
    expect(screen.getByRole('status')).toHaveTextContent('Loading map');
    act(() => map.emit('style.load'));
    act(() => map.emit('idle'));
    expect(screen.getByRole('status')).toHaveTextContent('Greater Accra');
    expect(screen.getByLabelText('Live vehicle map')).toBeInTheDocument();
    expect(map.remove).not.toHaveBeenCalled();
  });

  it('uses Greater Accra geography when flags cannot supply a basemap', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('flags unavailable')));
    render(<LiveMap markers={[{ id: 'bus', latitude: 5.6, longitude: -0.2 }]} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    expect(maps.instances[0].options.style).toMatchObject({
      version: 8,
      sources: { openmaptiles: { type: 'vector', maxzoom: 12 } },
    });
    act(() => maps.instances[0].emit('style.load'));
    expect(maps.instances[0].sources.has('trotxi-live-vehicles')).toBe(true);
    act(() => maps.instances[0].emit('idle'));
    expect(screen.getByRole('status')).toHaveTextContent('Greater Accra');
  });

  it('retains overlays on the regional basemap after the configured style fails', async () => {
    render(<LiveMap markers={[{ id: 'bus', latitude: 5.6, longitude: -0.2 }]} />);
    await waitFor(() => expect(maps.instances).toHaveLength(1));
    const map = maps.instances[0];
    act(() => map.emit('error'));
    expect(map.setStyle).toHaveBeenCalledWith(
      expect.objectContaining({
        sources: { openmaptiles: expect.objectContaining({ type: 'vector' }) },
      }),
      { diff: false },
    );
    // The original style never emits the map-lifetime `load` event after
    // failing. Its replacement still emits `style.load`.
    act(() => map.emit('style.load'));
    expect(map.sources.has('trotxi-live-vehicles')).toBe(true);
    act(() => map.emit('idle'));
    expect(screen.getByRole('status')).toHaveTextContent('Greater Accra');
  });
});
