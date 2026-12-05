import './map-loading.css';

export function MapLoading() {
  return (
    <div className="map-loading" role="status">
      <span className="map-loading-spinner" aria-hidden="true" />
      <span>Loading map…</span>
    </div>
  );
}
