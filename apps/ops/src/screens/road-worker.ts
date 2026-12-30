import type { MapPoint } from '../components/map-types';
import { roadSketch } from './road-sketch';

self.onmessage = ({ data }: MessageEvent<{ data: Int32Array; from: MapPoint; to: MapPoint }>) => {
  try {
    self.postMessage({ points: roadSketch(data.data, data.from, data.to) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Trace this leg manually.',
    });
  }
};
