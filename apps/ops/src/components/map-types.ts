import type { ReactNode } from 'react';

export type MapPoint = { latitude: number; longitude: number };
export type MapCamera = { center: MapPoint; zoom: number; bearing: number; pitch: number };
export type MapMarker = MapPoint & {
  id: string;
  label?: string;
  state?: string;
  stopNumber?: number;
};

export type LiveMapProps = {
  markers: MapMarker[];
  /** Allow HQ operators to enlarge the map without changing the selected records. */
  fullscreen?: boolean;
  positionsAvailable?: boolean;
  line?: MapPoint[];
  /** Temporary suggestion, kept separate from the draft until accepted. */
  previewLine?: MapPoint[];
  /** Index of the temporary straight edge covered by the preview. */
  previewEdge?: number;
  stopPin?: {
    point: MapPoint | null;
    onMove: (point: MapPoint) => void;
    onExistingStop?: (point: MapPoint) => void;
    /** A new object requests a camera jump. Dragging changes only point. */
    focus?: MapPoint | null;
  };
  /** Fit only these points, independently of live vehicles and layer visibility. */
  framePoints?: MapPoint[];
  onMapClick?: (point: MapPoint) => void;
  layerControl?: ReactNode;
  placeLabels?: boolean;
  mapView?: { initial: MapCamera | null; changed: (camera: MapCamera) => void };
};
