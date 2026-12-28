import { openingLabel, spokes } from './opening-mark';

export function OpeningScreen({ label = openingLabel }: { label?: string }) {
  return (
    <main className="ops-opening" role="status" aria-label={label}>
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
    </main>
  );
}
