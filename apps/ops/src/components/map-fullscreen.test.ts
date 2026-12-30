import type { FullscreenControl, Map as MapLibreMap } from 'maplibre-gl';
import { expect, it, vi } from 'vitest';
import { addMapFullscreen } from './map-fullscreen';

it('keeps layers in the full map and restores the dashboard on Escape and removal', () => {
  const frame = document.createElement('section');
  const background = document.createElement('button');
  const existing = document.createElement('button');
  existing.inert = true;
  const shell = document.createElement('div');
  const layers = document.createElement('button');
  const canvas = document.createElement('div');
  shell.append(layers, canvas);
  frame.append(background, existing, shell);
  document.body.append(frame);
  const escape = vi.fn();
  frame.addEventListener('keydown', escape);
  // Run the real MapLibre control in a browser without native fullscreen.
  let installed: FullscreenControl | undefined;
  const map = {
    addControl(control: FullscreenControl, position: string) {
      expect(position).toBe('top-right');
      installed = control;
      canvas.append(control.onAdd(map as unknown as MapLibreMap));
    },
    _getUIString: (key: string) => key,
    cooperativeGestures: { isEnabled: () => false, disable: vi.fn() },
    resize: vi.fn(),
  };
  try {
    addMapFullscreen(map as unknown as MapLibreMap, shell);
    const toggle = canvas.querySelector('button')!;
    toggle.click();
    expect(shell).toHaveClass('maplibregl-pseudo-fullscreen');
    expect(background.inert).toBe(true);
    layers.focus();
    layers.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(escape).not.toHaveBeenCalled();
    expect(shell).not.toHaveClass('maplibregl-pseudo-fullscreen');
    expect(toggle).toHaveFocus();
    expect(background.inert).toBe(false);
    expect(existing.inert).toBe(true);
    toggle.click();
  } finally {
    installed?.onRemove();
    frame.remove();
  }
  expect(background.inert).toBe(false);
  expect(existing.inert).toBe(true);
});
