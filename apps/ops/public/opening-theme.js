// Both deployments permit same-origin scripts but block inline scripts.
try {
  if (localStorage.getItem('trotxi-ops-appearance') === 'dark') {
    document.documentElement.dataset.opsOpening = 'dark';
  }
} catch {
  // Keep the light appearance when storage is unavailable.
}
