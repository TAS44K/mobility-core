/** Keep the provider's attribution and native disclosure, including updates when the map style changes. */
export function setMapCreditDefault(details: HTMLDetailsElement | null) {
  if (!details || typeof window.matchMedia !== 'function') return () => {};
  const companion = window.matchMedia(
    '(max-width: 1024px), (pointer: coarse) and (max-width: 1366px)',
  );
  const native = details.classList.contains('maplibregl-ctrl-attrib');

  const apply = () => {
    if (native && !details.classList.contains('maplibregl-compact')) return false;
    details.open = !companion.matches;
    if (native) details.classList.toggle('maplibregl-compact-show', details.open);
    return true;
  };
  // MapLibre creates the control before an asynchronous style reports its credits.
  // Apply the initial choice once. Later map and tile events must preserve manual expansion.
  const observer = new MutationObserver(() => {
    if (apply()) observer.disconnect();
  });
  if (!apply()) observer.observe(details, { attributes: true, attributeFilter: ['class'] });
  companion.addEventListener('change', apply);
  return () => {
    observer.disconnect();
    companion.removeEventListener('change', apply);
  };
}
