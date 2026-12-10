import { useContext, useEffect, useRef } from 'react';
import type { components } from '../generated/api';
import { OpsAppearance } from '../components/OpsArtwork';
import { allMailServersConfirmed } from './reportDeliveryState';
import { deliveryTime, RunDownload } from './ReportRunFile';
import './support-case.css';
import './report-mail-receipt.css';

type Run = components['schemas']['OpsReportRunDetail'];

export function ReportMailReceipt({
  run,
  selected,
  close,
  history,
}: {
  run: Run;
  selected: string;
  close: () => void;
  history: () => void;
}) {
  const appearance = useContext(OpsAppearance);
  const ref = useRef<HTMLDialogElement>(null);
  const wholeRun = selected === 'all';
  const recipients = run.recipients.flatMap((person) =>
    person.mailServerAcceptedAt && (wholeRun || person.id === selected)
      ? [{ id: person.id, name: person.name || person.id, at: person.mailServerAcceptedAt }]
      : [],
  );
  const found = wholeRun
    ? allMailServersConfirmed(run) && recipients.length === run.recipientCount
    : recipients.length === 1;

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="support-case-dialog rk-mail-receipt"
      data-appearance={appearance}
      aria-labelledby="rk-mail-receipt-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="support-dialog-layout">
        <header>
          <div>
            <h2 id="rk-mail-receipt-title">
              {found ? 'Mail server receipt' : 'Receipt unavailable'}
            </h2>
            <p>{run.scheduleName}</p>
          </div>
          <button type="button" onClick={close} aria-label="Close mail server receipt">
            ×
          </button>
        </header>
        <div className="support-dialog-body">
          {found ? (
            <>
              <section>
                <h3>Result</h3>
                <p>The receiving mail server accepted this report.</p>
                <ul aria-label="Confirmed recipients">
                  {recipients.map((person) => (
                    <li key={person.id}>
                      <strong>{person.name}</strong>
                      {' · '}
                      <time dateTime={person.at}>{deliveryTime(person.at)}</time>
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3>Files</h3>
                {run.fileAvailable ? (
                  <RunDownload runId={run.id} />
                ) : (
                  <p>Report file unavailable</p>
                )}
              </section>
              <p>Run ID · {run.id}</p>
            </>
          ) : (
            <p>No signed mail server receipt is recorded for this selection.</p>
          )}
        </div>
        <footer>
          <button type="button" onClick={close}>
            Close
          </button>
          <button type="button" onClick={history}>
            Delivery history
          </button>
        </footer>
      </div>
    </dialog>
  );
}
