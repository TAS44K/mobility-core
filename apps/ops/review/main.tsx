import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { OpsTheme } from '../src/components/OpsTheme';
import { ReviewContext } from '../src/components/ReviewContext';
import { WorkspaceRoutes } from '../src/WorkspaceRoutes';
import '../src/styles.css';
import './review.css';

// Stable preview paths survive the private site's sign-in redirect.
const entry = location.pathname.match(/^\/review\/access\/live\/(sign-in|splash)\.html$/);
if (entry && !location.hash) {
  history.replaceState(
    null,
    '',
    location.pathname + (entry[1] === 'sign-in' ? '#/access' : '#/splash'),
  );
}

createRoot(document.getElementById('root')!).render(
  <ReviewContext.Provider value={true}>
    <OpsTheme>
      {(controls) => (
        <HashRouter>
          <WorkspaceRoutes {...controls} />
        </HashRouter>
      )}
    </OpsTheme>
  </ReviewContext.Provider>,
);
