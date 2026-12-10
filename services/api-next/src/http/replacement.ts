import { AuthService } from '../auth/service.js';
import type { AuthOptions } from '../auth/service.js';
import { createTransportApp } from './app.js';
import type { AppOptions } from './app.js';
import { DriverService } from '../auth/driver-service.js';
import type { DriverCredentialEmail } from '../notifications/email.js';
import { BoardingService } from '../boarding/service.js';
import type { BoardingOptions } from '../boarding/service.js';
import { fail } from '../transport/errors.js';

// Composition boundary: no bearer-header test fallback, no stateless session
// shortcut. Still refuses startup without the real reservation coordinator.
// This is a factory, not deployment wiring or permission to start a listener.
export type ComposedServices = Partial<
  Pick<
    AppOptions,
    | 'payments'
    | 'membership'
    | 'standby'
    | 'pricing'
    | 'purchases'
    | 'account'
    | 'config'
    | 'refunds'
    | 'inbox'
    | 'sharing'
  >
>;
export function createReplacementApp(
  options: Omit<
    AppOptions,
    'auth' | 'drivers' | 'boarding' | 'verifyAccess' | 'authorizeSession'
  > & {
    identity: Omit<AuthOptions, 'pool' | 'cursorSecret'>;
    credentialReplayKey: Buffer;
    /** Where driver sign-in details are emailed. Absent: email is refused, not faked. */
    driverEmail?: DriverCredentialEmail;
    driverSms?: DriverCredentialEmail;
    boarding?: Omit<BoardingOptions, 'pool' | 'authorizeSession'>;
    /**
     * Services that need the session authorizer identity owns. They are built
     * from the one AuthService composed here rather than from a second
     * instance over the same pool, so there is exactly one place a session is
     * judged. Supplying a service directly instead still works and is what the
     * per-domain tests do.
     */
    compose?: (identity: {
      auth: AuthService;
      authorizeSession: AuthService['authorizeSession'];
    }) => ComposedServices;
  },
) {
  let account = options.account;
  const auth = new AuthService({
    ...options.identity,
    pool: options.pool,
    cursorSecret: options.cursorSecret,
    eraseOperator: async (c, actor, target) => {
      if (!account)
        fail(503, 'account_erasure_unavailable', 'Account deletion is temporarily unavailable.');
      await account.eraseOperator(c, actor, target);
    },
    eraseCommuter: async (c, actor, target) => {
      if (!account)
        fail(503, 'account_erasure_unavailable', 'Account deletion is temporarily unavailable.');
      await account.eraseCommuter(c, actor, target);
    },
  });
  if (
    options.credentialReplayKey?.equals(Buffer.from(options.identity.access.secret)) ||
    options.credentialReplayKey?.equals(options.cursorSecret) ||
    options.credentialReplayKey?.equals(Buffer.from(options.identity.pinSecret)) ||
    (options.identity.providerEncryptionKey &&
      options.credentialReplayKey?.equals(options.identity.providerEncryptionKey))
  )
    throw new Error('Credential replay key must be separate from other application keys');
  const drivers = new DriverService({
    pool: options.pool,
    auth,
    pinSecret: options.identity.pinSecret,
    replayKey: options.credentialReplayKey,
    cursorSecret: options.cursorSecret,
    ...(options.driverEmail ? { email: options.driverEmail } : {}),
    ...(options.driverSms ? { sms: options.driverSms } : {}),
  });
  if (
    options.boarding &&
    [
      Buffer.from(options.identity.access.secret),
      Buffer.from(options.identity.pinSecret),
      options.cursorSecret,
      options.credentialReplayKey,
      options.identity.providerEncryptionKey,
    ].some((key) => key && options.boarding!.proofKey?.equals(key))
  )
    throw new Error('Boarding proof key must be separate from other application keys');
  const boarding = options.boarding
    ? new BoardingService({
        ...options.boarding,
        pool: options.pool,
        authorizeSession: auth.authorizeSession,
      })
    : undefined;
  const composed = options.compose?.({ auth, authorizeSession: auth.authorizeSession }) ?? {};
  account = composed.account ?? account;
  return createTransportApp({
    ...options,
    ...composed,
    supportPhoneKey: options.identity.phoneIdentityKey,
    auth,
    drivers,
    boarding,
    verifyAccess: auth.tokens.verify,
    authorizeSession: auth.authorizeActor,
  });
}
