import { RouteDraftNotice } from './RouteDraftNotice';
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
  const required = state === 'required';
  const duplicate = state === 'duplicate';
  const fields: [string, string][] = required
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
    <RouteDraftNotice
      title={
        required
          ? 'Select a stop first'
          : duplicate
            ? 'This stop is already added'
            : 'Stop added to the draft'
      }
      context={route + ' · Draft workflow'}
      fields={fields}
      guidance={
        required
          ? 'Choose an active stop to add to this draft.'
          : duplicate
            ? 'The draft still contains ' + count + ' stop occurrences.'
            : 'The draft now contains ' +
              count +
              ' stop ' +
              (count === 1 ? 'occurrence.' : 'occurrences.')
      }
      closeLabel="Close stop details"
      close={close}
      actions={
        <>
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
        </>
      }
    />
  );
}
