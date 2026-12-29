import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { components } from '../generated/api';
import './route-stops-drawer.css';

type Stop = components['schemas']['StopOccurrence'];

export function RouteStopsDrawer({
  routeName,
  direction,
  directions,
  selectedId,
  onDirectionChange,
  window,
  stops,
  error,
  retry,
  editUrl,
  onDismiss,
}: {
  routeName: string;
  direction?: string;
  directions: components['schemas']['Pattern'][];
  selectedId?: string;
  onDirectionChange: (id: string) => void;
  window: string | null;
  stops: Stop[] | null;
  error: string;
  retry: () => void;
  editUrl: string;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [search, selectedId]);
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
        {directions.length > 1 ? (
          <select
            aria-label="Stop list direction"
            value={selectedId}
            onChange={(event) => {
              setSearch('');
              onDirectionChange(event.target.value);
            }}
          >
            {directions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.direction === 'outbound' ? 'Outbound' : 'Return'}
              </option>
            ))}
          </select>
        ) : direction ? (
          <b>{direction}</b>
        ) : null}
        {direction && (
          <div>
            <span>{window ? 'Operating window ' + window : 'No current timetable'}</span>
            <small>
              {window ? 'Departures in Accra time · No stop times' : 'Stop times unavailable'}
            </small>
          </div>
        )}
      </div>
      <div
        className="rk-stops-list"
        ref={list}
        tabIndex={0}
        role="region"
        aria-label="Ordered stops"
      >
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
                        : 'Intermediate stop'}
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
