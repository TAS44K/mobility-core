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
  positionsAvailable?: boolean;
  line?: MapPoint[];
  /** Fit only these points, independently of live vehicles and layer visibility. */
  framePoints?: MapPoint[];
  onMapClick?: (point: MapPoint) => void;
  layerControl?: ReactNode;
  placeLabels?: boolean;
  mapView?: { initial: MapCamera | null; changed: (camera: MapCamera) => void };
};
