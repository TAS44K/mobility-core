import './support-queue.css';

export type SupportQueueState = 'loading' | 'unavailable' | 'empty' | 'filtered' | 'awaiting';

const titles = {
  awaiting: 'Awaiting reply',
  loading: 'Loading support cases',
  unavailable: 'Support cases are unavailable',
  empty: 'No open cases',
  filtered: 'No matching cases',
};

export function SupportQueuePanel({
  state,
  search,
  matches = 0,
  unknownReplies = 0,
  errors,
  back,
  clear,
  retry,
  create,
}: {
  state: SupportQueueState;
  search: string;
  matches?: number;
  unknownReplies?: number;
  errors: string[];
  back: () => void;
  clear: () => void;
  retry: () => void;
  create: () => void;
}) {
  const contents = {
    awaiting: {
      description: 'These cases need a rider, driver or support team response.',
      hint:
        matches +
        (unknownReplies ? ' recorded' : ' matching') +
        (matches === 1 ? ' case' : ' cases'),
      detail: unknownReplies
        ? 'Reply status is unavailable for ' +
          unknownReplies +
          (unknownReplies === 1 ? ' open record.' : ' open records.')
        : matches
          ? 'Select a case to view its owner and next action.'
          : 'Clear filters to see the whole queue.',
      action: 'Clear filters',
      handle: clear,
    },
    loading: { description: 'Retrieving the queue, owners and latest updates.' },
    unavailable: {
      description: 'The latest queue could not be loaded. Retry to get the current case status.',
      hint: 'Please try again',
      detail: errors.join(' '),
      action: 'Retry',
      handle: retry,
    },
    empty: {
      description: 'There are no cases awaiting action. New reports will appear here.',
      hint: 'You are up to date',
      detail: 'You can create a case when someone needs assistance.',
      action: 'New case',
      handle: create,
    },
    filtered: {
      description: search
        ? 'No case or person matches “' + search + '”. Check the spelling or clear the search.'
        : 'No cases match the selected filters.',
      hint: search ? 'Try another search' : 'Try another filter',
      detail: search
        ? 'Search by case number or the person’s name.'
        : 'Reset the filters to see the whole queue.',
      action: search ? 'Clear search' : 'Reset filters',
      handle: clear,
    },
  };
  const info = contents[state];
  return (
    <section
      className="rk-directory-panel rk-support-state"
      data-state={state}
      aria-label={titles[state]}
    >
      <div role={state === 'unavailable' ? 'alert' : 'status'}>
        <h2>{titles[state]}</h2>
        <p>{info.description}</p>
        {'hint' in info ? (
          <div className="rk-support-hint">
            <strong>{info.hint}</strong>
            {state === 'awaiting' && matches > 0 && <p>The queue lists the matching records.</p>}
            <p>{info.detail}</p>
          </div>
        ) : (
          <div className="rk-support-loading" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
      <footer>
        <button type="button" onClick={back}>
          Back to queue
        </button>
        {'action' in info && (
          <button type="button" className="rk-support-primary" onClick={info.handle}>
            {info.action}
          </button>
        )}
      </footer>
    </section>
  );
}
