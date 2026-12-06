import type { ReactNode } from 'react';
import { GoogleButton } from './GoogleButton';
import { AuthFrame } from './PasskeyGate';

export function SignIn({ action = <GoogleButton /> }: { action?: ReactNode }) {
  return (
    <AuthFrame
      signIn
      title="Sign in to Routekeeper HQ"
      copy="Use your invited Google account. Operating partner staff have read-only Observer access to their company’s fleet."
    >
      {action}
      <div className="auth-note">Trotxi staff also verify their identity with a passkey.</div>
    </AuthFrame>
  );
}
