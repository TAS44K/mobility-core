import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { components } from '../generated/api';
import './route-stops-drawer.css';

type Stop = components['schemas']['StopOccurrence'];

export function RouteStopsDrawer({
  routeName,
  direction,
  window,
  stops,
  error,
  retry,
  editUrl,
  onDismiss,
}: {
  routeName: string;
  direction?: string;
  window: string | null;
  stops: Stop[] | null;
  error: string;
  retry: () => void;
  editUrl: string;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  const needle = search.trim().toLocaleLowerCase();
  const matches = stops
    ?.map((stop, index) => ({ stop, index }))
    .filter(({ stop }) => stop.name.toLocaleLowerCase().includes(needle));
  return (
    <dialog
      ref={ref}
      className="rk-stops-drawer"
      aria-labelledby="rk-stops-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onDismiss();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
    >
      <header>
        <div>
          <h2 id="rk-stops-title">Route stops</h2>
          <p>
            {routeName} · {stops?.length ?? '—'} {stops?.length === 1 ? 'stop' : 'stops'}
          </p>
        </div>
        <button type="button" onClick={onDismiss} aria-label="Close route stops">
          ×
        </button>
      </header>
      <label className="rk-stops-search">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          aria-label="Find a stop"
          placeholder="Find a stop"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className="rk-stops-meta">
        <b>{direction ?? 'No published direction'}</b>
        <span>Operating window {window ?? '—'}</span>
      </div>
      <div className="rk-stops-list" tabIndex={0} role="region" aria-label="Ordered stops">
        {matches?.length ? (
          <ol>
            {matches.map(({ stop, index }) => (
              <li key={stop.id} value={index + 1}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                <div>
                  <strong>{stop.name}</strong>
                  <small>
                    {index === 0
                      ? 'Departure'
                      : index === stops!.length - 1
                        ? 'Arrival'
                        : 'Scheduled'}{' '}
                    · —
                  </small>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p role="status">
            {!direction
              ? 'No published direction.'
              : error
                ? 'Stop details unavailable.'
                : stops === null
                  ? 'Loading route stops…'
                  : stops.length === 0
                    ? 'No stops on this published direction.'
                    : 'No matching stops.'}
          </p>
        )}
        {direction && error && (
          <button type="button" onClick={retry}>
            Retry stop details
          </button>
        )}
      </div>
      <footer>
        <button type="button" onClick={onDismiss}>
          Close
        </button>
        <Link to={editUrl}>Edit stops</Link>
      </footer>
    </dialog>
  );
}
