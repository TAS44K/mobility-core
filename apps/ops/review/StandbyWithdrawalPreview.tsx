import { useContext, useEffect, useId, useRef, useState } from 'react';
import { DismissRegular } from '@fluentui/react-icons';
import { OpsAppearance } from '../src/components/OpsArtwork';
import './rider-offer.css';

export function StandbyWithdrawalPreview() {
  const [step, setStep] = useState<'offer' | 'confirm' | 'result'>('confirm');
  return (
    <main className="rk-directory-page">
      <section className="rk-offer-withdrawn">
        <h1>{step === 'result' ? 'Offer withdrawn · Preview' : 'Standby offer preview'}</h1>
        <p>
          {step === 'result'
            ? 'The sample request remains on the waitlist.'
            : 'Review the withdrawal screen with a sample rider and offer.'}
        </p>
        <button type="button" onClick={() => setStep('confirm')}>
          Preview withdrawal
        </button>
      </section>
      {step === 'confirm' && (
        <PreviewDialog close={() => setStep('offer')} previewResult={() => setStep('result')} />
      )}
    </main>
  );
}

function PreviewDialog({ close, previewResult }: { close: () => void; previewResult: () => void }) {
  const theme = useContext(OpsAppearance);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="rider-withdraw-dialog"
      data-appearance={theme}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="rider-withdraw-layout">
        <header>
          <div>
            <h2 id={title}>Withdraw service offer?</h2>
            <p>Sample rider · Standby preview</p>
          </div>
          <button type="button" aria-label="Close withdrawal" onClick={close}>
            <DismissRegular />
          </button>
        </header>
        <div className="rider-withdraw-scroll">
          <section>
            <h3>Current offer</h3>
            <strong>Awaiting rider acceptance</strong>
            <p>Sample route · Monday, Wednesday and Friday</p>
          </section>
          <section>
            <h3>Effect of withdrawal</h3>
            <strong>This offer will no longer be available</strong>
            <p>The request remains on the waitlist.</p>
          </section>
          <p className="rider-withdraw-note">
            This preview uses a sample offer. No rider record or payment is changed.
          </p>
        </div>
        <footer>
          <button type="button" onClick={close} autoFocus>
            Keep offer
          </button>
          <button type="button" onClick={previewResult}>
            Preview withdrawal
          </button>
        </footer>
      </div>
    </dialog>
  );
}
