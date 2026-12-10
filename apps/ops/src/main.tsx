import { StrictMode, lazy, Suspense } from 'react';
import { RoutekeeperSplash } from './components/RoutekeeperSplash';
import { OpeningScreen } from './components/OpeningScreen';
import { createRoot } from 'react-dom/client';
const sharing = window.location.pathname.replace(/\/$/, '') === '/shared-trip';
const Root = sharing
  ? lazy(() =>
      import('./sharing/SharedTripApp').then((module) => ({ default: module.SharedTripApp })),
    )
  : lazy(() => import('./App').then((module) => ({ default: module.App })));
if (!sharing) void import('./styles.css');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={sharing ? <OpeningScreen sharedTrip /> : <RoutekeeperSplash />}>
      <Root />
    </Suspense>
  </StrictMode>,
);
