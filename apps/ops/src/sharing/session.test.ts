import { describe, it, expect, vi } from 'vitest';
import { SharingSession, SharingError, sharingRefreshDelay } from './session';
const tokens = {
  accessToken: 'test-access',
  refreshToken: 'test-refresh',
  account: { role: 'commuter', phoneRegistrationPending: false },
};
const ok = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
describe('account-bound trip sharing', () => {
  it('sends only commuter web metadata and keeps credentials separate from Ops', async () => {
    sessionStorage.clear();
    sessionStorage.setItem('trotxi.ops.refresh', 'ops-session');
    const transport = vi
      .fn()
      .mockResolvedValueOnce(ok(tokens))
      .mockResolvedValueOnce(ok({ state: 'pending', journey: null }));
    const session = new SharingSession('https://api.example.test', transport);
    await session.signIn('0241234567', 'test-password');
    await session.request('/v1/me/shared-trips/request-access', {
      method: 'POST',
      body: JSON.stringify({ token: 'x'.repeat(43) }),
    });
    expect(sessionStorage.getItem('trotxi.ops.refresh')).toBe('ops-session');
    const request = transport.mock.calls[1][1];
    expect(request.headers['X-Trotxi-Client']).toBe('commuter');
    expect(request.headers['X-Trotxi-Platform']).toBe('web');
    expect(request.headers.Authorization).toBe('Bearer test-access');
    expect(request.referrerPolicy).toBe('no-referrer');
    expect(sessionStorage.getItem('trotxi.sharing.refresh')).toBe('test-refresh');
    expect([...Object.values(sessionStorage)].join()).not.toContain('x'.repeat(43));
  });
  it('rejects stale responses after signing out', async () => {
    let resolve!: (value: Response) => void;
    const transport = vi
      .fn()
      .mockResolvedValueOnce(ok(tokens))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((done) => {
            resolve = done;
          }),
      );
    const session = new SharingSession('https://api.example.test', transport);
    await session.signIn('0241234567', 'test-password');
    const pending = session.request('/v1/me/shared-trips/access');
    session.clear();
    resolve(ok({ state: 'approved', journey: { routeName: 'private' } }));
    await expect(pending).rejects.toBeInstanceOf(SharingError);
  });
  it('shares a single refresh and never retries ahead of Retry-After', async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(ok(tokens))
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '60' } }));
    const session = new SharingSession('https://api.example.test', transport);
    await session.signIn('0241234567', 'test-password');
    await expect(session.request('/v1/me/shared-trips/access')).rejects.toMatchObject({
      status: 429,
    });
    await expect(session.request('/v1/me/shared-trips/access')).rejects.toMatchObject({
      status: 429,
    });
    expect(transport).toHaveBeenCalledTimes(2);
    for (const sample of [0, 0.1, 0.5, 1])
      expect(sharingRefreshDelay(61000, 1000, sample)).toBeGreaterThanOrEqual(60000);
    expect(sharingRefreshDelay(0, 1000, 0)).toBe(12000);
    expect(sharingRefreshDelay(0, 1000, 1)).toBeCloseTo(18000);
  });
  it('rejects an Ops account rather than opening sharing as an admin', async () => {
    const transport = vi.fn().mockResolvedValue(ok({ ...tokens, account: { role: 'admin' } }));
    const session = new SharingSession('https://api.example.test', transport);
    await expect(session.signIn('0241234567', 'test-password')).rejects.toMatchObject({
      status: 403,
    });
    expect(session.signedIn).toBe(false);
  });
});
