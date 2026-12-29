import { CalendarLtr20Regular } from '@fluentui/react-icons';
import { useContext, useEffect, useState } from 'react';
import { OpsArtwork } from '../components/OpsArtwork';
import { OpsAppearanceControls } from '../components/OpsTheme';

const accraDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Accra',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});
const accraTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Accra',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

export function AccessHeader({ firstLaunch = false }: { firstLaunch?: boolean }) {
  const controls = useContext(OpsAppearanceControls);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const parts = accraTime.formatToParts(now);
  const part = (name: string) => parts.find((p) => p.type === name)?.value;
  return (
    <header className="rk-access-header">
      <time
        className="rk-access-clock"
        dateTime={now.toISOString()}
        aria-label={accraTime.format(now) + ', ' + accraDate.format(now) + ', Accra'}
      >
        <b>{part('hour')}</b>
        <span>:</span>
        <b>{part('minute')}</b>
        <small>{part('dayPeriod')}</small>
        <small className="rk-access-date">
          {accraDate.format(now)}
          <CalendarLtr20Regular aria-hidden="true" />
        </small>
      </time>
      <div className="rk-access-identity" aria-label="Trotxi Routekeeper HQ">
        <OpsArtwork className="rk-access-mobile-brand" workspace="access" name="trotxi-wordmark" />
        <strong className="rk-access-hq">HQ</strong>
      </div>
      <div className="rk-access-bar">
        {firstLaunch && <span className="rk-first-launch">First launch</span>}
        <span>Secure access</span>
        {controls && (
          <button
            type="button"
            aria-label={
              'Switch to ' + (controls.appearance === 'dark' ? 'light' : 'dark') + ' mode'
            }
            onClick={controls.toggleAppearance}
          >
            <OpsArtwork name="theme" />
          </button>
        )}
      </div>
    </header>
  );
}
