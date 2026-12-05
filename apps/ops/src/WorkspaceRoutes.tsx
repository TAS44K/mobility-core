import { lazy, Suspense, useContext } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LoadingPage } from './components/Page';
import { Shell } from './components/Shell';
import { RoutekeeperSplash } from './components/RoutekeeperSplash';
import { ReviewContext } from './components/ReviewContext';
import type { AppearanceControls } from './components/OpsTheme';

const Overview = lazy(() =>
  import('./screens/Overview').then((module) => ({ default: module.Overview })),
);
const Team = lazy(() => import('./screens/Team').then((module) => ({ default: module.Team })));
const Trips = lazy(() => import('./screens/Trips').then((module) => ({ default: module.Trips })));
const Network = lazy(() =>
  import('./screens/Network').then((module) => ({ default: module.Network })),
);
const Fleet = lazy(() => import('./screens/Fleet').then((module) => ({ default: module.Fleet })));
const Riders = lazy(() =>
  import('./screens/Riders').then((module) => ({ default: module.Riders })),
);
const Support = lazy(() =>
  import('./screens/Support').then((module) => ({ default: module.Support })),
);
const Payments = lazy(() =>
  import('./screens/Payments').then((module) => ({ default: module.Payments })),
);
const Platform = lazy(() =>
  import('./screens/Platform').then((module) => ({ default: module.Platform })),
);
const Reports = lazy(() =>
  import('./screens/Reports').then((module) => ({ default: module.Reports })),
);
const Delivery = lazy(() =>
  import('./screens/Delivery').then((module) => ({ default: module.Delivery })),
);
const Audit = lazy(() => import('./screens/Audit').then((module) => ({ default: module.Audit })));
const Profile = lazy(() =>
  import('./screens/Profile').then((module) => ({ default: module.Profile })),
);
const AccessPreview = lazy(() => import('./auth/AccessPreview'));
const People = lazy(() =>
  import('./screens/People').then((module) => ({ default: module.People })),
);
const Standby = lazy(() =>
  import('./screens/Standby').then((module) => ({ default: module.Standby })),
);

/** Mounted behind Ops authentication in the deployed console. */
export function WorkspaceRoutes({ appearance, toggleAppearance }: AppearanceControls) {
  const review = useContext(ReviewContext);
  return (
    <Suspense fallback={<LoadingPage />}>
      <Routes>
        {review && <Route path="splash" element={<RoutekeeperSplash />} />}
        {review && <Route path="access" element={<AccessPreview />} />}
        <Route element={<Shell appearance={appearance} toggleAppearance={toggleAppearance} />}>
          <Route index element={<Overview />} />
          <Route path="trips" element={<Trips />} />
          <Route path="network" element={<Network />} />
          <Route path="fleet" element={<Fleet view="vehicles" />} />
          <Route path="drivers" element={<Fleet view="drivers" />} />
          <Route path="riders" element={<Riders />} />
          <Route path="standby" element={<Standby />} />
          <Route path="support" element={<Support />} />
          <Route path="payments" element={<Payments />} />
          <Route path="reports" element={<Reports />} />
          <Route path="people" element={<People />} />
          <Route path="delivery" element={<Delivery />} />
          <Route path="team" element={<Team />} />
          <Route path="audit" element={<Audit />} />
          <Route path="platform" element={<Platform />} />
          <Route path="profile" element={<Profile />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
