import { openingLabel, sharedTripLabel, spokes } from './opening-mark';

export function OpeningScreen({ sharedTrip = false }: { sharedTrip?: boolean }) {
  return (
    <main className="ops-opening" role="status">
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        {spokes.map(({ rotation, delay, opacity }) => (
          <rect
            key={rotation}
            x="44"
            y="2"
            width="12"
            height="25"
            rx="6"
            transform={`rotate(${rotation} 50 50)`}
            opacity={opacity}
            style={{ animationDelay: delay }}
          />
        ))}
      </svg>
      <span>{sharedTrip ? sharedTripLabel : openingLabel}</span>
    </main>
  );
}
