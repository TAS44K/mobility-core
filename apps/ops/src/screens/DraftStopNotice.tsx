import { useContext, useLayoutEffect, useRef } from 'react';
import { OpsAppearance } from '../components/OpsArtwork';
import './draft-stop-notice.css';

export type DraftStopNoticeState = 'required' | 'added' | 'duplicate';

export function DraftStopNotice({
  state,
  route,
  stop,
  candidate,
  count,
  close,
  select,
  repeat,
}: {
  state: DraftStopNoticeState;
  route: string;
  stop: string;
  candidate?: string;
  count: number;
  close: () => void;
  select: () => void;
  repeat: () => void;
}) {
  const appearance = useContext(OpsAppearance);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const required = state === 'required';
  const duplicate = state === 'duplicate';
  const fields = required
    ? [
        ['Stop', 'No stop selected'],
        ['Available stop', candidate ?? 'No active stops'],
        ['Planned time', '—'],
      ]
    : duplicate
      ? [
          ['Stop', stop],
          ['Draft', 'The selected stop is already in this draft.'],
          ['Next step', 'Return to the draft or add an intentional repeat visit.'],
        ]
      : [
          ['Stop', stop],
          ['Planned time', '—'],
          ['Validation', 'Travel time and capacity need review.'],
        ];
  return (
    <dialog
      ref={ref}
      data-theme={appearance}
      className="rk-draft-stop-notice"
      aria-labelledby="draft-stop-title"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <button type="button" aria-label="Close stop details" onClick={close}>
        ×
      </button>
      <h2 id="draft-stop-title">
        {required
          ? 'Select a stop first'
          : duplicate
            ? 'This stop is already added'
            : 'Stop added to the draft'}
      </h2>
      <p>{route} · Draft workflow</p>
      <section>
        <dl>
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>
          {required
            ? 'Choose an active stop to add to this draft.'
            : duplicate
              ? 'The draft still contains ' + count + ' stop occurrences.'
              : 'The draft now contains ' +
                count +
                ' stop ' +
                (count === 1 ? 'occurrence.' : 'occurrences.')}
        </p>
      </section>
      <footer>
        {required && candidate && (
          <button type="button" onClick={close}>
            Back
          </button>
        )}
        {duplicate && (
          <button type="button" onClick={repeat}>
            Add repeat visit
          </button>
        )}
        <button type="button" onClick={required && candidate ? select : close}>
          {required && candidate ? 'Select ' + candidate : 'Return to draft'}
        </button>
      </footer>
    </dialog>
  );
}
