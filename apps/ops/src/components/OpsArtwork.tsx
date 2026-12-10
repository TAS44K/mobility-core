import { createContext, useContext } from 'react';

export const OpsAppearance = createContext<'light' | 'dark'>('light');

/** The two sets of illustrations are the original light and dark Figma exports. */
export function OpsArtwork({
  name,
  className,
  inverse = false,
  workspace = 'platform',
  format = 'svg',
}: {
  name: string;
  className?: string;
  inverse?: boolean;
  workspace?:
    | 'platform'
    | 'home'
    | 'dispatch'
    | 'trip'
    | 'network'
    | 'fleet'
    | 'drivers'
    | 'riders'
    | 'standby'
    | 'payments'
    | 'support'
    | 'reports'
    | 'people'
    | 'access'
    | 'profile'
    | 'audit';
  format?: 'svg' | 'png' | 'webp';
}) {
  const theme = useContext(OpsAppearance);
  const appearance = inverse ? (theme === 'light' ? 'dark' : 'light') : theme;
  return (
    <img
      alt=""
      aria-hidden="true"
      className={className}
      src={`/figma/${workspace}/${appearance}/${name}.${format}`}
    />
  );
}
