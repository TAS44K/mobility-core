import type { VectorTile } from '@mapbox/vector-tile';
import { accraTiles } from './accra-tiles';

const roads = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']);
type Vertex = { x: number; y: number };
type Tile = { tile: VectorTile; x: number; y: number; z: number };

// OpenMapTiles copies a buffer of road geometry into adjacent tiles. Trim each
// segment at the tile border so a clipped copy cannot become a false dead end.
function clip(a: Vertex, b: Vertex, extent: number) {
  let lo = 0,
    hi = 1;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  for (const axis of ['x', 'y'] as const) {
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] < 0 || a[axis] > extent) return;
    } else {
      const start = -a[axis] / delta,
        end = (extent - a[axis]) / delta;
      lo = Math.max(lo, Math.min(start, end));
      hi = Math.min(hi, Math.max(start, end));
    }
  }
  if (lo >= hi) return;
  return [
    lo === 0 ? a : { x: a.x + dx * lo, y: a.y + dy * lo },
    hi === 1 ? b : { x: a.x + dx * hi, y: a.y + dy * hi },
  ];
}

export async function buildRoadIndex(tiles: AsyncIterable<Tile> = accraTiles()) {
  const ids = new Map<number | string, number>();
  const nodes: { x: number; y: number; links: number[] }[] = [];
  for await (const { tile, x, y, z } of tiles) {
    const transport = tile.layers.transportation;
    if (!transport) continue;
    for (let i = 0; i < transport.length; i++) {
      const road = transport.feature(i);
      const { class: kind, brunnel, layer, access, surface, oneway } = road.properties;
      if (
        road.type !== 2 ||
        !roads.has(String(kind)) ||
        access ||
        surface === 'unpaved' ||
        brunnel === 'ford'
      )
        continue;
      // The source encodes one-way direction as +1 or -1. Ignore unsupported
      // values instead of turning a restriction into a two-way street.
      const direction = oneway === undefined ? 0 : Number(oneway);
      if (direction !== 0 && direction !== 1 && direction !== -1) continue;
      const level = Number(layer) || (brunnel === 'bridge' ? 1 : brunnel === 'tunnel' ? -1 : 0);
      const scale = 2 ** (26 - z) / road.extent;
      const node = (p: Vertex, endpoint: boolean) => {
        const px = Math.round((x * road.extent + p.x) * scale);
        const py = Math.round((y * road.extent + p.y) * scale);
        // Join at shared vertices only. Keep the middle of an overpass
        // separate from the surface and join it to the road at its ends.
        const id = py * 2 ** 26 + px;
        const key = level && !endpoint ? level + ':' + id : id;
        let n = ids.get(key);
        if (n === undefined) {
          n = nodes.length;
          ids.set(key, n);
          nodes.push({ x: px, y: py, links: [] });
        }
        return n;
      };
      const link = (a: number, b: number) => {
        const edge = (b - a) * 2 + (kind === 'minor' ? 1 : 0);
        if (!nodes[a].links.includes(edge)) nodes[a].links.push(edge);
      };
      for (const line of road.loadGeometry()) {
        for (let j = 1; j < line.length; j++) {
          const clipped = clip(line[j - 1], line[j], road.extent);
          if (!clipped) continue;
          const a = node(clipped[0], j === 1 && clipped[0] === line[j - 1]);
          const b = node(clipped[1], j === line.length - 1 && clipped[1] === line[j]);
          if (a === b) continue;
          if (direction !== -1) link(a, b);
          if (direction !== 1) link(b, a);
        }
      }
    }
  }

  // Delta coding in tile traversal order keeps the lazy, gzipped graph small.
  // Each record stores dx, dy, degree, then signed target deltas with a minor-road bit.
  const data = [nodes.length];
  let x = 0,
    y = 0;
  for (const n of nodes) {
    data.push(n.x - x, n.y - y, n.links.length, ...n.links);
    x = n.x;
    y = n.y;
  }
  return data;
}
