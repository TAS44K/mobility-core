import { OpsArtwork } from '../components/OpsArtwork';
import { Button, Spinner } from '@fluentui/react-components';
import { startRegistration } from '@simplewebauthn/browser';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { components } from '../generated/api';
import { opsHeaders } from '../api/session';
import { useAuth } from './AuthContext';
import { verifyExistingPasskey } from './verifyExistingPasskey';

type Status = components['schemas']['PasskeyStatus'];

export function PasskeyGate({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: responseError } = await session.client.GET('/v1/auth/passkeys', {
      params: { header: opsHeaders },
    });
    if (responseError) throw new Error(responseError.error.message);
    setStatus(data.data);
  }, [session]);

  useEffect(() => {
    void load().catch((value: Error) => setError(value.message));
  }, [load]);

  useEffect(() => {
    const requireElevation = () => {
      setError('');
      setStatus((current) => (current ? { ...current, verified: false } : current));
    };
    session.addEventListener('elevation-required', requireElevation);
    return () => session.removeEventListener('elevation-required', requireElevation);
  }, [session]);

  const verify = async () => {
    setWorking(true);
    setError('');
    try {
      if (!status?.registered) {
        const started = await session.client.POST('/v1/auth/passkeys/registration/options', {
          params: { header: opsHeaders },
        });
        if (started.error) throw new Error(started.error.error.message);
        const credential = await startRegistration({ optionsJSON: started.data.data as never });
        const finished = await session.client.POST('/v1/auth/passkeys/registration/verification', {
          params: { header: opsHeaders },
          body: credential as never,
        });
        if (finished.error) throw new Error(finished.error.error.message);
      } else {
        await verifyExistingPasskey(session);
      }
      await load();
    } catch (value) {
      setError(
        value instanceof Error ? value.message : 'The passkey check could not be completed.',
      );
    } finally {
      setWorking(false);
    }
  };

  if (!status && !error)
    return (
      <AuthFrame title="Checking secure access" copy="Your operator session is being verified.">
        <Spinner size="large" />
      </AuthFrame>
    );
  if (!status)
    return (
      <AuthFrame title="Secure access unavailable" copy="We could not check your passkey status.">
        <div className="error-box" role="alert">
          {error}
        </div>
        <Button
          appearance="primary"
          disabled={working}
          onClick={() => {
            setWorking(true);
            setError('');
            void load()
              .catch((value: Error) => setError(value.message))
              .finally(() => setWorking(false));
          }}
        >
          Try again
        </Button>
      </AuthFrame>
    );
  if (status?.verified) return children;
  return (
    <AuthFrame
      title={status?.registered ? 'One final security check' : 'Create secure access'}
      copy={
        status?.registered
          ? 'Use your passkey to protect live routes, commuter data and operational decisions.'
          : 'Create a passkey with this device or a security key. No password or recovery code will be stored.'
      }
    >
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      <Button appearance="primary" size="large" disabled={working} onClick={() => void verify()}>
        {working
          ? 'Waiting for passkey…'
          : status?.registered
            ? 'Verify with passkey'
            : 'Create passkey'}
      </Button>
      <div className="auth-note">
        Passkeys are bound to this Ops website and require your device unlock. If every passkey is
        lost, a superadmin must reset access.
      </div>
    </AuthFrame>
  );
}

export function AuthFrame({
  title,
  copy,
  children,
}: {
  title: string;
  copy: string;
  children: ReactNode;
}) {
  return (
    <main className="rk-access">
      <div className="rk-access-canvas">
        <OpsArtwork
          className="rk-access-atmosphere"
          workspace="access"
          name="accra-landmarks"
          format="webp"
        />
        <header className="rk-access-header">
          <strong>Routekeeper HQ</strong>
          <span>Secure access</span>
        </header>
        <section className="rk-access-story" aria-label="Trotxi Routekeeper HQ">
          <OpsArtwork
            className="rk-access-landmarks"
            workspace="access"
            name="accra-landmarks"
            format="webp"
          />
          <div>
            <span role="img" aria-label="Trotxi">
              <OpsArtwork
                className="rk-access-wordmark"
                workspace="access"
                name="trotxi-wordmark"
              />
            </span>
            <h2>Secure access. Clear control.</h2>
            <p>Enter Routekeeper HQ with the role, region and safeguards assigned to you.</p>
          </div>
          <OpsArtwork
            className="rk-access-van"
            workspace="access"
            name="trotxi-van"
            format="webp"
          />
        </section>
        <section className="rk-access-form">
          <div>
            <small>Welcome Back, Routekeeper</small>
            <h1>{title}</h1>
            <p>{copy}</p>
          </div>
          <div className="auth-actions">{children}</div>
          <p className="rk-access-help">Need access? Contact your organisation’s superadmin.</p>
        </section>
      </div>
    </main>
  );
}
