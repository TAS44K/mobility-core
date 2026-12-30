import { useEffect, useRef, useState } from 'react';
import { Search20Regular } from '@fluentui/react-icons';
import { findPlaces, type PlaceMatch } from './find-places';

export function PlaceSearch({ choose }: { choose: (place: PlaceMatch) => void }) {
  const [term, setTerm] = useState('');
  const [matches, setMatches] = useState<PlaceMatch[]>([]);
  const [message, setMessage] = useState('');
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const query = term.trim();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open || query.length < 2) return;
    let current = true;
    const timer = window.setTimeout(() => {
      findPlaces(query)
        .then((results) => {
          if (!current) return;
          setMatches(results);
          setMessage(
            results.length
              ? ''
              : 'No match in Greater Accra. Try a nearby landmark or place the pin manually.',
          );
        })
        .catch(() => {
          if (current) setMessage('Search unavailable. Use the map or enter coordinates.');
        });
    }, 180);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, term, query]);
  function pick(place: PlaceMatch) {
    choose(place);
    setTerm(place.name);
    setOpen(false);
    setMatches([]);
    setActive(-1);
    input.current?.focus();
  }
  const show = open && query.length >= 2;
  return (
    <div
      className="rk-place-search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <label htmlFor="rk-stop-search">Find a place in Greater Accra</label>
      <div className="rk-place-input">
        <Search20Regular aria-hidden />
        <input
          id="rk-stop-search"
          type="search"
          role="combobox"
          ref={input}
          value={term}
          placeholder="Landmark, street or address"
          autoComplete="off"
          aria-expanded={show}
          aria-controls={show ? 'rk-place-list' : undefined}
          aria-activedescendant={show && active >= 0 ? 'rk-place-' + active : undefined}
          aria-autocomplete="list"
          onChange={(e) => {
            setTerm(e.target.value);
            setActive(-1);
            setOpen(true);
            setMessage('Searching…');
            setMatches([]);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && show) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (show && matches[active]) pick(matches[active]);
              else if (!show) {
                setActive(-1);
                setOpen(true);
              }
            }
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && matches.length) {
              e.preventDefault();
              setOpen(true);
              const i =
                e.key === 'ArrowDown'
                  ? (active + 1) % matches.length
                  : active <= 0
                    ? matches.length - 1
                    : active - 1;
              setActive(i);
              document.getElementById('rk-place-' + i)?.scrollIntoView?.({ block: 'nearest' });
            }
          }}
        />
      </div>
      {show && (
        <div className="rk-place-menu">
          {message && <p role="status">{message}</p>}
          <div role="listbox" aria-label="Place results" id="rk-place-list">
            {matches.map((place, i) => (
              <button
                type="button"
                key={i}
                id={'rk-place-' + i}
                role="option"
                tabIndex={-1}
                aria-selected={active === i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(place)}
              >
                <strong>{place.name}</strong>
                <small>{place.detail}</small>
              </button>
            ))}
          </div>
          <small>© OpenStreetMap contributors · OpenMapTiles</small>
        </div>
      )}
    </div>
  );
}
