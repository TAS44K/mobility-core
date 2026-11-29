import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { OpsTheme } from '../src/components/OpsTheme';
import { ReviewContext } from '../src/components/ReviewContext';
import { WorkspaceRoutes } from '../src/WorkspaceRoutes';
import '../src/styles.css';
import './review.css';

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
