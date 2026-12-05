import { startTransition, useOptimistic } from 'react';

/** Keep each keystroke visible while the router publishes the new query string. */
export function useSearchText(value: string, updateUrl: (value: string) => void) {
  const [text, enterText] = useOptimistic(value);
  return [
    text,
    (next: string) => {
      startTransition(() => {
        enterText(next);
        updateUrl(next);
      });
    },
  ] as const;
}
