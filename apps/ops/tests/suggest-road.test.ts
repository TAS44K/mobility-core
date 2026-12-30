import type { VectorTile } from '@mapbox/vector-tile';
import { afterEach, expect, it, vi } from 'vitest';
import { buildRoadIndex } from '../road-index';
import { roadSketch } from '../src/screens/road-sketch';
import { suggestRoad } from '../src/screens/suggest-road';
import { loadRoadIndex } from '../src/components/planning-data';

vi.mock('../src/components/planning-data', () => ({ loadRoadIndex: vi.fn() }));

type Coord = [number, number];
const point = ([x, y]: Coord) => ({
  longitude: ((8183 * 4096 + x) * 360) / 2 ** 26 - 180,
  latitude:
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (7936 * 4096 + y)) / 2 ** 26))) * 180) / Math.PI,
});
function road(path: Coord[], props: Record<string, number | string> = {}) {
  return {
    type: 2,
    extent: 4096,
    properties: { class: 'primary', ...props },
    loadGeometry: () => [path.map(([x, y]) => ({ x, y }))],
  };
}
async function fixture(...tiles: ReturnType<typeof road>[][]) {
  async function* generate() {
    for (const [i, roads] of tiles.entries()) {
      const tile = {
        layers: { transportation: { length: roads.length, feature: (n: number) => roads[n] } },
      } as unknown as VectorTile;
      yield { tile, x: 8183 + i, y: 7936, z: 14 };
    }
  }
  return new Int32Array(await buildRoadIndex(generate()));
}
const a: Coord = [200, 200],
  b: Coord = [500, 200],
  c: Coord = [500, 600];
it('follows road bends in either direction, keeping only intermediate points', async () => {
  const graph = await fixture([road([a, b, c])]);
  expect(roadSketch(graph, point(a), point(c))).toEqual([point(b)]);
  expect(roadSketch(graph, point(c), point(a))).toEqual([point(b)]);
  expect(roadSketch(graph, point(a), point([400, 200]))).toEqual([]);
});
it('uses shared junctions to connect separate roads and keeps both pin offsets', async () => {
  const graph = await fixture([road([a, b]), road([b, c])]);
  const result = roadSketch(graph, point([200, 215]), point([525, 600]));
  expect(result).toEqual([point(a), point(b), point(c)]);
});
it.each([1, -1])('enforces a one-way edge (%s) for stops partway along it', async (oneway) => {
  const graph = await fixture([road([a, b], { oneway })]);
  const mid = point([365, 200]),
    start = point(oneway === 1 ? a : b);
  expect(roadSketch(graph, start, mid)).toEqual([]);
  expect(() => roadSketch(graph, mid, start)).toThrow(/No connected road/);
});
it('joins clipped tiles at a shared seam without leaving buffered stubs', async () => {
  const graph = await fixture(
    [
      road([
        [3800, 500],
        [4160, 500],
      ]),
    ],
    [
      road([
        [-64, 500],
        [200, 500],
      ]),
    ],
  );
  expect(graph[0]).toBe(3);
  expect(roadSketch(graph, point([3800, 500]), point([4296, 500]))).toEqual([point([4096, 500])]);
});
it('rejects disconnected crossings, bridges, restricted roads and non-road shortcuts', async () => {
  const crossing = road([[500, 10], b, c]);
  for (const horizontal of [
    road([a, [800, 200]]),
    road([a, b, [800, 200]], { brunnel: 'bridge' }),
  ]) {
    const graph = await fixture([
      horizontal,
      crossing,
      road([a, c], { access: 'no' }),
      road([a, c], { class: 'path' }),
    ]);
    expect(() => roadSketch(graph, point(a), point(c))).toThrow(/No connected/);
  }
});
it('does not invent a path for distant stops, identical points or an implausible detour', async () => {
  const graph = await fixture([road([a, [200, 3500], [500, 3500], b])]);
  expect(() => roadSketch(graph, point(a), point([3000, 1200]))).toThrow(/nearby/);
  expect(() => roadSketch(graph, point(a), point(a))).toThrow(/distinct/);
  expect(() => roadSketch(graph, point(a), point(b))).toThrow(/too long/);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
it('allows retry after download failure and terminates the worker on cancellation', async () => {
  const control = new AbortController();
  const postMessage = vi.fn(),
    terminate = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      postMessage = postMessage;
      terminate = terminate;
    },
  );
  vi.mocked(loadRoadIndex).mockRejectedValueOnce(new Error()).mockResolvedValueOnce([1, 1, 1, 0]);
  await expect(suggestRoad(point(a), point(b), control.signal)).rejects.toThrow(/unavailable/);
  const pending = suggestRoad(point(a), point(b), control.signal);
  await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());
  control.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(terminate).toHaveBeenCalledOnce();
});
