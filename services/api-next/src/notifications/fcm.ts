import { importPKCS8, SignJWT } from 'jose';

export class PushSendError extends Error {
  constructor(
    readonly retryable: boolean,
    readonly invalidToken = false,
  ) {
    super('push_provider_failed');
  }
}
export class PushExpiredError extends PushSendError {
  constructor() {
    super(false);
  }
}
export type PushKind =
  'reservation_prompt' | 'driver_assignment' | 'inbox_update' | 'trip_update' | 'bus_near';
export interface PushSender {
  send(
    token: string,
    notificationId: string,
    resourceId: string,
    kind?: PushKind,
    expiresAt?: Date,
  ): Promise<string>;
}
/** Fixed Google endpoints; service-account token_uri is never used as a URL. */
export class FcmSender implements PushSender {
  private credentials: { project_id: string; client_email: string; private_key: string };
  private cached?: { token: string; until: number };
  private refreshing?: Promise<string>;
  constructor(
    json: string,
    private request: typeof fetch = fetch,
  ) {
    let c;
    try {
      c = JSON.parse(json);
    } catch {
      throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT');
    }
    if (!c || typeof c !== 'object') throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT');
    if (
      c.type !== 'service_account' ||
      typeof c.project_id !== 'string' ||
      !/^[a-z0-9-]{6,63}$/.test(c.project_id) ||
      typeof c.client_email !== 'string' ||
      !c.client_email.endsWith('.iam.gserviceaccount.com') ||
      typeof c.private_key !== 'string' ||
      !c.private_key.includes('BEGIN PRIVATE KEY')
    )
      throw new Error('Invalid FIREBASE_SERVICE_ACCOUNT');
    this.credentials = c;
  }
  private async body(res: Response): Promise<any> {
    if (!res.body) throw new PushSendError(true);
    const reader = res.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > 65536) {
          await reader.cancel();
          throw new PushSendError(true);
        }
        chunks.push(part.value);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } finally {
      reader.releaseLock();
    }
  }
  private async access(): Promise<string> {
    if (this.cached && this.cached.until > Date.now()) return this.cached.token;
    if (!this.refreshing) {
      this.refreshing = this.refreshAccess().finally(() => {
        this.refreshing = undefined;
      });
    }
    return this.refreshing;
  }
  private async refreshAccess(): Promise<string> {
    const c = this.credentials;
    const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(c.client_email)
      .setAudience('https://oauth2.googleapis.com/token')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(await importPKCS8(c.private_key, 'RS256'));
    const res = await this.request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });
    if (!res.ok) throw new PushSendError(true);
    const data = (await this.body(res)) as { access_token?: string; expires_in?: number };
    if (
      typeof data.access_token !== 'string' ||
      data.access_token.length > 8192 ||
      !Number.isFinite(data.expires_in)
    )
      throw new PushSendError(true);
    this.cached = {
      token: data.access_token,
      until: Date.now() + Math.max(0, Math.min(data.expires_in!, 3600) - 60) * 1000,
    };
    return data.access_token;
  }
  async send(
    token: string,
    notificationId: string,
    reservationId: string,
    kind: PushKind = 'reservation_prompt',
    expiresAt?: Date,
  ): Promise<string> {
    try {
      const access = await this.access();
      // OAuth may have taken the last seconds of an offer. Never enqueue an
      // expired hint or let the provider keep it past the response deadline.
      const now = Date.now();
      // A moved departure still matters to a phone that was offline for longer
      // than the usual five minutes, so hold that alert until the trip leaves.
      const longest = kind === 'trip_update' ? 86400 : 300;
      const ttl = expiresAt
        ? Math.min(longest, Math.floor((expiresAt.getTime() - now) / 1000))
        : 300;
      if (!Number.isFinite(ttl) || ttl < 1) throw new PushExpiredError();
      const res = await this.request(
        `https://fcm.googleapis.com/v1/projects/${this.credentials.project_id}/messages:send`,
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title:
                  kind === 'bus_near'
                    ? 'Your bus is close'
                    : kind === 'trip_update'
                      ? 'Your trip has changed'
                      : kind === 'inbox_update'
                        ? expiresAt
                          ? 'Your Trotxi plan offer is ready'
                          : 'Your Trotxi inbox has an update'
                        : kind === 'driver_assignment'
                          ? 'Your schedule changed'
                          : 'Confirm your commute',
                body:
                  kind === 'bus_near'
                    ? 'Head to your pickup stop. Open Trotxi to follow the bus.'
                    : kind === 'trip_update'
                      ? 'Open Trotxi to check your trip before you travel.'
                      : kind === 'inbox_update'
                        ? expiresAt
                          ? 'Open Trotxi to review your commute offer.'
                          : 'Open Trotxi to review your trip-sharing update.'
                        : kind === 'driver_assignment'
                          ? 'Open Trotxi Driver to refresh your assignments.'
                          : 'Open Trotxi to confirm or decline your upcoming trip.',
              },
              // Installed apps ignore types they do not know. A trip update opens
              // the inbox, so it travels under the type they already handle.
              data:
                kind === 'reservation_prompt'
                  ? { type: kind, notificationId, reservationId }
                  : { type: kind === 'trip_update' ? 'inbox_update' : kind, notificationId },
              android: { ttl: `${ttl}s`, collapse_key: notificationId },
              apns: {
                headers: {
                  'apns-collapse-id': notificationId,
                  'apns-expiration': String(Math.floor(now / 1000) + ttl),
                },
              },
            },
          }),
        },
      );
      const data = (await this.body(res)) as {
        name?: string;
        error?: { details?: Array<{ errorCode?: string }> };
      };
      if (!res.ok) {
        if (res.status === 401) this.cached = undefined;
        const dead = data.error?.details?.some((d) => d.errorCode === 'UNREGISTERED') ?? false;
        throw new PushSendError(
          res.status === 429 || res.status >= 500 || res.status === 401,
          dead,
        );
      }
      if (typeof data.name !== 'string' || data.name.length > 512) throw new PushSendError(true);
      return data.name;
    } catch (e) {
      if (e instanceof PushSendError) throw e;
      throw new PushSendError(true);
    }
  }
}
