import { useEffect, useRef } from 'react';

/** Refresh data quietly, with staggered requests, only while the tab is visible. */
export function useAutoRefresh(refresh: () => void, delay: number | null) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (delay === null) return;
    let timer: number | undefined;
    const cancel = () => window.clearTimeout(timer);
    const schedule = () => {
      cancel();
      if (document.visibilityState === 'hidden') return;
      timer = window.setTimeout(
        () => {
          refreshRef.current();
          schedule();
        },
        delay * (1 + Math.random() * 0.2),
      );
    };
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [delay]);
}
