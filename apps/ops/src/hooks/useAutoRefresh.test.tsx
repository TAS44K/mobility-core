import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAutoRefresh } from './useAutoRefresh';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('staggers refreshes and switches from idle to live without duplicate timers', () => {
  const refresh = vi.fn();
  const { rerender, unmount } = renderHook(({ delay }) => useAutoRefresh(refresh, delay), {
    initialProps: { delay: 60_000 as number | null },
  });
  act(() => vi.advanceTimersByTime(60_000));
  expect(refresh).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(6_000));
  expect(refresh).toHaveBeenCalledTimes(1);
  rerender({ delay: 15_000 });
  act(() => vi.advanceTimersByTime(16_500));
  expect(refresh).toHaveBeenCalledTimes(2);
  rerender({ delay: null });
  act(() => vi.advanceTimersByTime(120_000));
  expect(refresh).toHaveBeenCalledTimes(2);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('cancels hidden-tab timers and uses the latest callback on resume', () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const first = vi.fn();
  const latest = vi.fn();
  const { rerender, unmount } = renderHook(({ refresh }) => useAutoRefresh(refresh, 15_000), {
    initialProps: { refresh: first },
  });
  visibility.mockReturnValue('hidden');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  act(() => vi.advanceTimersByTime(120_000));
  expect(first).not.toHaveBeenCalled();
  rerender({ refresh: latest });
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  act(() => vi.advanceTimersByTime(16_500));
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  unmount();
  act(() => vi.advanceTimersByTime(120_000));
  expect(latest).toHaveBeenCalledTimes(1);
});
