import { beginTransaction } from '../db/transaction.js';
import { checkOpsPermission } from './ops-permissions.js';
import { createHmac } from 'node:crypto';
import { activeCompany, isOperatorAssetRead } from '../transport/fleet-access.js';
import type { Pool, PoolClient } from 'pg';
import { errors as joseErrors } from 'jose';
import { ZodError } from 'zod';
import { TransportError, fail, mapDatabaseError, requireReason } from '../transport/errors.js';
import type { Actor, AuthorizedActor } from '../transport/service.js';
import { cursorCodec } from '../transport/cursor.js';
import { accessTokens, hashToken, newRefresh, providerTokenBox } from './credentials.js';
import type { AccessConfig } from './credentials.js';
import type { IdTokenVerifier, Provider, VerifiedIdentity } from './types.js';
import type { AppleTokenClient } from './apple-token-types.js';
import { normalizeDriverCode, verifyDriverPin } from './driver-pin.js';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { PasskeyRelyingParty, StoredPasskey } from './passkeys.js';
import { phoneIdentity, phoneVerificationStatus, type PhoneOtp } from './phone-otp.js';
import { fullName } from './full-name.js';
import { checkPassword, hashPassword } from './password.js';
import { acceptCurrentTerms, recordCommuterTermsAcceptance, termsStatus } from './terms.js';
import { sharedAdmission } from '../runtime/admission.js';
import {
  EmailAuth,
  emailOperations,
  normalizeEmail,
  publicEmailOperations,
  type CommuterEmail,
  type EmailOperation,
} from './email-auth.js';
import {
  OpsTeam,
  teamOperations,
  teamLock,
  claimInvitation,
  finishInvitation,
  requireSuperadmin,
  requireRecentPasskey,
  type OpsInvitationEmail,
  type TeamOperation,
} from './ops-team.js';

export const authOperations = [
  ...emailOperations,
  ...teamOperations,
  'signInOpsGoogle',
  'requestPhoneSignIn',
  'verifyPhoneSignIn',
  'signInPhonePassword',
  'resetPhonePassword',
  'completePhoneRegistration',
  'startPhoneVerification',
  'confirmPhoneVerification',
  'getVerification',
  'signInGoogle',
  'signInApple',
  'signInDriver',
  'refreshSession',
  'logoutSession',
  'getAccount',
  'getTermsStatus',
  'acceptTerms',
  'listSessions',
  'revokeSession',
  'getPasskeyStatus',
  'startPasskeyRegistration',
  'finishPasskeyRegistration',
  'startPasskeyAuthentication',
  'finishPasskeyAuthentication',
  'resetOperatorPasskeys',
] as const;
/** The only operations an admin session that has not passed the check may call. */
export const passkeyOperations = [
  'getPasskeyStatus',
  'startPasskeyRegistration',
  'finishPasskeyRegistration',
  'startPasskeyAuthentication',
  'finishPasskeyAuthentication',
  'resetOperatorPasskeys',
] as const;
type PasskeyOperation = (typeof passkeyOperations)[number];
/**
 * How long a passed check lasts. The design's session card says eight hours,
 * one shift: after that the console asks for a code again, and the session
 * itself stays signed in.
 */
export const ADMIN_ELEVATION_HOURS = 8;
const PASSKEY_CHALLENGE_SECONDS = 300;
export const publicAuthOperations = [
  ...publicEmailOperations,
  'signInOpsGoogle',
  'requestPhoneSignIn',
  'verifyPhoneSignIn',
  'signInPhonePassword',
  'resetPhonePassword',
  'signInGoogle',
  'signInApple',
  'signInDriver',
  'refreshSession',
  'logoutSession',
] as const;
export type AuthOperation = (typeof authOperations)[number];
/** A lockout the client can wait out. The HTTP layer turns this into Retry-After. */
export class LockedError extends TransportError {
  constructor(
    code: string,
    message: string,
    public readonly retryAfterSeconds: number,
  ) {
    super(423, code, message);
  }
}
export class DriverLockedError extends LockedError {
  constructor(retryAfterSeconds: number) {
    super('driver_locked', 'Too many attempts. Please try again later.', retryAfterSeconds);
  }
}
export interface AuthOptions {
  commuterEmail?: CommuterEmail;
  opsEmail?: OpsInvitationEmail;
  opsOrigin?: string;
  eraseOperator?: (c: PoolClient, actor: Actor, target: string) => Promise<void>;
  eraseCommuter?: (c: PoolClient, actor: Actor, target: string) => Promise<void>;
  phoneOtp?: PhoneOtp;
  phoneIdentityKey?: Buffer;
  pool: Pool;
  access: AccessConfig;
  pinSecret: string;
  cursorSecret: Buffer;
  refreshTtlDays: number;
  shiftTtlHours: number;
  google?: IdTokenVerifier;
  apple?: IdTokenVerifier;
  appleTokens?: AppleTokenClient;
  providerEncryptionKey?: Buffer;
  /** Standards verifier bound to the exact Ops origin and relying-party ID. */
  passkeys?: PasskeyRelyingParty;
  // URL signing must be local; never make a network call while holding auth locks.
  avatarUrl?: (objectKey: string) => string;
}
type User = {
  first_name?: string | null;
  last_name?: string | null;
  other_names?: string | null;
  id: string;
  role: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_object_key: string | null;
  created_at: Date;
  deleted_at: Date | null;
  phone_registration_pending?: boolean;
  is_superadmin?: boolean;
  ops_invite_pending?: boolean;
};
const denied = () => new TransportError(401, 'unauthenticated', 'Sign in to continue.');
const result = (data?: unknown) => ({
  status: data === undefined ? 204 : 200,
  headers: {} as Record<string, string>,
  body: data === undefined ? undefined : { data },
});

