import { createContext, useContext } from 'react';

export const OpsAppearance = createContext<'light' | 'dark'>('light');

/** The two sets of illustrations are the original light and dark Figma exports. */
export function OpsArtwork({
  name,
  className,
  inverse = false,
}: {
  name: string;
  className?: string;
  inverse?: boolean;
}) {
  const theme = useContext(OpsAppearance);
  const appearance = inverse ? (theme === 'light' ? 'dark' : 'light') : theme;
  return (
    <img
      alt=""
      aria-hidden="true"
      className={className}
      src={`/figma/platform/${appearance}/${name}.svg`}
    />
  );
}
