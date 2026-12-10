export const openingLabel = 'Loading Routekeeper HQ…';
export const sharedTripLabel = 'Opening shared trip…';
export const spokes = Array.from({ length: 12 }, (_, i) => ({
  rotation: i * 30,
  delay: (i - 12) / 10 + 's',
  opacity: 1 - i * 0.07,
}));
