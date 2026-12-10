import { afterEach, expect, it, vi } from 'vitest';
import { setMapCreditDefault } from './map-credits';

function media(companion: boolean) {
  const events = new EventTarget();
  const query = Object.assign(events, { matches: companion });
  vi.stubGlobal('matchMedia', () => query);
  return (next: boolean) => {
    query.matches = next;
    events.dispatchEvent(new Event('change'));
  };
}
afterEach(() => vi.unstubAllGlobals());

it('collapses once when the real source first supplies attribution and preserves a manual expansion', async () => {
  const change = media(true);
  const control = document.createElement('details');
  control.className = 'maplibregl-ctrl-attrib maplibregl-attrib-empty';
  const release = setMapCreditDefault(control);
  control.open = true;
  control.className = 'maplibregl-ctrl-attrib maplibregl-compact maplibregl-compact-show';
  await Promise.resolve();
  expect(control.open).toBe(false);
  expect(control.classList.contains('maplibregl-compact-show')).toBe(false);
  control.open = true;
  control.classList.add('maplibregl-compact-show');
  await Promise.resolve();
  expect(control.open).toBe(true);
  change(false);
  expect(control.open).toBe(true);
  change(true);
  expect(control.open).toBe(false);
  release();
  change(false);
  expect(control.open).toBe(false);
});

it('starts with full desktop attribution and applies the same device default to a reference map', () => {
  const change = media(false);
  const details = document.createElement('details');
  const release = setMapCreditDefault(details);
  expect(details.open).toBe(true);
  change(true);
  expect(details.open).toBe(false);
  release();
});
