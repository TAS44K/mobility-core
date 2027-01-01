import { ReportMailReceipts } from '../notifications/report-mail-receipts.js';
import pg from 'pg';
import { createHmac, hkdfSync } from 'node:crypto';
import type { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';
import { createReplacementApp } from '../http/replacement.js';
import type { AuthService } from '../auth/service.js';
import { TransportError } from '../transport/errors.js';
import { GoogleIdTokenVerifier } from '../auth/id-token-verifier.google.js';
import { AppleIdTokenVerifier } from '../auth/id-token-verifier.apple.js';
import { AppleHttpTokenClient } from '../auth/apple-token.client.apple.js';
import { PaystackEvidence } from '../payments/provider.js';
import { providerTokenBox } from '../auth/credentials.js';
import { webAuthnRelyingParty } from '../auth/passkeys.js';
import { FinancialFoundation } from '../payments/foundation.js';
import { PaymentRecovery } from '../payments/recovery.js';
import { Pricing } from '../payments/pricing.js';
import { Purchases } from '../payments/purchases.js';
import { RefundInitiation } from '../payments/refunds.js';
import { MembershipService } from '../membership/service.js';
import { StandbyService } from '../membership/standby.js';
import { AutoRenewals, cardBox } from '../payments/auto-renewal.js';
import { AccountService } from '../account/service.js';
import { ConfigService } from '../config/service.js';
import { R2ObjectStore } from './avatars.js';
import { R2ErasureJournalStore } from './erasure-journal-store.js';
import { ErasureJournal } from '../account/erasure-journal.js';
import { assertErasureRuntime } from '../account/erasure-recovery.js';
import { sharedAdmission } from './admission.js';
import { TransactionalEmail } from '../notifications/email.js';
import { ResendSender } from '../notifications/resend.js';
import { MnotifySender } from '../notifications/mnotify.js';
import { PhoneOtp } from '../auth/phone-otp.js';
import { DriverSms } from '../notifications/driver-sms.js';
import { FcmSender } from '../notifications/fcm.js';
import { PushNotifications } from '../notifications/push.js';
import { RiderInbox } from '../notifications/inbox.js';
import { TripSharing } from '../transport/trip-sharing.js';
import type { RuntimeConfig } from './config.js';
import { MaintenanceAudit } from './maintenance-audit.js';

export interface Backend {
  app: FastifyInstance;
  pool: Pool;
  /** Opens and revokes the maintenance worker's own session. */
  auth: AuthService;
  /** Erasure's outstanding external work has no reviewed HTTP operation. */
  account: AccountService;
  /** Closed admission windows are the worker's to clear. */
  admission: import('./admission.js').Admission;
  maintenanceUserId: string;
  maintenanceAudit: MaintenanceAudit;
  email?: TransactionalEmail;
  /** Settles Paystack webhook events; absent when payments are not configured. */
  payments?: PaymentRecovery;
  sms?: DriverSms;
  push?: PushNotifications;
  close(): Promise<void>;
}

/**
 * A startup spot check that this connection is not the schema owner.
 *
 * It asks two questions the owner answers yes to and the runtime role does not:
 * can it create objects in `app`, and can it update `app.trip_events`. That is
 * not a full audit of the grant — `grantRuntime` is what actually narrows the
 * role, table by table. It is here because a deployment pointed at the
 * migration owner would otherwise work perfectly and be quietly unauditable,
 * and that mistake is worth catching before the listener opens.
 */
export async function assertRuntimeRole(pool: Pool): Promise<void> {
  const row = (
    await pool.query<{
      create_schema: boolean;
      rewrite_history: boolean;
      installed: boolean;
      database: string;
      login: string;
    }>(
      `SELECT current_database() AS database, current_user AS login,
        to_regclass('app.users') IS NOT NULL AS installed,
        CASE WHEN to_regnamespace('app') IS NULL THEN false
          ELSE has_schema_privilege(current_user,'app','CREATE') END AS create_schema,
        CASE WHEN to_regclass('app.trip_events') IS NULL THEN false
          ELSE has_table_privilege(current_user,'app.trip_events','UPDATE') END AS rewrite_history`,
    )
  ).rows[0];
  if (!row?.installed) throw new Error('The replacement schema is not installed on this database');
  if (row.create_schema)
    throw new Error('Refusing to start: this connection can create objects in the app schema');
  if (row.rewrite_history)
    throw new Error('Refusing to start: this connection can update append-only history');
}

/**
 * Build the whole backend from validated configuration.
 *
 * Nothing here is optional and nothing degrades. Every port is a real adapter:
 * Google and Apple verification, Apple's token endpoint, Paystack, Cloudflare
 * R2. There is no recording fake, no permissive session callback and no
 * silently absent route group, because every group's dependency is required.
 */
export async function composeBackend(config: RuntimeConfig): Promise<Backend> {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ...(config.databaseSsl ? { ssl: config.databaseSsl } : {}),
    max: config.poolSize,
    application_name: `${config.build.service}@${config.build.commit.slice(0, 12)}`,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  });
  try {
    await assertRuntimeRole(pool);
    const erasureJournal = config.erasureJournal
      ? new ErasureJournal(
          new R2ErasureJournalStore(config.erasureJournal),
          config.erasureJournal.namespace,
          config.erasureJournal.key,
        )
      : undefined;
    await assertErasureRuntime(pool, erasureJournal, config.keys.device);
    const avatars = new R2ObjectStore(config.avatars);
    const push = config.firebaseServiceAccount
      ? new PushNotifications({
          pool,
          deviceKey: config.keys.device,
          sender: new FcmSender(config.firebaseServiceAccount),
        })
      : undefined;
    const signAvatar = (objectKey: string) => {
      const url = avatars.sign(objectKey, config.avatars.urlTtlSeconds);
      if (!url)
        throw new TransportError(
          503,
          'avatar_signer_unavailable',
          'Account details are temporarily unavailable.',
        );
      return url;
    };
    const provider = new PaystackEvidence(config.paystack.secretKey, config.keys.paystackEvidence);
    const email = config.email
      ? new TransactionalEmail({
          pool,
          encryptionKey: config.keys.device,
          sender: new ResendSender(config.email.apiKey),
          staging: config.email.staging,
          reportReceipts: !!config.email.webhookSecret,
          assetOrigin: config.opsOrigin,
        })
      : undefined;
    const smsSender = config.sms
      ? new MnotifySender(config.sms.apiKey, config.sms.sender)
      : undefined;
    const sms = smsSender
      ? new DriverSms(pool, smsSender, config.keys.device, config.sms!.staging)
      : undefined;
    // Built only where the deployment says it offers Apple. Where it does not,
    // there is no verifier, no token client and no route, so nothing can half
    // work: erasure's provider revocation reports that it had no reach, which
    // is true, instead of appearing to have withdrawn a grant.
    const appleTokens = config.apple
      ? new AppleHttpTokenClient({
          clientId: config.apple.clientIds[0]!,
          teamId: config.apple.teamId,
          keyId: config.apple.keyId,
          privateKey: config.apple.privateKey,
        })
      : undefined;
    // Paystack wants a stable customer key. The rider's own address when we
    // hold one, and otherwise the same unroutable per-user address the
    // deployed service already uses, so a rider who signed in with a private
    // relay can still be sent to checkout.
    const payerEmail = async (userId: string) => {
      const row = (await pool.query('SELECT email FROM app.users WHERE id=$1', [userId])).rows[0];
      return (row?.email as string | null) ?? `${userId}@users.trotxi.app`;
    };
    // Filled by compose below, which runs before the application is built.
    let identity: { auth: AuthService; membership: MembershipService; account: AccountService };
    let paymentRecovery: PaymentRecovery | undefined;
    const built = () => {
      if (!identity) throw new Error('The backend was used before it finished composing');
      return identity;
    };
    const admission = sharedAdmission(pool);
    const maintenanceAudit = new MaintenanceAudit(pool);
    const ipAdmissionKey = Buffer.from(
      hkdfSync('sha256', config.keys.cursorSecret, 'trotxi:admission:v1', 'ip-address-digest', 32),
    );
    const app = await createReplacementApp({
      pool,
      cursorSecret: config.keys.cursorSecret,
      credentialReplayKey: config.keys.credentialReplay,
      apiDocumentation: config.apiDocumentation,
      ...(email ? { driverEmail: email, reportMail: email } : {}),
      ...(config.email?.webhookSecret
        ? {
            reportReceipts: new ReportMailReceipts(
              pool,
              config.email.webhookSecret,
              config.keys.device,
            ),
          }
        : {}),
      ...(sms ? { driverSms: sms } : {}),
      authProviders: config.providers,
      admit: (subject) => admission.spend(subject),
      maintenanceAudit,
      // Do not retain raw network addresses in the disposable budget table.
      admitIp: (ip, bucket) =>
        admission.spend(
          `ip:${bucket}:${createHmac('sha256', ipAdmissionKey).update(ip).digest('hex')}`,
        ),
      trustProxy: config.trustProxy,
      corsOrigin: config.opsOrigin,
      requestsPerMinute: config.limits.perUser,
      requestsPerIpPerMinute: config.limits.perIp,
      authRequestsPerMinute: config.limits.perAuth,
      minimumBuilds: config.floors,
      staleFixAfterSeconds: config.staleFixAfterSeconds,
      schedulerEnabled: config.schedulerEnabled ?? false,
      logRequests: config.logRequests,
      maxAvatarBytes: config.avatars.maxBytes,
      identity: {
        access: {
          secret: config.keys.accessSecret,
          issuer: config.access.issuer,
          audience: config.access.audience,
          ttlSeconds: config.access.ttlSeconds,
        },
        pinSecret: config.pinSecretText,
        refreshTtlDays: config.refreshTtlDays,
        shiftTtlHours: config.shiftTtlHours,
        providerEncryptionKey: config.keys.providerEncryption,
        phoneIdentityKey: config.keys.device,
        passkeys: webAuthnRelyingParty(config.opsOrigin),
        opsOrigin: config.opsOrigin,
        opsEmail: email,
        commuterEmail: email,
        google: new GoogleIdTokenVerifier(config.google.clientId),
        ...(config.apple ? { apple: new AppleIdTokenVerifier(config.apple.clientIds) } : {}),
        ...(appleTokens ? { appleTokens } : {}),
        avatarUrl: signAvatar,
        ...(config.sms
          ? {
              phoneOtp: new PhoneOtp(pool, smsSender!, config.keys.device),
            }
          : {}),
      },
      boarding: {
        proofKey: config.keys.boardingProof,
        avatarUrl: (key, seconds) => avatars.signedUrl(key, seconds),
      },
      // Built once identity exists, in dependency order: authoritative prices,
      // then the membership rules that read them, then the money foundation
      // those rules bound, then the surfaces over it.
      compose: ({ auth, authorizeSession }) => {
        const inbox = new RiderInbox({
          pool,
          cursorSecret: config.keys.cursorSecret,
          authorizeSession,
        });
        const pricing = new Pricing({
          pool,
          authorizeSession,
          cursorSecret: config.keys.cursorSecret,
        });
        const membership = new MembershipService({
          pool,
          authorizeSession,
          cursorSecret: config.keys.cursorSecret,
          fareForSelection: pricing.fareForSelection,
        });
        // Bound below, once payment recovery exists to settle its charges.
        let autoRenewals: AutoRenewals | undefined;
        const financial = new FinancialFoundation({
          requireOffer: true,
          pool,
          environment: provider.environment,
          authorizeSession,
          assertCheckoutAllowed: membership.assertCheckoutAllowed,
          assertPeriodCanClose: membership.assertPeriodCanClose,
          materializeAssignment: membership.materializeAssignment,
          quote: pricing.quote,
          subscriptionActive: email?.subscriptionActive,
          purchaseSettled: (c, input) => autoRenewals!.purchaseSettled(c, input),
        });
        const account = new AccountService({
          pool,
          authorizeSession,
          deviceKey: config.keys.device,
          erasureJournal,
          erasureRequested: email?.erasureRequested,
          avatars,
          // Erasure's external half. Marking a row deleted withdraws nothing
          // from Apple and removes no object, so both are wired and both
          // report a refusal rather than settling as done.
          reach: {
            removeAvatarObject: (key) => avatars.remove(key),
            revokeProviderGrant: async ({ provider, subject, tokenCiphertext }) => {
              // Account erasure records ID-token-only identities as terminal
              // not-applicable tasks. Only a real Apple grant reaches this port.
              if (provider !== 'apple' || !appleTokens)
                throw new Error('provider_revocation_unsupported');
              if (!tokenCiphertext) throw new Error('no_stored_grant');
              await appleTokens.revoke(
                providerTokenBox(config.keys.providerEncryption).open(tokenCiphertext, subject),
              );
            },
          },
          avatarUrlTtlSeconds: config.avatars.urlTtlSeconds,
          maxAvatarBytes: config.avatars.maxBytes,
        });
        identity = { auth, membership, account };
        const recovery = new PaymentRecovery({
          pool,
          provider,
          foundation: financial,
          authorizeSession,
          cursorSecret: config.keys.cursorSecret,
          reversePeriod: membership.reversePeriod,
          settleOnReceipt: true,
        });
        paymentRecovery = recovery;
        const purchases = new Purchases({
          pool,
          financial,
          authorizeSession,
          cursorSecret: config.keys.cursorSecret,
          verifyCheckout: (userId, purchaseId, authorize) =>
            recovery.verifyCheckout(userId, purchaseId, authorize),
          initializeCheckout: async (request) =>
            provider.initialize({
              reference: request.reference,
              amountPesewas: request.amountPesewas,
              email: await payerEmail(request.userId),
            }),
        });
        const cards = cardBox(config.keys.paystackEvidence);
        autoRenewals = new AutoRenewals({
          pool,
          environment: provider.environment,
          authorizeSession,
          financial,
          pricing,
          seal: cards.seal,
          open: cards.open,
          charge: (request) => provider.chargeAuthorization(request),
          settle: (reference, authorize) => recovery.settleReference(reference, authorize),
          cursorSecret: config.keys.cursorSecret,
          ...(email ? { email } : {}),
        });
        return {
          inbox,
          sharing: new TripSharing({
            pool,
            cursorSecret: config.keys.cursorSecret,
            encryptionKey: config.keys.device,
            webOrigin: config.opsOrigin,
            authorizeSession,
          }),
          pricing,
          refunds: new RefundInitiation({
            pool,
            authorizeSession,
            environment: provider.environment,
            initiate: (reference, amount, intentId) =>
              provider.initiateRefund(reference, amount, intentId),
          }),
          membership,
          account,
          purchases,
          standby: new StandbyService({
            offerEmail: email,
            pool,
            authorizeSession,
            purchases,
            cursorSecret: config.keys.cursorSecret,
          }),
          payments: recovery,
          autoRenewals,
          config: new ConfigService({
            pool,
            authorizeSession,
            build: config.build,
            cursorSecret: config.keys.cursorSecret,
            mapTiles: config.mapTiles,
            support: config.support,
            mobileFeatureRollouts: config.mobileFeatureRollouts,
            fallbackBuilds: { driver: config.floors.driver, commuter: config.floors.commuter },
            docsUrl: config.docsUrl,
            floorCacheMs: 30_000,
          }),
        };
      },
      coordinateReservations: (client, change) =>
        built().membership.coordinateReservations(client, change),
    });
    // Shutting down twice is a signal arriving twice, not a fault, and a
    // second end() on the pool would turn an orderly stop into a crash.
    let closed = false;
    return {
      app,
      pool,
      auth: built().auth,
      account: built().account,
      payments: paymentRecovery,
      admission,
      maintenanceUserId: config.maintenanceUserId,
      maintenanceAudit,
      email,
      sms,
      push,
      close: async () => {
        if (closed) return;
        closed = true;
        try {
          await app.close();
        } finally {
          await pool.end();
        }
      },
    };
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
}
