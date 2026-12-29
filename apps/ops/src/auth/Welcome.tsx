import { LockClosed16Regular } from '@fluentui/react-icons';
import { useEffect, useState } from 'react';
import { hasPendingInvitation } from '../api/session';
import { OpsArtwork } from '../components/OpsArtwork';
import { AccessHeader } from './AccessHeader';
import { SignIn } from './SignIn';
import './welcome.css';

const steps = [
  ['Set the network', 'Live routes, vehicles, captains and demand in one view.'],
  ['Make decisions', 'Assign, reroute and coordinate with operational context.'],
  [
    'Keep everyone moving',
    'Resolve incidents and support commuters without losing the bigger picture.',
  ],
];
const seenKey = 'trotxi-ops-welcome-v1';

function firstLaunch() {
  // Leave shared, invitation and operational links on their original path.
  if (location.pathname !== '/' || location.search || location.hash || hasPendingInvitation())
    return false;
  try {
    return localStorage.getItem(seenKey) !== 'seen';
  } catch {
    return false;
  }
}

export function SignedOut() {
  const [step, setStep] = useState(() => (firstLaunch() ? 'welcome' : 'sign-in'));
  useEffect(() => {
    if (step === 'continued') {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>('.rk-access-sign-in h1')?.focus({ preventScroll: true });
    }
  }, [step]);
  if (step !== 'welcome') return <SignIn />;
  return (
    <Welcome
      enter={() => {
        try {
          localStorage.setItem(seenKey, 'seen');
        } catch {
          /* Continue with sign-in even without storage. */
        }
        setStep('continued');
      }}
    />
  );
}

function Welcome({ enter }: { enter: () => void }) {
  return (
    <main className="rk-access rk-welcome">
      <div className="rk-access-canvas">
        <div className="rk-access-atmosphere" aria-hidden="true" />
        <AccessHeader firstLaunch />
        <section className="rk-welcome-card" aria-labelledby="rk-welcome-title">
          <h1 id="rk-welcome-title">Welcome to Routekeeper HQ</h1>
          <p>Your secure workspace for keeping every trip, team and response connected.</p>
          <ol>
            {steps.map(([title, copy], i) => (
              <li key={title}>
                <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <strong>{title}</strong>
                  <p>{copy}</p>
                </div>
              </li>
            ))}
          </ol>
          <button type="button" className="rk-access-continue" onClick={enter}>
            Continue to HQ
          </button>
          <small>Your administrator must provision your Routekeeper account before sign-in.</small>
        </section>
        <div className="rk-access-story">
          <div className="rk-access-landmarks" aria-hidden="true" />
          <div className="rk-access-story-copy">
            <span role="img" aria-label="Trotxi">
              <OpsArtwork
                className="rk-access-wordmark"
                workspace="access"
                name="trotxi-wordmark"
              />
            </span>
            <h2>The network is ready for you.</h2>
            <p>
              See service conditions, coordinate teams and resolve disruptions from one connected
              HQ.
            </p>
          </div>
          <div className="rk-access-vehicle" aria-hidden="true">
            <OpsArtwork
              className="rk-access-van"
              workspace="access"
              name="trotxi-van"
              format="webp"
            />
          </div>
          <dl className="rk-welcome-metrics" aria-label="Available after sign-in">
            {['Live Trips', 'On Time', 'Coverage'].map((label) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd aria-label="Sign in to view">
                  <LockClosed16Regular aria-hidden="true" />
                </dd>
              </div>
            ))}
          </dl>
          <div className="rk-access-trust">Secure workspace · Role-based access</div>
        </div>
      </div>
    </main>
  );
}
