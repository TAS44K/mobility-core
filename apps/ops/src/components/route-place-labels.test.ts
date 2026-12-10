import type { Map as MapLibreMap, SymbolLayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { routePlaceLabels } from './route-place-labels';

describe('route map place names', () => {
  it('restores each style’s originally visible names independently from road and water labels', () => {
    const symbol = (id: string, sourceLayer: string, hidden = false): SymbolLayerSpecification => ({
      id,
      type: 'symbol',
      source: 'geography',
      'source-layer': sourceLayer,
      layout: { 'text-field': ['get', 'name'], ...(hidden ? { visibility: 'none' as const } : {}) },
    });
    let layers = [
      symbol('towns', 'place'),
      symbol('villages', 'place', true),
      symbol('road', 'transportation_name'),
      symbol('river', 'water_name'),
    ];
    const writes: [string, string][] = [];
    const map = {
      style: {},
      getStyle: () => ({ layers }),
      setLayoutProperty(id: string, _key: string, value: 'visible' | 'none') {
        writes.push([id, value]);
        layers = layers.map((l) =>
          l.id === id ? { ...l, layout: { ...l.layout, visibility: value } } : l,
        );
      },
    };
    const apply = routePlaceLabels();
    const instance = map as unknown as MapLibreMap;
    apply(instance, true);
    apply(instance, false);
    apply(instance, false);
    apply(instance, true);
    expect(writes).toEqual([
      ['towns', 'none'],
      ['towns', 'visible'],
    ]);
    map.style = {};
    layers = [symbol('towns', 'place', true), symbol('districts', 'settlement_subdivision_label')];
    apply(instance, false);
    apply(instance, true);
    expect(writes.slice(2)).toEqual([
      ['districts', 'none'],
      ['districts', 'visible'],
    ]);
  });
});