export class AuthService {
  readonly tokens;
  private readonly cursor;
  private readonly box;
  constructor(private readonly options: AuthOptions) {
    this.tokens = accessTokens(options.access);
    this.cursor = cursorCodec(options.cursorSecret);
    if (
      Buffer.byteLength(options.pinSecret) < 32 ||
      !Number.isInteger(options.refreshTtlDays) ||
      options.refreshTtlDays <= 0 ||
      options.refreshTtlDays > 90 ||
      !Number.isInteger(options.shiftTtlHours) ||
      options.shiftTtlHours <= 0 ||
      options.shiftTtlHours > 24
    )
      throw new Error('Explicit PIN secret and bounded device/shift lifetimes required');
    if (options.appleTokens && !options.providerEncryptionKey)
      throw new Error('Apple code exchange requires encrypted credential storage');
    this.box = options.providerEncryptionKey
      ? providerTokenBox(options.providerEncryptionKey)
      : undefined;
  }

  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.options.pool.connect();
    try {
      await beginTransaction(client);
      const output = await work(client);
      await client.query('COMMIT');
      return output;
    } catch (error) {
      await client.query('ROLLBACK');
      throw mapDatabaseError(error);
    } finally {
      client.release();
    }
  }
  private async now(client: PoolClient): Promise<Date> {
    return (await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
  }
  private account(user: User) {
    if (user.avatar_object_key && !this.options.avatarUrl)
      fail(503, 'avatar_signer_unavailable', 'Account details are temporarily unavailable.');
    return {
      id: user.id,
      role: user.role,
      displayName: user.display_name || 'New user',
      firstName: user.first_name ?? null,
      lastName: user.last_name ?? null,
      otherNames: user.other_names ?? null,
      email: user.email,
      phone: user.phone,
      avatarUrl: user.avatar_object_key ? this.options.avatarUrl!(user.avatar_object_key) : null,
      createdAt: user.created_at.toISOString(),
      isSuperadmin: user.is_superadmin === true,
      phoneRegistrationPending: user.phone_registration_pending === true,
    };
  }
  // Global auth lock order: user, session, refresh credential, driver/credential.
  // Exclusive user locks serialize refresh/revoke/PIN state against transport's
  // shared session authorization for the whole command transaction.
  private async user(client: PoolClient, id: string, write = false): Promise<User> {
    const row = (
      await client.query<User>(
        `SELECT * FROM app.users WHERE id=$1 AND deleted_at IS NULL FOR ${write ? 'UPDATE' : 'SHARE'}`,
        [id],
      )
    ).rows[0];
    if (!row) throw denied();
    return row;
  }
  private async driverAllowed(
    client: PoolClient,
    user: User,
  ): Promise<{ id: string; must_change_pin: boolean } | undefined> {
    if (user.role !== 'driver') return undefined;
    const row = (
      await client.query(
        `SELECT d.id, c.status, c.must_change_pin FROM app.drivers d JOIN app.driver_credentials c ON c.driver_id=d.id
      WHERE d.user_id=$1 AND d.archived_at IS NULL FOR SHARE OF d,c`,
        [user.id],
      )
    ).rows[0];
    if (!row || row.status !== 'active') throw denied();
    return row;
  }
  // Used by transport INSIDE its transaction. A valid signature is not access.
  /**
   * Every authenticated request passes through here, and so does the second
   * factor: an admin session that has not passed the passkey check, or
   * passed it more than a shift ago, is refused. 403 and not 401, because the
   * session is valid and the client must send the operator through passkey
   * verification, not sign out.
   *
   * allowUnelevated is for the passkey endpoints alone, which are how an
   * admin gets from signed in to verified.
   *
   * The same holds for a driver on an operations-issued temporary PIN: the
   * session is real, but it reaches nothing operational until the driver has
   * set a private PIN. allowPinSetup is for reading their own record and
   * changing the PIN, the only two things that session is for.
   */
  readonly authorizeSession = async (
    client: PoolClient,
    actor: Actor,
    options: {
      operation?: string;
      allowUnelevated?: boolean;
      allowPinSetup?: boolean;
      allowPhoneRegistration?: boolean;
    } = {},
  ): Promise<void> => {
    await this.authorizeActor(client, actor, options);
  };

  // Reuse checked identity within the caller's transaction only. Keep the
  // user -> session -> driver lock order used by revocation and PIN changes.
  readonly authorizeActor = async (
    client: PoolClient,
    actor: Actor,
    options: {
      operation?: string;
      allowUnelevated?: boolean;
      allowPinSetup?: boolean;
      allowPhoneRegistration?: boolean;
    } = {},
  ): Promise<AuthorizedActor> => {
    const user = await this.user(client, actor.userId);
    const session = (
      await client.query(
        `SELECT id,issued_for,
          (admin_verified_at IS NOT NULL
            AND admin_verified_at > clock_timestamp() - make_interval(hours => ${ADMIN_ELEVATION_HOURS}))
            AS elevated
        FROM app.auth_sessions
        WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR SHARE`,
        [actor.sessionId, actor.userId],
      )
    ).rows[0];
    if (!session) throw denied();
    if (user.phone_registration_pending && !options.allowPhoneRegistration)
      fail(403, 'registration_required', 'Complete account registration before continuing.');
    if (user.ops_invite_pending) {
      const valid = (
        await client.query(
          "SELECT 1 FROM app.ops_invitations WHERE user_id=$1 AND state='claimed' AND expires_at>clock_timestamp()",
          [user.id],
        )
      ).rowCount;
      if (!valid) fail(403, 'invitation_expired', 'Ask a superadmin for a new invitation.');
      if (!options.allowUnelevated) fail(403, 'passkey_required', 'Complete your passkey setup.');
    }
    const driver = await this.driverAllowed(client, user);
    if (driver?.must_change_pin && !options.allowPinSetup)
      fail(403, 'pin_change_required', 'Set your own PIN before you continue.');
    if (user.role === 'admin' && !session.elevated && !options.allowUnelevated)
      fail(403, 'passkey_required', 'Use your passkey to continue.');
    if (session.issued_for === 'fleet_operator') {
      if (
        user.role !== 'commuter' ||
        !isOperatorAssetRead(options.operation) ||
        !(await activeCompany(client, user.id))
      )
        fail(403, 'fleet_scope_required', 'This session can only monitor its assigned fleet.');
    } else if (isOperatorAssetRead(options.operation)) {
      fail(403, 'fleet_scope_required', 'Sign in with your approved company account.');
    }
    checkOpsPermission(user, session.issued_for, options.operation);
    return { role: user.role, driverId: driver?.id ?? null };
  };

  private async issue(
    client: PoolClient,
    user: User,
    sessionId: string,
    expiresAt: Date,
    now: Date,
    fleetOnly = false,
  ) {
    const refreshToken = newRefresh();
    await client.query(
      'INSERT INTO app.refresh_credentials(token_hash,session_id,created_at,expires_at) VALUES ($1,$2,$3,$4)',
      [hashToken(refreshToken), sessionId, now, expiresAt],
    );
    const accessExpires = new Date(
      Math.min(expiresAt.getTime(), now.getTime() + this.options.access.ttlSeconds * 1000),
    );
    // Sign before COMMIT: signing/storage failures leave the old refresh usable.
    const accessToken = await this.tokens.sign(
      { userId: user.id, sessionId, ...(fleetOnly ? { fleetOnly: true } : {}) },
      user.role,
      now,
      accessExpires,
    );
    return {
      accessToken,
      refreshToken,
      accessExpiresAt: new Date(Math.floor(accessExpires.getTime() / 1000) * 1000).toISOString(),
      refreshExpiresAt: expiresAt.toISOString(),
      account: { ...this.account(user), ...(fleetOnly ? { fleetMonitoring: true } : {}) },
    };
  }
  private async newSession(
    client: PoolClient,
    user: User,
    ttlMs: number,
    rolling = true,
    issuedFor: 'interactive' | 'fleet_operator' = 'interactive',
  ) {
    const now = await this.now(client),
      expires = new Date(now.getTime() + ttlMs);
    const row = (
      await client.query(
        `INSERT INTO app.auth_sessions(user_id,created_at,expires_at,refresh_ttl_seconds,issued_for) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [user.id, now, expires, rolling ? Math.ceil(ttlMs / 1000) : null, issuedFor],
      )
    ).rows[0];
    return this.issue(client, user, row.id, expires, now, issuedFor === 'fleet_operator');
  }

  async social(
    provider: Provider,
    input: {
      idToken: string;
      nonce?: string;
      displayName?: string;
      authorizationCode?: string;
      invitationToken?: string;
      acceptedTerms?: unknown;
      termsVersion?: unknown;
    },
    opsOnly = false,
  ) {
    const verifier = this.options[provider];
    if (!verifier) fail(503, 'provider_unavailable', 'This sign-in provider is not configured.');
    let identity: VerifiedIdentity;
    try {
      identity = await verifier.verify(input.idToken, input.nonce);
    } catch (error) {
      if (
        (error instanceof joseErrors.JOSEError && !(error instanceof joseErrors.JWKSTimeout)) ||
        error instanceof ZodError ||
        (error instanceof Error &&
          /^(Apple (email not verified|nonce mismatch|token carries a nonce)|Google email not verified)/.test(
            error.message,
          ))
      )
        throw denied();
      fail(503, 'provider_unavailable', 'The sign-in provider is temporarily unavailable.');
    }
    if (identity.provider !== provider || !identity.providerId || identity.providerId.length > 1024)
      throw denied();
    // Match the existing best-effort Apple code capture. Never hold SQL locks
    // during provider calls. Erasure/revocation orchestration is a later slice.
    let encrypted: string | null = null;
    if (provider === 'apple' && input.authorizationCode && this.options.appleTokens) {
      try {
        const token = await this.options.appleTokens.exchangeCode(input.authorizationCode);
        if (token.refreshToken) encrypted = this.box!.seal(token.refreshToken, identity.providerId);
      } catch {
        /* Invalid/already-used optional code never invalidates a verified ID token. */
      }
    }
    return this.transaction(async (client) => {
      // Prevent concurrent first sign-ins from leaving an unlinked user behind.
      if (identity.email)
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('email-auth:'||$1,0))", [
          identity.email.trim().toLowerCase(),
        ]);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        JSON.stringify(['auth-identity', provider, identity.providerId]),
      ]);
      const existing = (
        await client.query(
          'SELECT user_id FROM app.auth_identities WHERE provider=$1 AND subject=$2',
          [provider, identity.providerId],
        )
      ).rows[0];
      let user: User;
      if (opsOnly && input.invitationToken) {
        const userId = await claimInvitation(
          client,
          identity,
          input.invitationToken,
          existing?.user_id,
        );
        if (!existing)
          await client.query(
            'INSERT INTO app.auth_identities(user_id,provider,subject) VALUES ($1,$2,$3)',
            [userId, provider, identity.providerId],
          );
        user = await this.user(client, userId, true);
      } else if (existing) {
        user = await this.user(client, existing.user_id, true);
        if (!user.email && identity.email)
          await client.query('UPDATE app.users SET email=$2 WHERE id=$1', [
            user.id,
            identity.email,
          ]);
        if (encrypted)
          await client.query(
            'UPDATE app.auth_identities SET provider_token_ciphertext=$3 WHERE provider=$1 AND subject=$2',
            [provider, identity.providerId, encrypted],
          );
      } else {
        if (opsOnly)
          fail(
            403,
            'ops_access_required',
            'This account has not been invited to Trotxi Operations.',
          );
        if (
          identity.email &&
          (
            await client.query(
              `SELECT 1 FROM app.email_credentials e
          JOIN app.users u ON u.id=e.user_id WHERE e.email=$1 AND e.verified_at IS NOT NULL AND u.deleted_at IS NULL`,
              [identity.email.trim().toLowerCase()],
            )
          ).rowCount
        )
          fail(
            409,
            'signin_method_conflict',
            'Use email sign-in for this account. Matching emails do not link accounts automatically.',
          );
        const displayName =
          (identity.displayName || (provider === 'apple' ? input.displayName : '') || 'New user')
            .trim()
            .slice(0, 200) || 'New user';
        user = (
          await client.query<User>(
            `INSERT INTO app.users(role,display_name,email) VALUES ('commuter',$1,$2) RETURNING *`,
            [displayName, identity.email],
          )
        ).rows[0]!;
        await recordCommuterTermsAcceptance(
          client,
          user.id,
          input,
          provider === 'google' ? 'commuter_google_signup' : 'commuter_apple_signup',
        );
        await client.query(
          'INSERT INTO app.auth_identities(user_id,provider,subject,provider_token_ciphertext) VALUES ($1,$2,$3,$4)',
          [user.id, provider, identity.providerId, encrypted],
        );
      }
      if (opsOnly && user.role !== 'admin') {
        if (user.role !== 'commuter' || !existing || !(await activeCompany(client, user.id)))
          fail(
            403,
            'ops_access_required',
            'This account has not been invited to Trotxi Operations.',
          );
        return this.newSession(
          client,
          user,
          this.options.refreshTtlDays * 86400000,
          true,
          'fleet_operator',
        );
      }
      if (opsOnly && provider === 'google' && identity.email && user.role === 'admin') {
        // The verifier requires a signed, verified email claim. Bind it only to the current address.
        await client.query(
          `UPDATE app.users SET report_email_verified_at=clock_timestamp()
           WHERE id=$1 AND deleted_at IS NULL AND lower(email)=lower($2) AND report_email_verified_at IS NULL`,
          [user.id, identity.email],
        );
      }
      await this.driverAllowed(client, user);
      return this.newSession(client, user, this.options.refreshTtlDays * 86400000);
    });
  }

  async driver(input: { code: string; pin: string; ownDevice: boolean }) {
    const output = await this.transaction(async (client) => {
      const match = (
        await client.query(
          `SELECT d.user_id FROM app.driver_credentials c JOIN app.drivers d ON d.id=c.driver_id WHERE c.driver_code=$1`,
          [normalizeDriverCode(input.code)],
        )
      ).rows[0];
      if (!match?.user_id) {
        verifyDriverPin(input.pin, '0'.repeat(64), this.options.pinSecret);
        return denied();
      }
      const user = await this.user(client, match.user_id, true);
      const row = (
        await client.query(
          `SELECT c.*,d.name,d.archived_at FROM app.driver_credentials c JOIN app.drivers d ON d.id=c.driver_id
        WHERE d.user_id=$1 AND c.driver_code=$2 FOR UPDATE OF c FOR SHARE OF d`,
          [user.id, normalizeDriverCode(input.code)],
        )
      ).rows[0];
      if (!row || user.role !== 'driver' || row.archived_at) return denied();
      if (row.status !== 'active')
        return new TransportError(403, 'driver_suspended', 'This driver account is suspended.');
      const now = await this.now(client);
      if (row.locked_until && row.locked_until > now)
        return new DriverLockedError(
          Math.max(1, Math.ceil((row.locked_until.getTime() - now.getTime()) / 1000)),
        );
      if (!verifyDriverPin(input.pin, row.pin_hash, this.options.pinSecret)) {
        const attempts = Number(row.failed_attempts) + 1;
        await client.query(
          `UPDATE app.driver_credentials SET failed_attempts=$2,
          locked_until=CASE WHEN $2>=5 THEN $3::timestamptz+interval '15 minutes' ELSE locked_until END,updated_at=$3 WHERE driver_id=$1`,
          [row.driver_id, attempts, now],
        );
        return attempts >= 5 ? new DriverLockedError(900) : denied();
      }
      await client.query(
        'UPDATE app.driver_credentials SET failed_attempts=0,locked_until=NULL,updated_at=$2 WHERE driver_id=$1',
        [row.driver_id, now],
      );
      // Checked only once the PIN is right, so the answer tells nobody else
      // anything. An expired temporary PIN opens no session at all.
      if (row.must_change_pin && row.temporary_pin_expires_at <= now)
        return new TransportError(
          403,
          'temporary_pin_expired',
          'Your temporary PIN has expired. Ask the Trotxi team for a new one.',
        );
      const tokens = await this.newSession(
        client,
        user,
        input.ownDevice
          ? this.options.refreshTtlDays * 86400000
          : this.options.shiftTtlHours * 3600000,
        input.ownDevice,
      );
      return {
        ...tokens,
        driver: { id: row.driver_id, name: row.name },
        mustChangePin: row.must_change_pin,
        temporaryPinExpiresAt: row.temporary_pin_expires_at
          ? new Date(row.temporary_pin_expires_at).toISOString()
          : null,
      };
    });
    // Expected rejection follows COMMIT, so lockout counters cannot roll back.
    if (output instanceof TransportError) throw output;
    return output;
  }

  async refresh(token: string) {
    const output = await this.transaction(async (client) => {
      const match = (
        await client.query(
          `SELECT s.user_id FROM app.refresh_credentials c JOIN app.auth_sessions s ON s.id=c.session_id WHERE c.token_hash=$1`,
          [hashToken(token)],
        )
      ).rows[0];
      if (!match) return denied();
      const user = await this.user(client, match.user_id, true);
      const row = (
        await client.query(
          `SELECT s.*,c.consumed_at,c.expires_at AS credential_expires_at FROM app.refresh_credentials c JOIN app.auth_sessions s ON s.id=c.session_id
        WHERE c.token_hash=$1 FOR UPDATE OF s,c`,
          [hashToken(token)],
        )
      ).rows[0];
      const now = await this.now(client);
      if (!row || row.expires_at <= now || row.credential_expires_at <= now) return denied();
      if (row.consumed_at) {
        // Baseline actually revokes ALL user sessions, not only a chain. Retain
        // that security behavior explicitly, including lost-response rejection.
        await client.query(
          'UPDATE app.auth_sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1',
          [user.id, now],
        );
        return denied();
      }
      if (row.revoked_at) return denied();
      if (
        row.issued_for === 'fleet_operator' &&
        (user.role !== 'commuter' || !(await activeCompany(client, user.id)))
      )
        return denied();
      await this.driverAllowed(client, user);
      await client.query('UPDATE app.refresh_credentials SET consumed_at=$2 WHERE token_hash=$1', [
        hashToken(token),
        now,
      ]);
      // Do not turn a shared-device shift into a long-lived session on refresh.
      const expires = row.refresh_ttl_seconds
        ? new Date(now.getTime() + row.refresh_ttl_seconds * 1000)
        : row.expires_at;
      await client.query('UPDATE app.auth_sessions SET expires_at=$2 WHERE id=$1', [
        row.id,
        expires,
      ]);
      return this.issue(client, user, row.id, expires, now, row.issued_for === 'fleet_operator');
    });
    if (output instanceof TransportError) throw output;
    return output;
  }
  async logout(token: string) {
    await this.transaction(async (client) => {
      const match = (
        await client.query(
          `SELECT s.user_id FROM app.refresh_credentials c JOIN app.auth_sessions s ON s.id=c.session_id WHERE c.token_hash=$1`,
          [hashToken(token)],
        )
      ).rows[0];
      if (!match) return;
      // A retained predecessor identifies the same session after rotation.
      // Serialize with refresh so logout also revokes a successor issued first.
      await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [match.user_id]);
      await client.query(
        `UPDATE app.auth_sessions s SET revoked_at=COALESCE(s.revoked_at,clock_timestamp())
        FROM app.refresh_credentials c WHERE c.session_id=s.id AND c.token_hash=$1`,
        [hashToken(token)],
      );
    });
  }

  private async passkey(
    name: PasskeyOperation,
    actor: Actor,
    body: any,
    target: string | undefined,
  ) {
    const relyingParty = this.options.passkeys;
    if (!relyingParty)
      fail(503, 'passkeys_unavailable', 'Passkey authentication is not configured here.');
    return this.transaction(async (client) => {
      await teamLock(client);
      const user = await this.user(client, actor.userId, true);

      if (name === 'resetOperatorPasskeys') {
        await this.authorizeSession(client, actor);
        await requireSuperadmin(client, actor);
        await requireRecentPasskey(client, actor);
        if (user.role !== 'admin')
          fail(403, 'forbidden', 'This operation is not available to your account.');
        return this.resetPasskeys(client, actor, target, requireReason(body));
      }

      await this.authorizeSession(client, actor, { allowUnelevated: true });
      if (user.role !== 'admin') fail(403, 'forbidden', 'Passkeys are for operations accounts.');

      const now = await this.now(client);
      const credentials = (
        await client.query(
          `SELECT credential_id,public_key,signature_counter,transports
           FROM app.admin_passkeys
           WHERE user_id=$1 AND revoked_at IS NULL
           ORDER BY created_at,id FOR UPDATE`,
          [user.id],
        )
      ).rows;
      const stored = credentials.map((row): StoredPasskey => ({
        id: row.credential_id,
        publicKey: Uint8Array.from(row.public_key),
        counter: Number(row.signature_counter),
        transports: row.transports,
      }));
      const elevated =
        (
          await client.query(
            `SELECT (admin_verified_at IS NOT NULL
              AND admin_verified_at > $2::timestamptz - make_interval(hours => ${ADMIN_ELEVATION_HOURS}))
              AS elevated
             FROM app.auth_sessions WHERE id=$1 AND user_id=$3`,
            [actor.sessionId, now, actor.userId],
          )
        ).rows[0]?.elevated === true;

      if (name === 'getPasskeyStatus') {
        const pending =
          (
            await client.query(
              `SELECT 1 FROM app.admin_passkey_challenges
               WHERE session_id=$1 AND user_id=$2 AND purpose='registration'
                 AND consumed_at IS NULL AND expires_at>$3 LIMIT 1`,
              [actor.sessionId, user.id, now],
            )
          ).rowCount === 1;
        return result({
          registered: stored.length > 0,
          passkeyCount: stored.length,
          registrationPending: pending,
          verified: elevated,
        });
      }

      if (
        stored.length &&
        (name === 'startPasskeyRegistration' || name === 'finishPasskeyRegistration')
      )
        await requireRecentPasskey(client, actor, { existingCredential: true });

      if (name === 'startPasskeyRegistration') {
        const options = await relyingParty.registrationOptions({
          userId: user.id,
          userName: user.email ?? user.id,
          displayName: user.display_name ?? user.email ?? 'Trotxi operator',
          credentials: stored,
        });
        await this.savePasskeyChallenge(client, actor, 'registration', options.challenge, now);
        await this.passkeyEvent(client, user.id, user.id, 'registration_started');
        return result(options);
      }

      if (name === 'finishPasskeyRegistration') {
        const challenge = await this.passkeyChallenge(client, actor, 'registration', now);
        let registered;
        try {
          registered = await relyingParty.verifyRegistration(
            body as RegistrationResponseJSON,
            challenge,
          );
        } catch {
          fail(400, 'passkey_verification_failed', 'The passkey could not be verified.');
        }
        await client.query(
          `INSERT INTO app.admin_passkeys(
             user_id,credential_id,public_key,signature_counter,transports,
             device_type,backed_up,created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            user.id,
            registered.id,
            Buffer.from(registered.publicKey),
            registered.counter,
            registered.transports ?? [],
            registered.deviceType,
            registered.backedUp,
            now,
          ],
        );
        await this.consumePasskeyChallenge(client, actor, 'registration');
        if (!stored.length) {
          await finishInvitation(client, user.id);
          await this.elevate(client, actor, now);
        }
        await this.passkeyEvent(client, user.id, user.id, 'registered');
        return result();
      }

      if (!stored.length)
        fail(409, 'passkey_not_registered', 'Register a passkey before continuing.');

      if (name === 'startPasskeyAuthentication') {
        const options = await relyingParty.authenticationOptions(stored);
        await this.savePasskeyChallenge(client, actor, 'authentication', options.challenge, now);
        return result(options);
      }

      const challenge = await this.passkeyChallenge(client, actor, 'authentication', now);
      const credentialRow = credentials.find((row) => row.credential_id === String(body?.id ?? ''));
      if (!credentialRow)
        fail(400, 'passkey_verification_failed', 'The passkey could not be verified.');
      const credential: StoredPasskey = {
        id: credentialRow.credential_id,
        publicKey: Uint8Array.from(credentialRow.public_key),
        counter: Number(credentialRow.signature_counter),
        transports: credentialRow.transports,
      };
      let verified;
      try {
        verified = await relyingParty.verifyAuthentication(
          body as AuthenticationResponseJSON,
          challenge,
          credential,
        );
      } catch {
        fail(400, 'passkey_verification_failed', 'The passkey could not be verified.');
      }
      await client.query(
        `UPDATE app.admin_passkeys
         SET signature_counter=$2,device_type=$3,backed_up=$4,last_used_at=$5
         WHERE user_id=$1 AND credential_id=$6 AND revoked_at IS NULL`,
        [user.id, verified.newCounter, verified.deviceType, verified.backedUp, now, credential.id],
      );
      await this.consumePasskeyChallenge(client, actor, 'authentication');
      await finishInvitation(client, user.id);
      await this.elevate(client, actor, now, true);
      await this.passkeyEvent(client, user.id, user.id, 'verified');
      return result();
    });
  }

  private async savePasskeyChallenge(
    client: PoolClient,
    actor: Actor,
    purpose: 'registration' | 'authentication',
    challenge: string,
    now: Date,
  ) {
    const expires = new Date(now.getTime() + PASSKEY_CHALLENGE_SECONDS * 1000);
    await client.query(
      `INSERT INTO app.admin_passkey_challenges(
         session_id,user_id,purpose,challenge,created_at,expires_at,consumed_at
       ) VALUES ($1,$2,$3,$4,$5,$6,NULL)
       ON CONFLICT (session_id,purpose) DO UPDATE
       SET user_id=EXCLUDED.user_id,challenge=EXCLUDED.challenge,
           created_at=EXCLUDED.created_at,expires_at=EXCLUDED.expires_at,
           consumed_at=NULL`,
      [actor.sessionId, actor.userId, purpose, challenge, now, expires],
    );
  }

  private async passkeyChallenge(
    client: PoolClient,
    actor: Actor,
    purpose: 'registration' | 'authentication',
    now: Date,
  ): Promise<string> {
    const row = (
      await client.query(
        `SELECT challenge FROM app.admin_passkey_challenges
         WHERE session_id=$1 AND user_id=$2 AND purpose=$3
           AND consumed_at IS NULL AND expires_at>$4
         FOR UPDATE`,
        [actor.sessionId, actor.userId, purpose, now],
      )
    ).rows[0];
    if (!row) fail(409, 'passkey_challenge_missing', 'Start the passkey check again.');
    return row.challenge;
  }

  private async consumePasskeyChallenge(
    client: PoolClient,
    actor: Actor,
    purpose: 'registration' | 'authentication',
  ) {
    await client.query(
      `UPDATE app.admin_passkey_challenges SET consumed_at=clock_timestamp()
       WHERE session_id=$1 AND user_id=$2 AND purpose=$3 AND consumed_at IS NULL`,
      [actor.sessionId, actor.userId, purpose],
    );
  }

  private async resetPasskeys(
    client: PoolClient,
    actor: Actor,
    target: string | undefined,
    reason: string,
  ) {
    if (!target || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target))
      fail(400, 'invalid_request', 'Invalid account identifier.');
    if (target.toLowerCase() === actor.userId.toLowerCase())
      fail(403, 'self_reset_forbidden', 'Another verified administrator must reset your passkeys.');
    const subject = (
      await client.query(
        'SELECT id,role FROM app.users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',
        [target],
      )
    ).rows[0];
    if (!subject) fail(404, 'not_found', 'Resource not found.');
    if (subject.role !== 'admin')
      fail(409, 'not_an_operator', 'Only operations accounts have passkeys to reset.');
    const now = await this.now(client);
    await client.query(
      'UPDATE app.admin_passkeys SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1',
      [subject.id, now],
    );
    await client.query(
      `UPDATE app.admin_passkey_challenges
       SET consumed_at=COALESCE(consumed_at,$2) WHERE user_id=$1`,
      [subject.id, now],
    );
    await client.query(
      'UPDATE app.auth_sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1',
      [subject.id, now],
    );
    await this.passkeyEvent(client, subject.id, actor.userId, 'reset', reason);
    return result();
  }

  private async elevate(client: PoolClient, actor: Actor, now: Date, authenticated = false) {
    await client.query(
      `UPDATE app.auth_sessions SET admin_verified_at=$3,
        admin_passkey_authenticated_at=CASE WHEN $4 THEN $3 ELSE admin_passkey_authenticated_at END
        WHERE id=$1 AND user_id=$2`,
      [actor.sessionId, actor.userId, now, authenticated],
    );
  }

  private async passkeyEvent(
    client: PoolClient,
    userId: string,
    actorId: string,
    action: 'registration_started' | 'registered' | 'verified' | 'reset',
    reason: string | null = null,
  ) {
    await client.query(
      'INSERT INTO app.admin_passkey_events(user_id,actor_user_id,action,reason) VALUES ($1,$2,$3,$4)',
      [userId, actorId, action, reason],
    );
  }

  private async signInPhonePassword(body: { phone: string; password: string }, sourceIp: string) {
    if (!this.options.phoneIdentityKey || !sourceIp)
      fail(503, 'phone_signin_unavailable', 'Phone sign-in is temporarily unavailable.');
    const { phoneHash } = phoneIdentity(body.phone, this.options.phoneIdentityKey);
    const subject = createHmac('sha256', this.options.cursorSecret)
      .update(`${phoneHash}\0${sourceIp}`)
      .digest('hex');
    const admission = sharedAdmission(this.options.pool);
    if (
      (await admission.spend(`phone-password-source:${subject}`)).count > 6 ||
      (await admission.spend(`phone-password-account:${phoneHash}`)).count > 30
    )
      fail(429, 'rate_limited', 'Too many attempts. Please try again shortly.');
    const credential = (
      await this.options.pool.query(
        `SELECT u.id,e.password_hash,e.version FROM app.auth_identities i
         JOIN app.users u ON u.id=i.user_id AND u.role='commuter' AND u.deleted_at IS NULL
           AND NOT u.phone_registration_pending
         JOIN app.commuter_phone_verifications v ON v.user_id=u.id
           AND v.phone_hash=i.subject AND v.revoked_at IS NULL
         JOIN app.email_credentials e ON e.user_id=u.id
         WHERE i.provider='phone' AND i.subject=$1`,
        [phoneHash],
      )
    ).rows[0];
    if (!(await checkPassword(body.password, credential?.password_hash ?? null)))
      fail(401, 'invalid_credentials', 'Phone number or password is incorrect.');
    return this.transaction(async (c) => {
      const user = await this.user(c, credential.id, true);
      const live = (
        await c.query(
          `SELECT e.version,e.password_hash FROM app.email_credentials e
           JOIN app.commuter_phone_verifications v ON v.user_id=e.user_id AND v.revoked_at IS NULL
           JOIN app.auth_identities i ON i.user_id=e.user_id AND i.provider='phone'
             AND i.subject=v.phone_hash WHERE e.user_id=$1 AND i.subject=$2`,
          [user.id, phoneHash],
        )
      ).rows[0];
      if (
        user.role !== 'commuter' ||
        user.phone_registration_pending ||
        live?.version !== credential.version ||
        live?.password_hash !== credential.password_hash
      )
        fail(401, 'invalid_credentials', 'Phone number or password is incorrect.');
      return this.newSession(c, user, this.options.refreshTtlDays * 86400000);
    });
  }

  /**
   * A new password for whoever holds the phone. Email recovery needs a verified
   * address, which many riders never confirm, and the phone is what they sign
   * in with. The code is the one `requestPhoneSignIn` sends, under its limits.
   */
  private async resetPhonePassword(body: { challengeId: string; code: string; password: string }) {
    const otp = this.options.phoneOtp;
    if (!otp) fail(503, 'phone_signin_unavailable', 'Phone sign-in is not configured yet.');
    const invalid = () =>
      fail(
        401,
        'invalid_otp',
        'This code is invalid, expired or already used. Request a new code.',
      );
    if (!(await otp!.pending(body.challengeId))) invalid();
    // Expensive hashing is deliberately outside user locks and pool leases.
    const password = await hashPassword(body.password);
    const outcome = await this.transaction(async (c) => {
      const proof = await otp!.proveOwner(c, body.challengeId, body.code);
      if (!proof) return 'invalid';
      if (!proof.userId) return 'no_password';
      const user = await this.user(c, proof.userId, true);
      const credential = (
        await c.query(
          'SELECT email,verified_at,password_hash FROM app.email_credentials WHERE user_id=$1 FOR UPDATE',
          [user.id],
        )
      ).rows[0];
      if (user.role !== 'commuter' || user.phone_registration_pending || !credential?.password_hash)
        return 'no_password';
      await c.query(
        'UPDATE app.email_credentials SET password_hash=$2,version=version+1 WHERE user_id=$1',
        [user.id, password],
      );
      // Whoever knew the old password is signed out, and no older reset link
      // can undo this.
      await c.query(
        'UPDATE app.auth_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE user_id=$1',
        [user.id],
      );
      await c.query(
        `UPDATE app.email_auth_challenges SET token_hash=NULL,
         consumed_at=COALESCE(consumed_at,clock_timestamp()) WHERE user_id=$1 AND token_hash IS NOT NULL`,
        [user.id],
      );
      if (credential.verified_at)
        await this.options.commuterEmail?.queuePasswordChanged(
          c,
          user.id,
          credential.email,
          body.challengeId,
        );
      return 'changed';
    });
    // Expected refusals follow COMMIT, so a wrong guess is still counted.
    if (outcome === 'invalid') invalid();
    // Only someone holding the phone gets this far, so it tells no stranger
    // which numbers use Trotxi.
    if (outcome === 'no_password')
      fail(
        409,
        'phone_password_not_set',
        'This number has no Trotxi password yet. Create an account, or sign in the way you signed up.',
      );
  }

  private async completePhoneRegistration(actor: Actor, body: any) {
    if (!this.options.commuterEmail || !this.options.opsOrigin)
      fail(503, 'email_unavailable', 'Email verification is temporarily unavailable.');
    const names = fullName(body),
      email = normalizeEmail(body.email),
      password = await hashPassword(body.password);
    const emailAuth = new EmailAuth({
      pool: this.options.pool,
      secret: this.options.cursorSecret,
      mail: this.options.commuterEmail,
      origin: this.options.opsOrigin,
      authorize: this.authorizeSession,
      issue: async (c, id) =>
        this.newSession(c, await this.user(c, id), this.options.refreshTtlDays * 86400000),
    });
    const queued = await this.transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('email-auth:'||$1,0))", [email]);
      const user = await this.user(c, actor.userId, true);
      await this.authorizeSession(c, actor, { allowPhoneRegistration: true });
      if (
        user.role !== 'commuter' ||
        !user.phone ||
        !(
          await c.query(
            `SELECT 1 FROM app.auth_identities i JOIN app.commuter_phone_verifications v
             ON v.user_id=i.user_id AND v.phone_hash=i.subject AND v.revoked_at IS NULL
             WHERE i.user_id=$1 AND i.provider='phone'`,
            [user.id],
          )
        ).rowCount
      )
        fail(403, 'phone_verification_required', 'Verify your phone before finishing signup.');
      const prior = (
        await c.query(
          'SELECT password_hash FROM app.email_credentials WHERE user_id=$1 FOR UPDATE',
          [user.id],
        )
      ).rows[0];
      if (prior?.password_hash)
        fail(409, 'already_registered', 'This account is already registered. Sign in instead.');
      if (
        (
          await c.query(
            `SELECT 1 FROM app.users WHERE id<>$1 AND lower(email)=$2 AND deleted_at IS NULL
         UNION ALL SELECT 1 FROM app.email_credentials WHERE user_id<>$1 AND email=$2 AND verified_at IS NOT NULL`,
            [user.id, email],
          )
        ).rowCount
      )
        fail(409, 'email_unavailable', 'This email address belongs to another account.');
      await recordCommuterTermsAcceptance(c, user.id, body, 'commuter_phone_signup');
      await c.query(
        `UPDATE app.users SET display_name=$2,first_name=$3,last_name=$4,other_names=$5,
           phone_registration_pending=false WHERE id=$1`,
        [user.id, names.displayName, names.firstName, names.lastName, names.otherNames],
      );
      if (prior) {
        await c.query(
          `UPDATE app.email_credentials SET email=$2,password_hash=$3,signup_pending=false,
           verified_at=NULL,version=version+1,created_at=clock_timestamp() WHERE user_id=$1`,
          [user.id, email, password],
        );
        await c.query(
          `UPDATE app.email_auth_challenges SET token_hash=NULL,
           consumed_at=COALESCE(consumed_at,clock_timestamp()) WHERE user_id=$1 AND token_hash IS NOT NULL`,
          [user.id],
        );
      } else {
        await c.query(
          'INSERT INTO app.email_credentials(user_id,email,password_hash) VALUES($1,$2,$3)',
          [user.id, email, password],
        );
      }
      const { queued: mailId } = await emailAuth.queueContactProof(c, user.id);
      await c.query(
        'UPDATE app.auth_sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE user_id=$1',
        [user.id],
      );
      return mailId;
    });
    if (queued) void this.options.commuterEmail.sendQueued?.(queued).catch(() => {});
  }

  async handle(
    name: AuthOperation,
    actor: Actor | undefined,
    body: any,
    query: Record<string, string | undefined>,
    target: string | undefined,
    key: string | undefined,
    sourceIp?: string,
  ) {
    if ((emailOperations as readonly string[]).includes(name)) {
      const data = await new EmailAuth({
        pool: this.options.pool,
        secret: this.options.cursorSecret,
        mail: this.options.commuterEmail,
        origin: this.options.opsOrigin,
        authorize: this.authorizeSession,
        issue: async (c, id) =>
          this.newSession(c, await this.user(c, id), this.options.refreshTtlDays * 86400000),
      }).handle(name as EmailOperation, actor, body, sourceIp ?? '');
      return result(data);
    }
    if (name === 'signInOpsGoogle') return result(await this.social('google', body, true));
    if (name === 'signInPhonePassword')
      return result(await this.signInPhonePassword(body, sourceIp ?? ''));
    if (name === 'resetPhonePassword') {
      await this.resetPhonePassword(body);
      return result();
    }
    if ((teamOperations as readonly string[]).includes(name)) {
      if (!actor) throw denied();
      return new OpsTeam({
        pool: this.options.pool,
        authorize: this.authorizeSession,
        cursorSecret: this.options.cursorSecret,
        email: this.options.opsEmail,
        origin: this.options.opsOrigin,
        eraseOperator: this.options.eraseOperator,
        eraseCommuter: this.options.eraseCommuter,
      }).handle(name as TeamOperation, actor, body, query, target, key);
    }
    if (name === 'requestPhoneSignIn' || name === 'verifyPhoneSignIn') {
      if (!this.options.phoneOtp)
        fail(503, 'phone_signin_unavailable', 'Phone sign-in is not configured yet.');
      if (name === 'requestPhoneSignIn')
        return result(await this.options.phoneOtp.request(body.phone, sourceIp ?? ''));
      const tokens = await this.transaction(async (client) => {
        const userId = await this.options.phoneOtp!.verify(client, body.challengeId, body.code);
        if (!userId) return null;
        const user = await this.user(client, userId);
        if (
          !user.phone_registration_pending &&
          (
            await client.query(
              'SELECT 1 FROM app.email_credentials WHERE user_id=$1 AND password_hash IS NOT NULL',
              [userId],
            )
          ).rowCount
        )
          return 'password_required';
        return this.newSession(client, user, this.options.refreshTtlDays * 86400000);
      });
      if (tokens === 'password_required')
        fail(409, 'password_required', 'Sign in with your phone number and password.');
      if (!tokens)
        fail(
          401,
          'invalid_otp',
          'This code is invalid, expired or already used. Request a new code.',
        );
      return result(tokens);
    }
    if (name === 'signInGoogle' || name === 'signInApple')
      return result(await this.social(name === 'signInGoogle' ? 'google' : 'apple', body));
    if (name === 'signInDriver') return result(await this.driver(body));
    if (name === 'refreshSession') return result(await this.refresh(body.refreshToken));
    if (name === 'logoutSession') {
      await this.logout(body.refreshToken);
      return result();
    }
    if (!actor) throw denied();
    if (name === 'completePhoneRegistration') {
      await this.completePhoneRegistration(actor, body);
      return result();
    }
    if (
      name === 'startPhoneVerification' ||
      name === 'confirmPhoneVerification' ||
      name === 'getVerification'
    ) {
      if (name !== 'getVerification' && !this.options.phoneOtp)
        fail(
          503,
          'phone_verification_unavailable',
          'Phone verification is temporarily unavailable.',
        );
      if (name === 'startPhoneVerification')
        return result(
          await this.options.phoneOtp!.request(body.phone, sourceIp ?? '', {
            userId: actor.userId,
            authorize: (client) => this.authorizeSession(client, actor),
          }),
        );
      if (name === 'confirmPhoneVerification') {
        const outcome = await this.transaction((client) =>
          this.options.phoneOtp!.confirmForAccount(
            client,
            actor,
            body.challengeId,
            body.code,
            (c) => this.authorizeSession(c, actor),
          ),
        );
        if (!outcome)
          fail(
            401,
            'invalid_otp',
            'This code is invalid, expired or already used. Request a new code.',
          );
        return result({ status: outcome });
      }
      return this.transaction(async (client) => {
        await this.authorizeSession(client, actor);
        const user = await this.user(client, actor.userId);
        if (user.role !== 'commuter')
          fail(403, 'forbidden', 'Rider verification is for commuters only.');
        const state = await phoneVerificationStatus(client, actor.userId);
        const profileComplete = Boolean(user.first_name?.trim() && user.last_name?.trim());
        const verified = state.phone.status === 'verified';
        return result({
          ...state,
          standbyEligible: verified && profileComplete,
          missing: [...(!verified ? ['phone'] : []), ...(!profileComplete ? ['profile'] : [])],
        });
      });
    }
    if ((passkeyOperations as readonly string[]).includes(name))
      return this.passkey(name as PasskeyOperation, actor, body, target);
    return this.transaction(async (client) => {
      // Revocation takes the exclusive user lock first; do not upgrade a shared
      // lock after session checks (two concurrent revokers would deadlock).
      if (name === 'revokeSession') await this.user(client, actor.userId, true);
      // Reading who you are is part of setting up: the app restores a
      // temporary-PIN session through this read before sending the driver to
      // choose a PIN. Everything else here waits for the private PIN.
      await this.authorizeSession(client, actor, {
        allowPinSetup: name === 'getAccount',
        allowPhoneRegistration: name === 'getAccount',
      });
      if (name === 'getAccount') return result(this.account(await this.user(client, actor.userId)));
      if (name === 'getTermsStatus')
        return result(await termsStatus(client, await this.user(client, actor.userId)));
      if (name === 'acceptTerms')
        return result(
          await acceptCurrentTerms(client, await this.user(client, actor.userId), body),
        );
      if (name === 'listSessions') {
        const limit = query.limit === undefined ? 50 : Number(query.limit);
        if (
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > 200 ||
          (query.limit !== undefined && !/^[1-9]\d*$/.test(query.limit))
        )
          fail(400, 'invalid_query', 'Invalid page size.');
        const now = await this.now(client),
          context = `sessions:${actor.userId}`;
        const cursor = query.cursor ? this.cursor.decode(query.cursor, context, now) : null;
        const rows = (
          await client.query(
            `SELECT id,created_at,expires_at,
          to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
          FROM app.auth_sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>$2
          AND ($3::timestamptz IS NULL OR (created_at,id)>($3::timestamptz,$4::uuid))
          ORDER BY created_at,id LIMIT $5`,
            [actor.userId, now, cursor?.time ?? null, cursor?.id ?? null, limit + 1],
          )
        ).rows;
        const page = rows.slice(0, limit),
          last = page.at(-1);
        return {
          status: 200,
          headers: {},
          body: {
            data: page.map((row) => ({
              id: row.id,
              createdAt: row.created_at.toISOString(),
              expiresAt: row.expires_at.toISOString(),
              current: row.id === actor.sessionId,
            })),
            page: {
              nextCursor:
                rows.length > limit
                  ? this.cursor.encode(last!.cursor_time, last!.id, context, now)
                  : null,
            },
          },
        };
      }
      if (
        !target ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target)
      )
        fail(400, 'invalid_request', 'Invalid session identifier.');
      if (!key || key.length > 128)
        fail(400, 'idempotency_key_required', 'Supply an Idempotency-Key of 1 to 128 characters.');
      const existing = (
        await client.query(
          `SELECT replay_expires_at FROM app.auth_commands WHERE actor_user_id=$1 AND target_session_id=$2 AND key_hash=$3`,
          [actor.userId, target, hashToken(key)],
        )
      ).rows[0];
      const now = await this.now(client);
      if (existing) {
        if (existing.replay_expires_at <= now)
          fail(409, 'idempotency_expired', 'Use a new command key.');
        return result();
      }
      await client.query(
        'UPDATE app.auth_sessions SET revoked_at=COALESCE(revoked_at,$3) WHERE id=$1 AND user_id=$2',
        [target, actor.userId, now],
      );
      await client.query(
        `INSERT INTO app.auth_commands(actor_user_id,target_session_id,key_hash,created_at,replay_expires_at) VALUES ($1,$2,$3,$4,$4::timestamptz+interval '7 days')`,
        [actor.userId, target, hashToken(key), now],
      );
      return result();
    });
  }
}
