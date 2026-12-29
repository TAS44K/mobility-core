import { Button } from '@fluentui/react-components';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { PasskeyGate, AuthFrame } from './auth/PasskeyGate';
import { OperatorFleet } from './screens/OperatorFleet';
import { SignedOut } from './auth/Welcome';
import { OpeningScreen } from './components/OpeningScreen';
import './styles.css';
import { CommuterEmailAccess } from './auth/CommuterEmailAccess';
import { OpsTheme } from './components/OpsTheme';
import { WorkspaceRoutes } from './WorkspaceRoutes';

export function App() {
  return (
    <OpsTheme>
      {(controls) =>
        window.location.pathname === '/account-access' ? (
          <CommuterEmailAccess />
        ) : (
          <AuthProvider>
            <Entry {...controls} />
          </AuthProvider>
        )
      }
    </OpsTheme>
  );
}

function Entry({
  appearance,
  toggleAppearance,
}: {
  appearance: 'dark' | 'light';
  toggleAppearance: () => void;
}) {
  const { account, restoring, session } = useAuth();
  if (restoring) return <OpeningScreen />;
  if (!account) return <SignedOut />;
  if (account.role === 'commuter' && account.fleetMonitoring)
    return <OperatorFleet appearance={appearance} toggleAppearance={toggleAppearance} />;
  if (account.role !== 'admin')
    return (
      <AuthFrame
        title="This account has no Ops access"
        copy="Ask the Trotxi team to check which Google account was granted access."
      >
        <Button appearance="primary" onClick={() => void session.logout()}>
          Use another account
        </Button>
      </AuthFrame>
    );
  return (
    <PasskeyGate>
      <BrowserRouter>
        <WorkspaceRoutes appearance={appearance} toggleAppearance={toggleAppearance} />
      </BrowserRouter>
    </PasskeyGate>
  );
}
