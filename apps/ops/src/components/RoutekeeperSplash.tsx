export function RoutekeeperSplash() {
  return (
    <main className="rk-launch" role="status" aria-label="Preparing Routekeeper HQ">
      <div className="rk-launch-skyline" aria-hidden="true" />
      <div className="rk-launch-brand">
        <div className="rk-launch-wordmark" role="img" aria-label="Trotxi" />
        <div className="rk-launch-badges">
          <strong>Routekeeper</strong>
          <b>HQ</b>
        </div>
        <h1>Reliable movement at network scale</h1>
        <p>Your Trotxi Routekeeper workspace.</p>
      </div>
      <div className="rk-launch-footer">
        <div className="rk-launch-van" aria-hidden="true" />
        <div className="rk-launch-track" aria-hidden="true">
          <i />
        </div>
        <small>Preparing Routekeeper HQ</small>
        <strong>Captains drive the journey. Routekeepers keep it moving.</strong>
      </div>
    </main>
  );
}
