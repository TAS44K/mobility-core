import type { AddProtocolAction, StyleSpecification } from 'maplibre-gl';
import dark from '../../../trotxi_driver/assets/maps/greater-accra/style.dark.json';
import light from '../../../trotxi_driver/assets/maps/greater-accra/style.light.json';

export function accraReferenceStyle(appearance: 'dark' | 'light'): StyleSpecification {
  const source = appearance === 'dark' ? dark : light;
  const night = appearance === 'dark';
  const colors: Record<string, string> = {
    background: night ? '#18161d' : '#f4f2f5',
    'landuse-residential': night ? '#1c1a22' : '#f2eff3',
    'landcover-wood': night ? '#212c28' : '#d8e6d3',
    'landcover-grass': night ? '#212c28' : '#d8e6d3',
    park: night ? '#212c28' : '#d8e6d3',
    building: night ? '#292630' : '#e1dde5',
    'road-casing-major': night ? '#282431' : '#c8c2ce',
    'road-minor': night ? '#403b4a' : '#d8d3dc',
    'road-path': night ? '#34303b' : '#ddd8e1',
    'road-secondary': night ? '#403b4a' : '#c8c2ce',
    'road-primary': night ? '#514957' : '#fffdfa',
    'road-trunk': night ? '#574e62' : '#fffdfa',
    'road-motorway': night ? '#574e62' : '#fffdfa',
  };
  const layers = source.layers.map((layer) =>
    colors[layer.id]
      ? { ...layer, paint: { ...layer.paint, [layer.type + '-color']: colors[layer.id] } }
      : layer,
  );
  return {
    ...source,
    layers,
    glyphs: 'trotxi-reference://glyphs/{fontstack}/{range}',
    sources: {
      openmaptiles: {
        type: 'vector',
        tiles: ['trotxi-reference://tile/{z}/{x}/{y}'],
        minzoom: 0,
        maxzoom: 12,
        bounds: [-0.65, 5.35, 0.25, 6.05],
        attribution: source.sources.openmaptiles.attribution,
      },
    },
  } as StyleSpecification;
}

export const readAccraReference: AddProtocolAction = async ({ url }, abort) => {
  const resource = new URL(url);
  const key = decodeURIComponent(resource.pathname.slice(1));
  let encoded: string | undefined;
  if (resource.hostname === 'glyphs') {
    const { default: glyphs } = await import('virtual:accra-reference/glyphs');
    encoded = glyphs[key];
  } else if (resource.hostname === 'tile') {
    const [z, x, y] = key.split('/').map(Number);
    const { chunks } = await import('virtual:accra-reference');
    const load = chunks[[z, Math.floor(x / 4), Math.floor(y / 4)].join('/')];
    if (load) encoded = (await load()).default[key];
  }
  abort.signal.throwIfAborted();
  if (!encoded) return { data: new ArrayBuffer(0) };
  const compressed = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return { data: await new Response(stream).arrayBuffer() };
};
