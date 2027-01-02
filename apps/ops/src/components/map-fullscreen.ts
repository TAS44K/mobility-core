import { FullscreenControl, type Map as MapLibreMap } from 'maplibre-gl';
import './map-fullscreen.css';

export function addMapFullscreen(map: MapLibreMap, shell: HTMLElement) {
  // Include layers and reference-map warnings, not just the WebGL canvas.
  const control = new FullscreenControl({ container: shell, pseudo: !document.fullscreenEnabled });
  const background: HTMLElement[] = [];
  const exit = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    // A route editor may itself be a dialog. Exit only the map on the first Escape.
    event.preventDefault();
    event.stopPropagation();
    shell.querySelector<HTMLButtonElement>('.maplibregl-ctrl-shrink')?.click();
  };
  control.on('fullscreenstart', () => {
    // The CSS fallback does not isolate keyboard navigation from the dashboard.
    for (
      let node = shell;
      node.parentElement && node !== document.body;
      node = node.parentElement
    ) {
      for (const sibling of node.parentElement.children) {
        if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert) {
          sibling.inert = true;
          background.push(sibling);
        }
      }
    }
    shell.addEventListener('keydown', exit);
    shell
      .querySelector<HTMLButtonElement>('.maplibregl-ctrl-shrink')
      ?.focus({ preventScroll: true });
  });
  control.on('fullscreenend', () => {
    shell.removeEventListener('keydown', exit);
    for (const sibling of background.splice(0)) sibling.inert = false;
    shell
      .querySelector<HTMLButtonElement>('.maplibregl-ctrl-fullscreen')
      ?.focus({ preventScroll: true });
  });
  map.addControl(control, 'top-right');
}
