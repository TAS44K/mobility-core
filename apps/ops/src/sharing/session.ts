import type { components } from '../generated/api';
export type SharedTrip = components['schemas']['SharedTrip'];
type Tokens = components['schemas']['Tokens'];
const refreshKey = 'trotxi.sharing.refresh';
export class SharingError extends Error {
  constructor(
    readonly status: number,
    readonly retryAt = 0,
  ) {
    super(
      status === 429
        ? 'Please wait before trying again.'
        : status === 401
          ? 'Please sign in again.'
          : 'Could not complete this request. Please try again.',
    );
  }
}
export class SharingSession {
  private token: string | null = null;
  private epoch = 0;
  private refreshing: Promise<void> | null = null;
  private controllers = new Set<AbortController>();
  private retryAt = 0;
  constructor(
    readonly baseUrl: string,
    private readonly transport: typeof fetch = globalThis.fetch.bind(globalThis),
    private readonly storage: Storage = sessionStorage,
  ) {}
  get signedIn() {
    return this.token !== null;
  }
  get generation() {
    return this.epoch;
  }
  clear() {
    this.epoch++;
    this.token = null;
    this.storage.removeItem(refreshKey);
    for (const controller of this.controllers) controller.abort();
    this.controllers.clear();
  }
  private save(tokens: Tokens, epoch: number) {
    if (epoch !== this.epoch) throw new SharingError(401);
    if (tokens.account.role !== 'commuter' || tokens.account.phoneRegistrationPending) {
      this.clear();
      throw new SharingError(403);
    }
    this.token = tokens.accessToken;
    this.storage.setItem(refreshKey, tokens.refreshToken);
  }
  async restore() {
    if (!this.storage.getItem(refreshKey)) return;
    try {
      await this.refresh();
    } catch (error) {
      this.clear();
      throw error;
    }
  }
  async signIn(phone: string, password: string) {
    this.clear();
    const epoch = this.epoch;
    const tokens = await this.request<Tokens>(
      '/v1/auth/phone/password',
      { method: 'POST', body: JSON.stringify({ phone, password }) },
      false,
    );
    this.save(tokens, epoch);
  }
  async logout() {
    const refreshToken = this.storage.getItem(refreshKey);
    this.clear();
    if (refreshToken)
      await this.request(
        '/v1/auth/logout',
        { method: 'POST', body: JSON.stringify({ refreshToken }) },
        false,
      ).catch(() => {});
  }
  private async refresh() {
    if (this.refreshing) return this.refreshing;
    const epoch = this.epoch,
      refreshToken = this.storage.getItem(refreshKey);
    if (!refreshToken) throw new SharingError(401);
    const pending = this.request<Tokens>(
      '/v1/auth/refresh',
      { method: 'POST', body: JSON.stringify({ refreshToken }) },
      false,
    ).then((tokens) => this.save(tokens, epoch));
    this.refreshing = pending;
    try {
      await pending;
    } finally {
      if (this.refreshing === pending) this.refreshing = null;
    }
  }
  async request<T>(
    path: string,
    init: RequestInit = {},
    authorized = true,
    retry = true,
  ): Promise<T> {
    if (Date.now() < this.retryAt) throw new SharingError(429, this.retryAt);
    const epoch = this.epoch;
    if (authorized && !this.token) throw new SharingError(401);
    const controller = new AbortController();
    this.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await this.transport(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: {
          'Content-Type': 'application/json',
          'X-Trotxi-Client': 'commuter',
          'X-Trotxi-Platform': 'web',
          'X-Trotxi-Build': '1',
          ...(authorized ? { Authorization: `Bearer ${this.token}` } : {}),
        },
      });
      if (epoch !== this.epoch) throw new SharingError(401);
      if (response.status === 401 && authorized && retry) {
        await this.refresh();
        if (epoch !== this.epoch) throw new SharingError(401);
        return this.request<T>(path, init, true, false);
      }
      if (response.status === 429) {
        const value = response.headers.get('Retry-After');
        const seconds = value && /^\d+$/.test(value) ? Number(value) * 1000 : 0;
        this.retryAt = Math.max(
          Date.now() + 1000,
          seconds ? Date.now() + seconds : Date.parse(value ?? '') || Date.now() + 15000,
        );
      }
      if (!response.ok) {
        if (response.status === 401 && authorized) this.clear();
        throw new SharingError(response.status, this.retryAt);
      }
      if (response.status === 204) return undefined as T;
      const body = (await response.json()) as { data: T };
      if (epoch !== this.epoch) throw new SharingError(401);
      return body.data;
    } finally {
      clearTimeout(timeout);
      this.controllers.delete(controller);
    }
  }
}
// A server cooldown is a floor, not a target that negative jitter may shorten.
export function sharingRefreshDelay(retryAt = 0, now = Date.now(), random = Math.random()) {
  const normal = 15000 * (0.8 + random * 0.4);
  return Math.max(normal, retryAt - now) + (retryAt > now ? random * 3000 : 0);
}
