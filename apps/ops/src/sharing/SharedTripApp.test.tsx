import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../components/LiveMap', () => ({ LiveMap: () => <div>Bus map</div> }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
it('a fresh invitation replaces old access, hides the route pending approval and starts refresh only when live', async () => {
  sessionStorage.clear();
  sessionStorage.setItem('trotxi.sharing.access', 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');
  window.history.replaceState(null, '', '/shared-trip/#share=' + 'x'.repeat(43));
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  let approved = false,
    reads = 0;
  let withdrawn = false;
  let finishWithdrawal: (() => void) | undefined;
  const accessId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
  const transport = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.endsWith('/v1/auth/phone/password'))
      return new Response(
        JSON.stringify({
          data: { accessToken: 'access', refreshToken: 'refresh', account: { role: 'commuter' } },
        }),
      );
    if (path.endsWith('/v1/me/terms'))
      return new Response(
        JSON.stringify({ data: { acceptanceRequired: false, currentVersion: '2026-11-22' } }),
      );
    if (path.endsWith('/withdraw'))
      return new Promise<Response>((resolve) => {
        finishWithdrawal = () => {
          withdrawn = true;
          resolve(
            new Response(
              JSON.stringify({ data: { id: accessId, state: 'withdrawn', journey: null } }),
            ),
          );
        };
      });
    if (path.includes('/v1/me/shared-trips/')) {
      if (!path.endsWith('request-access')) reads++;
      const data = {
        id: accessId,
        state: withdrawn ? 'withdrawn' : approved ? 'approved' : 'pending',
        ownerName: 'Ama',
        journey:
          approved && !withdrawn
            ? {
                ownerName: 'Ama',
                routeName: 'Private route',
                vehiclePlate: null,
                live: { state: 'live', position: null },
              }
            : null,
      };
      return new Response(JSON.stringify({ data }));
    }
    throw new Error('Unexpected request ' + path);
  });
  vi.stubGlobal('fetch', transport);
  const { SharedTripApp } = await import('./SharedTripApp');
  render(<SharedTripApp />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Ghana mobile number'), {
    target: { value: '0241234567' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Request access' })).toBeEnabled());
  expect(reads).toBe(0);
  expect(window.location.hash).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Request access' }));
  await screen.findByRole('heading', { name: 'Waiting for approval' });
  expect(screen.queryByText('Private route')).toBeNull();
  await waitFor(() => expect(reads).toBeGreaterThan(0));
  vi.useFakeTimers();
  const pendingReads = reads;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(reads).toBe(pendingReads);
  approved = true;
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Check status' }));
  });
  expect(screen.getByRole('heading', { name: 'Following this journey' })).toBeInTheDocument();
  const liveReads = reads;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(19000);
  });
  expect(reads).toBeGreaterThan(liveReads);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Stop following' }));
  });
  const beforeWithdrawal = reads;
  await act(async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(reads).toBe(beforeWithdrawal);
  await act(async () => {
    finishWithdrawal!();
  });
  expect(screen.getByRole('heading', { name: 'You stopped following' })).toBeInTheDocument();
  expect(screen.queryByText('Ama · Private route')).toBeNull();
  const endedReads = reads;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(reads).toBe(endedReads);
});
