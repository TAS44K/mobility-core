import { Button, Spinner } from '@fluentui/react-components';
import { useContext, useEffect, useRef, useState } from 'react';
import { OpsAppearance } from '../components/OpsArtwork';
import { useAuth } from './AuthContext';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize(input: {
            client_id: string;
            callback: (value: { credential: string }) => void;
          }): void;
          renderButton(element: HTMLElement, options: Record<string, unknown>): void;
          cancel(): void;
        };
      };
    };
  }
}

export function GoogleButton() {
  const { session } = useAuth();
  const appearance = useContext(OpsAppearance);
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  useEffect(() => {
    if (!clientId) {
      setState('error');
      setMessage('Google sign-in is not configured for this website.');
      return;
    }
    let resizeObserver: ResizeObserver | undefined;
    const render = () => {
      const target = host.current;
      const provider = window.google?.accounts.id;
      if (!provider || !target) return;
      provider.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          setState('loading');
          void session
            .signInGoogle(credential)
            .then(() => setState('ready'))
            .catch((error: Error) => {
              setMessage(error.message);
              setState('error');
            });
        },
      });
      let drawnWidth = 0;
      const fitButton = () => {
        const width = Math.min(360, target.clientWidth || 360);
        if (width === drawnWidth) return;
        drawnWidth = width;
        target.replaceChildren();
        provider.renderButton(target, {
          type: 'standard',
          theme: appearance === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width,
        });
      };
      fitButton();
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(fitButton);
        resizeObserver.observe(target);
      }
      setState('ready');
    };
    const existing = document.querySelector<HTMLScriptElement>('script[data-trotxi-google]');
    const script = existing ?? document.createElement('script');
    const onError = () => {
      script.remove();
      setMessage('Google sign-in could not load. Check your connection and try again.');
      setState('error');
    };
    if (existing && window.google) render();
    else {
      script.addEventListener('load', render, { once: true });
      script.addEventListener('error', onError, { once: true });
      if (!existing) {
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.trotxiGoogle = 'true';
        document.head.append(script);
      }
    }
    return () => {
      resizeObserver?.disconnect();
      script.removeEventListener('load', render);
      script.removeEventListener('error', onError);
    };
  }, [clientId, session, attempt, appearance]);

  if (state === 'error')
    return (
      <div className="auth-actions">
        <div className="error-box">{message}</div>
        <Button
          appearance="primary"
          onClick={() => {
            setMessage('');
            setState('loading');
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  return (
    <div className="auth-actions">
      {state === 'loading' && <Spinner label="Preparing secure sign in" />}
      {/* Google owns every child of this host. Keeping React-rendered children
          outside it prevents the provider widget and React from removing the
          same DOM node during development remounts or a slow script load. */}
      <div ref={host} />
    </div>
  );
}
