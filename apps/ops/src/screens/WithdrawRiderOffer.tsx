import { useContext, useEffect, useId, useRef, useState } from 'react';
import { DismissRegular } from '@fluentui/react-icons';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { OpsAppearance } from '../components/OpsArtwork';
import type { components } from '../generated/api';
import { weekdays } from './standby-offers';
import './rider-offer.css';

type Application = components['schemas']['StandbyApplication'];

export function WithdrawRiderOffer({
  application,
  close,
  withdrawn,
  refresh,
}: {
  application: Application;
  close: () => void;
  withdrawn: () => void;
  refresh: () => void;
}) {
  const { session } = useAuth();
  const theme = useContext(OpsAppearance);
  const dialog = useRef<HTMLDialogElement>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const title = useId();
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  const offer = application.offer;
  async function confirm() {
    if (!offer || sending.current || stale) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await session.client.POST('/v1/ops/standby/{id}/offers/withdraw', {
        params: { path: { id: application.id }, header: opsHeaders },
        body: { offerId: offer.id },
      });
      if (r.error) {
        if ([404, 409, 412].includes(r.response.status)) setStale(true);
        throw new Error(r.error.error.message);
      }
      withdrawn();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Withdrawal could not be confirmed. Try again.',
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="rider-withdraw-dialog"
      data-appearance={theme}
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!sending.current) close();
      }}
    >
      <div className="rider-withdraw-layout">
        <header>
          <div>
            <h2 id={title}>Withdraw service offer?</h2>
            <p>
              {application.riderName} · {application.riderId}
            </p>
          </div>
          <button type="button" aria-label="Close withdrawal" onClick={close} disabled={busy}>
            <DismissRegular />
          </button>
        </header>
        <div className="rider-withdraw-scroll">
          <section>
            <h3>Current offer</h3>
            <strong>
              {offer && Date.parse(offer.expiresAt) <= Date.now()
                ? 'Offer expired'
                : 'Awaiting rider acceptance'}
            </strong>
            <p>
              {application.routeName} ·{' '}
              {application.travelDays.map((day) => weekdays[day - 1]).join(', ') ||
                'Travel days unreported'}
            </p>
          </section>
          <section>
            <h3>Effect of withdrawal</h3>
            <strong>This offer will no longer be available</strong>
            <p>The request remains on the waitlist.</p>
          </section>
          <p className="rider-withdraw-note">
            Confirm only after checking that the offer has not been accepted.
          </p>
          {error && (
            <p role="alert">
              {error}
              {stale && (
                <button type="button" onClick={refresh}>
                  Reload offer status
                </button>
              )}
            </p>
          )}
        </div>
        <footer>
          <button type="button" onClick={close} disabled={busy} autoFocus>
            Keep offer
          </button>
          <button type="button" onClick={() => void confirm()} disabled={busy || stale}>
            {busy ? 'Withdrawing…' : 'Withdraw offer'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
