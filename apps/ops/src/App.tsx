import { Button } from '@fluentui/react-components';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { PasskeyGate, AuthFrame } from './auth/PasskeyGate';
import { SignIn } from './auth/SignIn';
import { LoadingPage } from './components/Page';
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
  if (restoring) return <LoadingPage />;
  if (!account) return <SignIn />;
  if (account.role !== 'admin')
    return (
      <AuthFrame
        title="This account has no Ops access"
        copy="You are signed in, but this Google account is not an approved Trotxi operator."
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
