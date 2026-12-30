import { Marker, type Map } from 'maplibre-gl';
import type { MapPoint } from './map-types';

export function attachStopPin(map: Map, point: MapPoint, move: (next: MapPoint) => void) {
  // MapLibre's native marker supports touch and keyboard (including Shift + arrow).
  const marker = new Marker({
    draggable: true,
    color: '#08796c',
    className: 'rk-stop-pin',
    scale: 1.2,
    offset: [0, -17],
  })
    .setLngLat([point.longitude, point.latitude])
    .addTo(map);
  const element = marker.getElement();
  element.setAttribute('aria-label', 'Stop pin');
  element.setAttribute(
    'aria-description',
    'Drag or use arrow keys to move. Hold Shift for larger steps.',
  );
  element.title = 'Drag to move this stop';

  // On release, the click can land on the canvas behind the dragged marker.
  const canvas = map.getCanvasContainer();
  let pressedPin = false;
  const rememberPress = (event: PointerEvent) => {
    pressedPin = element.contains(event.target as Node);
  };
  canvas.addEventListener('pointerdown', rememberPress, true);
  marker.on('dragend', () => {
    const { lng, lat } = marker.getLngLat().wrap();
    move({ latitude: lat, longitude: lng });
  });

  return {
    ownsClick: (event: MouseEvent) => pressedPin || element.contains(event.target as Node),
    setPoint: (next: MapPoint) => marker.setLngLat([next.longitude, next.latitude]),
    remove() {
      canvas.removeEventListener('pointerdown', rememberPress, true);
      marker.remove();
    },
  };
}
