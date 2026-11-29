import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { OpsTheme } from '../src/components/OpsTheme';
import { ReviewContext } from '../src/components/ReviewContext';
import { WorkspaceRoutes } from '../src/WorkspaceRoutes';
import '../src/styles.css';
import './review.css';

const branchUrl = 'https://github.com/TAS44K/mobility-core/tree/preview/ops-ui';
const revision = import.meta.env.VITE_OPS_REVIEW_REVISION || '';
createRoot(document.getElementById('root')!).render(
  <ReviewContext.Provider value={true}>
    <OpsTheme>
      {(controls) => (
        <>
          <aside aria-label="Branch preview" className="ops-review-banner">
            <strong>Branch preview</strong>
            <span>Operational data disconnected</span>
            <a
              href={
                revision ? 'https://github.com/TAS44K/mobility-core/commit/' + revision : branchUrl
              }
              target="_blank"
              rel="noreferrer"
            >
              {revision ? 'Build ' + revision.slice(0, 7) : 'View branch'}
            </a>
          </aside>
          <HashRouter>
            <WorkspaceRoutes {...controls} />
          </HashRouter>
        </>
      )}
    </OpsTheme>
  </ReviewContext.Provider>,
);
