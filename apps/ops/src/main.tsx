import { StrictMode, lazy, Suspense } from 'react';
import { sharedTripLabel } from './components/opening-mark';
import { OpeningScreen } from './components/OpeningScreen';
import { createRoot } from 'react-dom/client';
const sharing = window.location.pathname.replace(/\/$/, '') === '/shared-trip';
const Root = sharing
  ? lazy(() =>
      import('./sharing/SharedTripApp').then((module) => ({ default: module.SharedTripApp })),
    )
  : lazy(() => import('./App').then((module) => ({ default: module.App })));
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<OpeningScreen label={sharing ? sharedTripLabel : undefined} />}>
      <Root />
    </Suspense>
  </StrictMode>,
);
