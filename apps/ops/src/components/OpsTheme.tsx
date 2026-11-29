import { FluentProvider } from '@fluentui/react-components';
import { useState, type ReactNode } from 'react';
import { OpsAppearance } from './OpsArtwork';
import { trotxiDark, trotxiLight } from '../theme';

export type AppearanceControls = { appearance: 'light' | 'dark'; toggleAppearance: () => void };
export function OpsTheme({ children }: { children: (controls: AppearanceControls) => ReactNode }) {
  const [appearance, setAppearance] = useState<'dark' | 'light'>(() => {
    try {
      return window.localStorage.getItem('trotxi-ops-appearance') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const toggleAppearance = () => {
    setAppearance((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem('trotxi-ops-appearance', next);
      } catch {
        // Appearance still changes in memory when storage is disabled.
      }
      return next;
    });
  };
  return (
    <FluentProvider
      theme={appearance === 'dark' ? trotxiDark : trotxiLight}
      data-theme={appearance}
      style={{ minHeight: '100vh' }}
    >
      <OpsAppearance.Provider value={appearance}>
        {children({ appearance, toggleAppearance })}
      </OpsAppearance.Provider>
    </FluentProvider>
  );
}
