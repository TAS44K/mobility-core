import { useContext, useLayoutEffect, useRef } from 'react';
import { OpsAppearance } from '../components/OpsArtwork';
import './remove-draft-stop.css';

export function RemoveDraftStop({
  name,
  index,
  count,
  keep,
  remove,
}: {
  name: string;
  index: number;
  count: number;
  keep: () => void;
  remove: () => void;
}) {
  const appearance = useContext(OpsAppearance);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const position = String(index + 1).padStart(2, '0');
  return (
    <dialog
      ref={ref}
      className="rk-draft-stop-notice rk-remove-stop"
      data-theme={appearance}
      aria-labelledby="remove-stop-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          keep();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        keep();
      }}
    >
      <header>
        <h2 id="remove-stop-title">Remove this stop?</h2>
        <p>
          {name} · Stop {position} · Draft only
        </p>
      </header>
      <button type="button" aria-label="Close removal confirmation" onClick={keep}>
        ×
      </button>
      <div className="rk-removal-impact">
        <strong>Draft impact</strong>
        <p>This occurrence will be removed from the unpublished draft.</p>
        <small>Publishing a version is a separate step.</small>
      </div>
      <dl>
        <div>
          <dt>Selected stop</dt>
          <dd>
            {position} · {name}
          </dd>
        </div>
        <div>
          <dt>Remaining stops</dt>
          <dd>
            {count - 1} {count === 2 ? 'stop' : 'stops'} · Revalidate after removal
          </dd>
        </div>
      </dl>
      <aside>Review the revised stop sequence before saving the draft.</aside>
      <footer>
        <button type="button" onClick={keep}>
          Keep stop
        </button>
        <button type="button" onClick={remove}>
          Remove stop
        </button>
      </footer>
    </dialog>
  );
}
