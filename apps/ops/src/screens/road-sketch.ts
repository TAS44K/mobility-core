import TinyQueue from 'tinyqueue';
import type { MapPoint } from '../components/map-types';

// Coordinates are integer Web Mercator grid units (4096 per z14 tile).
const world = 2 ** 26;
// Approximate metres per grid unit near Accra, for snap and detour limits only.
const metres = (40075017 * Math.cos((5.7 * Math.PI) / 180)) / world;
type XY = { x: number; y: number };
const distance = (p: XY, q: XY) => Math.hypot(p.x - q.x, p.y - q.y);
function project(p: MapPoint): XY {
  if (
    !Number.isFinite(p.longitude) ||
    !Number.isFinite(p.latitude) ||
    Math.abs(p.longitude) > 180 ||
    Math.abs(p.latitude) > 85
  )
    throw new Error('Check both stop coordinates.');
  return {
    x: ((p.longitude + 180) * world) / 360,
    y: ((1 - Math.asinh(Math.tan((p.latitude * Math.PI) / 180)) / Math.PI) * world) / 2,
  };
}
function unproject({ x, y }: XY): MapPoint {
  return {
    latitude: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / world))) * 180) / Math.PI,
    longitude: (x * 360) / world - 180,
  };
}

// Build one compact table in the worker. The edge list stays delta encoded.
export function roadSketch(data: Int32Array, from: MapPoint, to: MapPoint): MapPoint[] {
  const first = project(from),
    last = project(to),
    gap = distance(first, last);
  if (gap * metres < 2) throw new Error('Choose two distinct stops.');
  const n = data[0];
  if (n < 1 || n > data.length / 3)
    throw new Error('Road data unavailable. Trace this leg manually.');
  const xs = new Int32Array(n),
    ys = new Int32Array(n),
    offset = new Int32Array(n);
  let x = 0,
    y = 0;
  for (let i = 0, cursor = 1; i < n; i++) {
    x += data[cursor++];
    y += data[cursor++];
    xs[i] = x;
    ys[i] = y;
    offset[i] = cursor;
    cursor += 1 + data[cursor];
  }
  const point = (i: number): XY => ({ x: xs[i], y: ys[i] });
  // Reject long connectors and avoid treating closely spaced stops on
  // parallel streets as one direct leg.
  function nearest(p: XY) {
    let best = Math.min(90 / metres, gap / 3) ** 2;
    let found: (XY & { a: number; b: number; t: number }) | undefined;
    for (let a = 0; a < n; a++) {
      for (let k = offset[a] + 1; k <= offset[a] + data[offset[a]]; k++) {
        const b = a + (data[k] >> 1),
          dx = xs[b] - xs[a],
          dy = ys[b] - ys[a];
        const t = Math.min(
          1,
          Math.max(0, ((p.x - xs[a]) * dx + (p.y - ys[a]) * dy) / (dx * dx + dy * dy)),
        );
        const sx = xs[a] + t * dx,
          sy = ys[a] + t * dy;
        const d = (p.x - sx) ** 2 + (p.y - sy) ** 2;
        if (d < best) {
          best = d;
          found = { x: sx, y: sy, a, b, t };
        }
      }
    }
    if (!found)
      throw new Error(
        'No nearby mapped road for one of these stops. Check the pins or trace this leg.',
      );
    const { a, b } = found;
    const reverse = data
      .subarray(offset[b] + 1, offset[b] + 1 + data[offset[b]])
      .some((edge) => b + (edge >> 1) === a);
    return { ...found, reverse };
  }
  const start = nearest(first),
    end = nearest(last);
  const direct = start.a === end.a && start.b === end.b && (start.reverse || start.t <= end.t);
  const route: XY[] = [];
  if (!direct) {
    // A* with projected endpoints. A stop in the middle of a one-way
    // road may only exit toward its head or enter from its tail.
    type Step = { node: number; cost: number; estimate: number };
    const queue = new TinyQueue<Step>([], (a, b) => a.estimate - b.estimate);
    const costs = new Float64Array(n).fill(Infinity),
      parent = new Int32Array(n).fill(-1);
    function offer(node: number, cost: number, prev = -1) {
      if (cost >= costs[node]) return;
      costs[node] = cost;
      parent[node] = prev;
      queue.push({ node, cost, estimate: cost + distance(point(node), end) });
    }
    offer(start.b, distance(start, point(start.b)));
    if (start.reverse || start.t === 0) offer(start.a, distance(start, point(start.a)));
    let target = -1;
    while (queue.length) {
      const { node, cost } = queue.pop()!;
      if (cost > costs[node]) continue;
      if (node === end.a || (node === end.b && (end.reverse || end.t === 1))) {
        target = node;
        break;
      }
      for (let k = offset[node] + 1; k <= offset[node] + data[offset[node]]; k++) {
        const edge = data[k],
          next = node + (edge >> 1);
        const length = distance(point(node), point(next));
        offer(next, cost + length * (edge & 1 ? 1.6 : 1), node);
      }
    }
    if (target < 0) throw new Error('No connected road found. Trace this leg manually.');
    while (target !== -1) {
      route.push(point(target));
      target = parent[target];
    }
    route.reverse();
  }
  // Stop coordinates are authoritative. Only return interior waypoints.
  let previous = first,
    length = 0;
  const result: MapPoint[] = [];
  for (const p of [start, ...route, end]) {
    if (distance(previous, p) < 0.5 || distance(p, last) < 0.5) continue;
    length += distance(previous, p);
    result.push(unproject(p));
    previous = p;
  }
  if (length + distance(previous, last) > gap * 2.5 + 300 / metres || result.length > 9998)
    throw new Error('The suggested route is too long. Check the stops or trace this leg.');
  return result;
}
