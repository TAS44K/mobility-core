import type { Map as MapLibreMap, SymbolLayerSpecification } from 'maplibre-gl';

// A configured map style can hide particular names by default. Remember each layer's original
// visibility so switching place names on restores the style the operator was looking at.
export function routePlaceLabels() {
  let activeStyle: MapLibreMap['style'] | undefined;
  const original = new Map<string, NonNullable<SymbolLayerSpecification['layout']>['visibility']>();
  return (map: MapLibreMap, enabled: boolean | undefined) => {
    if (enabled === undefined || !map.style) return;
    if (activeStyle !== map.style) {
      activeStyle = map.style;
      original.clear();
    }
    for (const layer of map.getStyle()?.layers ?? []) {
      if (
        layer.type !== 'symbol' ||
        !layer.layout?.['text-field'] ||
        !['place', 'place_label', 'settlement_label', 'settlement_subdivision_label'].includes(
          layer['source-layer'] ?? '',
        )
      )
        continue;
      const current = layer.layout.visibility;
      if (!original.has(layer.id)) original.set(layer.id, current);
      const target = enabled ? (original.get(layer.id) ?? 'visible') : 'none';
      if ((current ?? 'visible') !== target) map.setLayoutProperty(layer.id, 'visibility', target);
    }
  };
}
