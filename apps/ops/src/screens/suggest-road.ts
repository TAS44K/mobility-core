import type { MapPoint } from '../components/map-types';
import { loadRoadIndex } from '../components/planning-data';

let roads: Promise<Int32Array> | undefined;
const unavailable = 'Road suggestions are unavailable. Try again or trace this leg manually.';

// Cache only the reference graph. An in-flight download can serve another leg
// even after the caller has moved on. Failed downloads remain retryable.
function readRoads() {
  return (roads ??= loadRoadIndex()
    .then((data) => {
      if (
        !Array.isArray(data) ||
        !Number.isInteger(data[0]) ||
        data[0] < 1 ||
        data[0] > data.length / 3
      )
        throw new Error(unavailable);
      return new Int32Array(data);
    })
    .catch(() => {
      roads = undefined;
      throw new Error(unavailable);
    }));
}

export async function suggestRoad(
  from: MapPoint,
  to: MapPoint,
  signal: AbortSignal,
): Promise<MapPoint[]> {
  signal.throwIfAborted();
  let worker: Worker | undefined;
  let abort: () => void;
  try {
    return await new Promise<MapPoint[]>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      const fail = () => reject(new Error(unavailable));
      void readRoads()
        .then((data) => {
          if (signal.aborted) return;
          worker = new Worker(new URL('./road-worker.ts', import.meta.url), { type: 'module' });
          worker.onmessage = ({
            data: message,
          }: MessageEvent<{ points: MapPoint[] } | { error: string }>) => {
            if ('error' in message) reject(new Error(message.error));
            else resolve(message.points);
          };
          worker.onerror = fail;
          worker.onmessageerror = fail;
          worker.postMessage({ data, from, to });
        })
        .catch(fail);
    });
  } finally {
    signal.removeEventListener('abort', abort!);
    worker?.terminate();
  }
}
