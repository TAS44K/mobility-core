import type { ReportMailReceipts } from '../notifications/report-mail-receipts.js';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import contract from './contract.json' with { type: 'json' };
import { openApiDocument } from './openapi.js';
import { TransportService } from '../transport/service.js';
import type { Actor, Body, Command, Read, Dependencies } from '../transport/service.js';
import { TransportError, fail, mapDatabaseError } from '../transport/errors.js';
import { isOperatorAssetRead } from '../transport/fleet-access.js';
import { catalogReads, publicCatalogReads } from '../transport/catalog.js';
import type { CatalogRead } from '../transport/catalog.js';
import {
  authOperations,
  publicAuthOperations,
  passkeyOperations,
  LockedError,
} from '../auth/service.js';
import type { AuthService, AuthOperation } from '../auth/service.js';
import { driverOperations } from '../auth/driver-service.js';
import type { DriverService, DriverOperation } from '../auth/driver-service.js';
import type { PaymentRecovery } from '../payments/recovery.js';
import { refundOperations } from '../payments/refunds.js';
import type { RefundInitiation } from '../payments/refunds.js';
import { membershipOperations } from '../membership/service.js';
import { tripReads } from '../transport/trips.js';
import { configOperations, publicConfigOperations } from '../config/service.js';
import type { ConfigService, ConfigOperation } from '../config/service.js';
import { pricingOperations } from '../payments/pricing.js';
import type { Pricing, PricingOperation } from '../payments/pricing.js';
import { accountOperations, avatarOperations } from '../account/service.js';
import type { AccountService, AccountOperation } from '../account/service.js';
import { purchaseOperations } from '../payments/purchases.js';
import type { Purchases, PurchaseOperation } from '../payments/purchases.js';
import type { TripRead } from '../transport/trips.js';
import type { MembershipService, MembershipOperation } from '../membership/service.js';
import { standbyOperations, type StandbyService } from '../membership/standby.js';
import { boardingOperations } from '../boarding/service.js';
import type { BoardingService } from '../boarding/service.js';
import { failureLog, loggerOptions } from '../observability/logging.js';
import { recordJob } from '../observability/metrics.js';
import type { MaintenanceAudit } from '../runtime/maintenance-audit.js';
import { inboxOperations } from '../notifications/inbox.js';
import { sharingOperations } from '../transport/trip-sharing.js';
import type { TripSharing, SharingOperation } from '../transport/trip-sharing.js';
import { autoRenewalOperations } from '../payments/auto-renewal.js';
import { maintenanceOperations } from '../auth/ops-permissions.js';
import type { AutoRenewals, AutoRenewalOperation } from '../payments/auto-renewal.js';
import type { RiderInbox } from '../notifications/inbox.js';
const paymentOperations = [
  'receivePaystackWebhook',
  'listPaymentReviews',
  'listPaymentComparisons',
  'getPaymentComparison',
  'recordPaymentComparison',
  'resolvePaymentReview',
  'runPayments',
  'runPaymentInbox',
  'runPaymentReconciliation',
  'runPeriodClose',
];

declare module 'fastify' {
  interface FastifyInstance {
    /**
     * The one transport service this application dispatches through. The
     * maintenance worker runs the same reviewed handlers the HTTP routes do,
     * rather than a second instance with its own idea of the rules.
     */
    transport: TransportService;
  }
}
interface Operation {
  operationId: string;
  parameters: { in: string; name: string; schema: Record<string, unknown> }[];
  requestBody?: { content: Record<string, { schema: Record<string, unknown> }> };
  responses: Record<string, { content?: Record<string, { schema: Record<string, unknown> }> }>;
}
export interface AppOptions extends Dependencies {
  /** Absent is disabled, including direct/test compositions. */
  apiDocumentation?: 'read-only' | 'disabled';
  maintenanceAudit?: MaintenanceAudit;
  refunds?: RefundInitiation;
  /** Request logs to stdout, which OpenTelemetry ships to Loki. Off in tests. */
  logRequests?: boolean;
  /** Optional destination for request-log tests. Production uses stdout. */
  requestLogStream?: NodeJS.WritableStream;
  // Unlike the independently testable service, the application must not start
  // with booking-aware mutations exposed but their required adapter absent.
  coordinateReservations: NonNullable<Dependencies['coordinateReservations']>;
  // Signature/issuer/audience/expiry verification belongs to identity. No test
  // header fallback and no listener until a real verifier/session adapter lands.
  verifyAccess: (authorization: string) => Promise<Actor | null>;
  /**
   * Which social sign-in routes this application offers. A provider that is
   * not listed has no route, so a client discovers it is unavailable when it
   * reads the surface rather than when a rider taps the button. Absent means
   * both, which is what the per-domain tests supply.
   */
  authProviders?: readonly ('google' | 'apple')[];
  /**
   * A per-rider budget shared across instances. Absent leaves the bounded
   * process-local counter below, which is correct for one process and for the
   * per-domain tests, and is not a limit once the service scales.
   */
  admit?: (subject: string) => Promise<{ count: number; resetsInSeconds: number }>;
  admitIp?: (ip: string, bucket: string) => Promise<{ count: number; resetsInSeconds: number }>;
  minimumBuilds: {
    ops: number;
    driver: { ios: number; android: number };
    commuter: { ios: number; android: number };
  };
  /**
   * Which peers may state the client's address, as an address list Fastify
   * understands. Absent means nobody, so an unconfigured deployment
   * under-trusts rather than letting a caller forge its own address. Every
   * per-IP budget buckets on what this resolves to, so behind a proxy that is
   * not named here the whole internet shares one bucket.
   */
  trustProxy?: string | false;
  /**
   * The one browser origin allowed to call this API: the Ops website. The
   * mobile apps are not browsers and need no CORS. Absent means no browser
   * origin is allowed, which is what the per-domain tests supply.
   */
  corsOrigin?: string;
  requestsPerMinute?: number;
  requestsPerIpPerMinute?: number;
  // Optional only for isolated transport tests. createReplacementApp wires the
  // real service and both access/session adapters as one indivisible dependency.
  auth?: AuthService;
  drivers?: DriverService;
  // Only expose the group when evidence keys and transactional reversal /
  // fulfilment coordinators have been explicitly supplied. No silent no-ops.
  payments?: PaymentRecovery;
  reportReceipts?: ReportMailReceipts;
  membership?: MembershipService;
  standby?: StandbyService;
  inbox?: RiderInbox;
  sharing?: TripSharing;
  pricing?: Pricing;
  account?: AccountService;
  config?: ConfigService;
  maxAvatarBytes?: number;
  purchases?: Purchases;
  boarding?: BoardingService;
  autoRenewals?: AutoRenewals;
  authRequestsPerMinute?: number;
}
export async function createTransportApp(options: AppOptions) {
  if (typeof options.coordinateReservations !== 'function')
    throw new Error('Transactional reservation coordinator required before application startup');
  if (typeof options.verifyAccess !== 'function')
    throw new Error('Verified access-token adapter required');
  const floors = options.minimumBuilds;
  if (
    !floors ||
    ![
      floors.ops,
      floors.driver?.ios,
      floors.driver?.android,
      floors.commuter?.ios,
      floors.commuter?.android,
    ].every((n) => Number.isInteger(n) && n > 0)
  )
    throw new Error('Explicit ops/iOS/Android build floors required');
  const service = new TransportService(options);
  const app = Fastify({
    maxParamLength: 256,
    logger: options.logRequests ? loggerOptions(options.requestLogStream) : false,
    bodyLimit: 65536,
    trustProxy: options.trustProxy ?? false,
    genReqId: () => randomUUID(),
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: true } },
  });
  // Webhook events are settled just after they are acknowledged; let those
  // finish before the database pool closes behind the app.
  if (options.payments) {
    const payments = options.payments;
    app.addHook('onClose', async () => payments.settled?.());
  }
  // Render's edge serves every ETag as weak (W/"..."), so a client sending
  // back the ETag it was given would never match our strong comparisons and
  // every edit failed with 412. Our tokens are opaque version stamps, not
  // byte-level validators, so the weak form names the same version.
  app.addHook('onRequest', async (request) => {
    const match = request.headers['if-match'];
    if (typeof match === 'string' && match.startsWith('W/'))
      request.headers['if-match'] = match.slice(2);
  });
  app.decorate('transport', service);
  const actors = new WeakMap<FastifyRequest, Actor>();
  const maintenanceRuns = new WeakMap<FastifyRequest, string>();
  const budget = options.requestsPerMinute ?? 120;
  if (!Number.isInteger(budget) || budget < 1) throw new Error('Invalid request budget');
  const ipBudget = options.requestsPerIpPerMinute ?? 600;
  if (!Number.isInteger(ipBudget) || ipBudget < 1) throw new Error('Invalid IP request budget');
  const authBudget = options.authRequestsPerMinute ?? 10;
  if (!Number.isInteger(authBudget) || authBudget < 1) throw new Error('Invalid auth budget');
  // Runs before token verification, in addition to the verified-user budget.
  // No trust in forwarded headers; deployment must explicitly configure its
  // ingress/proxy policy before exposing the service behind a shared proxy.
  if (options.account)
    await app.register(multipart, {
      attachFieldsToBody: true,
      limits: { files: 1, fields: 0, fileSize: options.maxAvatarBytes ?? 2 * 1024 * 1024 },
    });
  // Before the limiter and every route hook: a preflight carries no token or
  // client metadata, so it must be answered here or the browser never sends
  // the real request. Bearer tokens, not cookies, so no credentials mode.
  if (options.corsOrigin)
    await app.register(cors, {
      origin: [options.corsOrigin],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'If-Match',
        'Idempotency-Key',
        'X-Trotxi-Client',
        'X-Trotxi-Build',
        'X-Trotxi-Platform',
      ],
      exposedHeaders: ['ETag', 'Retry-After'],
      maxAge: 600,
    });
  await app.register(rateLimit, {
    global: true,
    hook: 'onRequest',
    max: ipBudget,
    timeWindow: 60000,
    cache: 10000,
    skipOnError: false,
    errorResponseBuilder: () =>
      new TransportError(429, 'rate_limited', 'Please wait before trying again.'),
  });
  async function spendIp(request: FastifyRequest, reply: FastifyReply, authName?: string) {
    if (!options.admitIp) return;
    const buckets: [string, number][] = [['all', ipBudget]];
    if (authName) buckets.push([`auth:${authName}`, authBudget]);
    for (const [bucket, maximum] of buckets) {
      let spent;
      try {
        spent = await options.admitIp(request.ip, bucket);
      } catch {
        fail(503, 'admission_unavailable', 'Please try again later.');
      }
      if (spent!.count > maximum) {
        reply.header('Retry-After', String(spent!.resetsInSeconds));
        fail(429, 'rate_limited', 'Please wait before trying again.');
      }
    }
  }
  const counters = new Map<string, { count: number; until: number }>();
  // OpenAPI components are not a JSON-Schema keyword. Adapt only reference
  // locations, retaining strict validation and every reviewed field rule.
  const reference = (ref: string) =>
    ref.replace('#/components/schemas/', 'transport#/definitions/');
  function jsonSchema(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(jsonSchema);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        key === '$ref' ? reference(String(child)) : jsonSchema(child),
      ]),
    );
  }
  app.addSchema({ $id: 'transport', definitions: jsonSchema(contract.components.schemas) });
  const rootRef = (schema: Record<string, unknown>) => ({ $ref: reference(String(schema.$ref)) });
  app.setErrorHandler((error, request, reply) => {
    // Busboy aborts a body it cannot parse with a stream error that carries no
    // status. That is the client's envelope, not our failure.
    const stream = (error as { code?: string }).code;
    // The avatar envelope permits one file and no text fields. Multipart
    // count limits are malformed input, not an oversized request body.
    if (
      stream === 'ERR_STREAM_PREMATURE_CLOSE' ||
      stream?.startsWith('FST_REQ_FILE') ||
      ['FST_FIELDS_LIMIT', 'FST_FILES_LIMIT', 'FST_PARTS_LIMIT'].includes(stream ?? '')
    )
      return reply.code(400).send({
        error: {
          code: 'invalid_request',
          message: 'Supply exactly one image part.',
          requestId: request.id,
        },
      });
    if (error instanceof LockedError) reply.header('Retry-After', String(error.retryAfterSeconds));
    const typed = error as { validation?: unknown; statusCode?: number };
    let safe: TransportError;
    if (error instanceof TransportError) safe = error;
    else if (typed.validation || [400, 413, 415].includes(typed.statusCode ?? 0))
      safe = new TransportError(
        typed.statusCode ?? 400,
        'invalid_request',
        'The request is invalid.',
      );
    else safe = mapDatabaseError(error);
    const failure = failureLog(error, safe.status, safe.code);
    if (safe.status >= 500) request.log.error(failure, 'request failed');
    else request.log.info(failure, 'request refused');
    reply
      .header('Cache-Control', 'no-store')
      .code(safe.status)
      .send({ error: { code: safe.code, message: safe.message, requestId: request.id } });
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      error: { code: 'not_found', message: 'Resource not found.', requestId: request.id },
    }),
  );
  // Populated at the same branches that register handlers. Optional providers
  // and unwired services must not appear just because they exist in the contract.
  const documentedOperations = new Set<string>();
  if (options.apiDocumentation === 'read-only') {
    app.get('/docs/json', async (request, reply) => {
      reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
      return openApiDocument(`${request.protocol}://${request.host}`, documentedOperations);
    });
    app.get('/docs', async (_request, reply) => {
      reply
        .header('Cache-Control', 'no-store')
        .header(
          'Content-Security-Policy',
          "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        .header('Referrer-Policy', 'no-referrer')
        .header('X-Content-Type-Options', 'nosniff')
        .header('X-Frame-Options', 'DENY')
        .type('text/html; charset=utf-8');
      // A script-free reader: no CDN, token input, browser storage or API console.
      // Client generation uses the checked-in contract, never this deployment.
      const escape = (s: string) =>
        s
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
          .replaceAll('"', '&quot;');
      const rows = Object.entries(contract.paths)
        .flatMap(([path, methods]) =>
          Object.entries(methods)
            .filter(([, op]) => documentedOperations.has(op.operationId))
            .map(
              ([method, op]) =>
                `<tr><td>${escape(method.toUpperCase())}</td><td>${escape(path)}</td><td>${escape(op.operationId)}</td></tr>`,
            ),
        )
        .join('');
      return `<!doctype html><html><head><meta charset="utf-8">
<title>Trotxi API</title><meta name="viewport" content="width=device-width,initial-scale=1">
</head><body><h1>Trotxi API</h1><p>Read-only staging documentation. API authentication and permissions still apply.</p>
<p><a href="/docs/json">OpenAPI specification</a></p>
<table><caption>Enabled endpoints</caption><thead><tr><th>Method</th><th>Path</th><th>Operation</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
    });
  }

  for (const [path, methods] of Object.entries(contract.paths)) {
    for (const [method, value] of Object.entries(methods)) {
      const operation = value as unknown as Operation;
      const name = operation.operationId;
      const paymentEndpoint = paymentOperations.includes(name);
      const refundEndpoint = (refundOperations as readonly string[]).includes(name);
      if (refundEndpoint && !options.refunds) continue;
      const membershipEndpoint = (membershipOperations as readonly string[]).includes(name);
      const standbyEndpoint = (standbyOperations as readonly string[]).includes(name);
      const inboxEndpoint = (inboxOperations as readonly string[]).includes(name);
      const sharingEndpoint = (sharingOperations as readonly string[]).includes(name);
      const boardingEndpoint = (boardingOperations as readonly string[]).includes(name);
      const pricingEndpoint = (pricingOperations as readonly string[]).includes(name);
      const purchaseEndpoint = (purchaseOperations as readonly string[]).includes(name);
      const accountEndpoint = (accountOperations as readonly string[]).includes(name);
      const avatarEndpoint = (avatarOperations as readonly string[]).includes(name);
      const configEndpoint = (configOperations as readonly string[]).includes(name);
      const publicConfig = (publicConfigOperations as readonly string[]).includes(name);
      if ((configEndpoint || publicConfig) && !options.config) continue;
      if (accountEndpoint && !options.account) continue;
      if (boardingEndpoint && !options.boarding) continue;
      if (pricingEndpoint && !options.pricing) continue;
      if (purchaseEndpoint && !options.purchases) continue;
      if (membershipEndpoint && !options.membership) continue;
      if (standbyEndpoint && !options.standby) continue;
      if (inboxEndpoint && !options.inbox) continue;
      if (sharingEndpoint && !options.sharing) continue;
      if (paymentEndpoint && !options.payments) continue;
      const autoRenewalEndpoint = (autoRenewalOperations as readonly string[]).includes(name);
      if (autoRenewalEndpoint && !options.autoRenewals) continue;
      if (name === 'receiveResendWebhook' && !options.reportReceipts) continue;
      if (name === 'receivePaystackWebhook' || name === 'receiveResendWebhook') {
        documentedOperations.add(name);
        // Encapsulated parser preserves the exact bytes for HMAC. It must not
        // replace normal JSON validation on any rider or ops route.
        await app.register(async (hook) => {
          hook.removeContentTypeParser('application/json');
          hook.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) =>
            done(null, body),
          );
          hook.post(
            path,
            {
              bodyLimit: 1048576,
              // After the early local limiter, before buffering/parsing the
              // signed body. Use the same anonymous "all" bucket as catalogues.
              preParsing: async (request, reply, payload) => {
                await spendIp(request, reply);
                return payload;
              },
              schema: { response: { 200: { $ref: 'transport#/definitions/WebhookAck' } } },
            },
            async (request, reply) => {
              reply.header('Cache-Control', 'no-store');
              if (name === 'receiveResendWebhook')
                return options.reportReceipts!.accept(request.body as Buffer, request.headers);
              return options.payments!.acceptWebhook(
                request.body as Buffer,
                request.headers['x-paystack-signature'],
              );
            },
          );
        });
        continue;
      }
      const authentication = (authOperations as readonly string[]).includes(name);
      const driverEndpoint = (driverOperations as readonly string[]).includes(name);
      if (authentication && !options.auth) continue;
      if (driverEndpoint && !options.drivers) continue;
      const providers = options.authProviders ?? (['google', 'apple'] as const);
      if ((name === 'signInGoogle' || name === 'signInOpsGoogle') && !providers.includes('google'))
        continue;
      if (name === 'signInApple' && !providers.includes('apple')) continue;
      documentedOperations.add(name);
      const publicAuth = (publicAuthOperations as readonly string[]).includes(name);
      const publicRead = (publicCatalogReads as readonly string[]).includes(name);
      // Trip reads need a session but not a particular app: a rider watching a
      // bus, a driver checking the board and ops all read the same catalogue.
      const anyClient = publicRead || (tripReads as readonly string[]).includes(name);
      const anonymous = publicRead || publicAuth || publicConfig;
      const ops = path.startsWith('/v1/ops/');
      const scheduled = ops && maintenanceOperations.has(name);
      const authLimited =
        publicAuth ||
        name === 'changeDriverPin' ||
        name === 'startPhoneVerification' ||
        name === 'confirmPhoneVerification' ||
        name === 'startEmailLink' ||
        name === 'finishEmailLink' ||
        name === 'changePassword' ||
        (passkeyOperations as readonly string[]).includes(name);
      const response: Record<string, unknown> = {};
      for (const [status, out] of Object.entries(operation.responses)) {
        const schema = out.content?.['application/json']?.schema;
        if (schema && Number(status) < 300) response[status] = rootRef(schema);
      }
      const input = operation.requestBody?.content['application/json']?.schema;
      app.route({
        method: method.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url: path.replaceAll(/\{([^}]+)\}/g, ':$1'),
        // Render probes liveness every few seconds. Keep readiness and normal
        // requests visible, but do not ship successful liveness noise to Loki.
        ...(name === 'getHealth' ? { logLevel: 'silent' as const } : {}),
        ...(['createPatternVersion', 'saveRouteDraftCheckpoint'].includes(name)
          ? { bodyLimit: 1048576 }
          : {}),
        ...(authLimited ? { config: { rateLimit: { max: authBudget, timeWindow: 60000 } } } : {}),
        schema: { ...(input ? { body: rootRef(input) } : {}), response },
        // Every scheduled job reports its outcome here, whichever service ran
        // it. One place, so a job added later is counted without anyone
        // remembering to count it.
        ...(scheduled
          ? {
              onSend: async (
                request: FastifyRequest,
                reply: { statusCode: number },
                payload: unknown,
              ) => {
                const runId = maintenanceRuns.get(request);
                if (runId) {
                  maintenanceRuns.delete(request);
                  await options.maintenanceAudit!.finish(runId, reply.statusCode, payload);
                }
                recordJob(name, reply.statusCode, payload);
                return payload;
              },
            }
          : {}),
        // The plugin's onRequest IP limiter must run before verification.
        // A route-local onRequest auth hook would precede its appended hook.
        preValidation: async (request, reply) => {
          reply.header('Cache-Control', 'no-store');
          // The local onRequest limiter already ran. Share the second line
          // across replicas only for anonymous routes. Signed-in operations
          // already have the shared account budget; do not add an IP write
          // to GPS, boarding or Ops polling. Their early local limiter stays.
          if (options.admitIp && anonymous && name !== 'getHealth') {
            await spendIp(request, reply, publicAuth ? name : undefined);
          }
          const authorization = request.headers.authorization;
          if (!anonymous && (!authorization || !/^Bearer [^\s]{1,8192}$/.test(authorization)))
            fail(401, 'unauthenticated', 'Sign in to continue.');
          const actor = anonymous ? null : await options.verifyAccess(authorization!);
          if (!anonymous && !actor) fail(401, 'unauthenticated', 'Sign in to continue.');
          if (actor?.fleetOnly && !isOperatorAssetRead(name))
            fail(403, 'fleet_scope_required', 'This session can only monitor its assigned fleet.');
          // A liveness probe or a start-up fetch carries no application
          // metadata, and the contract declares none for them.
          if (publicConfig) return;
          const client = request.headers['x-trotxi-client'],
            build = request.headers['x-trotxi-build'],
            platform = request.headers['x-trotxi-platform'];
          if (
            [
              'requestPhoneSignIn',
              'verifyPhoneSignIn',
              'signInPhonePassword',
              'resetPhonePassword',
              'completePhoneRegistration',
              'startPhoneVerification',
              'confirmPhoneVerification',
              'getVerification',
            ].includes(name) &&
            client !== 'commuter'
          )
            fail(403, 'wrong_client', 'Phone verification is for commuters only.');
          // Only the maintenance operations admit it, and only there does it
          // stand in for an operations client. Nothing else about the ops
          // client's own rules changes.
          const workerClient = scheduled && client === 'worker';
          const platformless = client === 'ops' || workerClient;
          const sharingWeb =
            client === 'commuter' &&
            platform === 'web' &&
            (sharingEndpoint ||
              [
                'signInPhonePassword',
                'signInEmail',
                'refreshSession',
                'logoutSession',
                'getAccount',
                'getTermsStatus',
                'acceptTerms',
                'getGeometry',
              ].includes(name));

          if (
            // A photo belongs to the person, not to the app they happen to
            // be holding, and the manifest a driver reads shows the rider's.
            // Rename and erase stay commuter-only, which is a separate call
            // and has a test of its own.
            (name === 'registerDevice' || avatarEndpoint
              ? !['driver', 'commuter'].includes(String(client))
              : anyClient || authentication
                ? !['ops', 'driver', 'commuter'].includes(String(client))
                : !(
                    workerClient ||
                    client ===
                      (ops
                        ? 'ops'
                        : membershipEndpoint ||
                            autoRenewalEndpoint ||
                            (standbyEndpoint && !ops) ||
                            inboxEndpoint ||
                            sharingEndpoint ||
                            purchaseEndpoint ||
                            accountEndpoint ||
                            name === 'previewPurchase' ||
                            name === 'issuePass'
                          ? 'commuter'
                          : 'driver')
                  )) ||
            (name === 'signInDriver' && client !== 'driver') ||
            typeof build !== 'string' ||
            !/^[1-9]\d{0,8}$/.test(build) ||
            (platformless
              ? platform !== undefined
              : !(sharingWeb || ['ios', 'android'].includes(String(platform))))
          )
            fail(
              400,
              'client_metadata_required',
              'Supply the appropriate client, build and platform metadata.',
            );
          // A scheduled worker has no app build behind it, which is why it
          // sends no platform either. Holding it to the operations console's
          // floor would stop retention and period close the moment somebody
          // raised that floor to push an upgrade.
          const floor = sharingWeb
            ? 1
            : workerClient
              ? 0
              : platformless
                ? floors.ops
                : options.config
                  ? await options.config.minimumBuild(
                      client as 'driver' | 'commuter',
                      platform as 'ios' | 'android',
                    )
                  : floors[client as 'driver' | 'commuter'][platform as 'ios' | 'android'];
          if (Number(build) < floor)
            fail(426, 'client_upgrade_required', 'Update the application before continuing.');
          if (!actor) return; // Public catalog remains IP-limited; no identity fallback.
          if (options.admit) {
            const spent = await options.admit(actor.userId);
            if (spent.count > budget) {
              reply.header('Retry-After', String(spent.resetsInSeconds));
              fail(429, 'rate_limited', 'Please wait before trying again.');
            }
            actors.set(request, actor);
            return;
          }
          // Bounded process-local fallback. It is a real limit for one process
          // and no limit at all across two, which is why the deployable
          // composition always supplies the shared one.
          const now = Date.now();
          if (counters.size >= 10000)
            for (const [key, row] of counters) if (row.until <= now) counters.delete(key);
          let row = counters.get(actor.userId);
          if (!row || row.until <= now) {
            if (!row && counters.size >= 10000)
              fail(503, 'admission_unavailable', 'Please try again later.');
            row = { count: 0, until: now + 60000 };
            counters.set(actor.userId, row);
          }
          if (++row.count > budget) {
            reply.header('Retry-After', String(Math.max(1, Math.ceil((row.until - now) / 1000))));
            fail(429, 'rate_limited', 'Please wait before trying again.');
          }
          actors.set(request, actor);
        },
        handler: async (request, reply) => {
          const actor = actors.get(request)!;
          if (scheduled && options.maintenanceAudit) {
            const runId = await options.maintenanceAudit.startApi(
              actor,
              request.headers['x-trotxi-client'],
              name,
            );
            if (runId) maintenanceRuns.set(request, runId);
          }
          let result;
          if (refundEndpoint) {
            if (Object.keys(request.query as object).length)
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            const target = (request.params as { id: string }).id;
            if (name === 'listRefundInitiations')
              result = await options.refunds!.read(actor, target);
            else {
              const key = request.headers['idempotency-key'];
              if (typeof key !== 'string')
                fail(400, 'idempotency_key_required', 'Supply an Idempotency-Key.');
              result = await options.refunds!.initiate(
                actor,
                target,
                (request.body ?? {}) as Body,
                key,
              );
            }
          } else if (name === 'runTripGeneration') {
            if (Object.keys(request.query as object).length)
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            result = await service.generateTrips(
              actor,
              request.body as { serviceDate: string; routeId?: string; limit?: number },
            );
          } else if (boardingEndpoint) {
            if (Object.keys(request.query as object).length)
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            if (!input && request.body !== undefined)
              fail(400, 'invalid_request', 'This operation has no request body.');
            const params = request.params as { id: string; reservationId?: string };
            if (name === 'issuePass') result = await options.boarding!.issue(actor, params.id);
            else if (
              name === 'getManifest' ||
              name === 'getOpsManifest' ||
              name === 'getTripSummary'
            )
              result = await options.boarding!.read(actor, name, params.id);
            else if (name === 'runNoShows')
              result = await options.boarding!.maintenance(
                actor,
                request.body as {
                  travelDate: string;
                  direction: string;
                  routeId?: string;
                  limit?: number;
                },
              );
            else {
              const key = request.headers['idempotency-key'];
              if (typeof key !== 'string')
                fail(400, 'invalid_request', 'Supply an Idempotency-Key.');
              result = await options.boarding!.command(
                actor,
                name as 'boardRider' | 'markNoShow',
                params.id,
                (request.body ?? {}) as Body,
                key,
                params.reservationId,
              );
            }
          } else if (paymentEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            let data;
            if (name === 'listPaymentComparisons') {
              const page = await options.payments!.comparisons(
                actor,
                Number(query.limit ?? 50),
                query.status,
                query.sort,
                query.cursor,
                query.riderId,
              );
              return reply.send({ data: page.items, page: { nextCursor: page.nextCursor } });
            } else if (name === 'getPaymentComparison') {
              data = await options.payments!.comparison(
                actor,
                (request.params as { id: string }).id,
                query.kind ?? 'charge',
              );
            } else if (name === 'recordPaymentComparison') {
              const key = request.headers['idempotency-key'],
                match = request.headers['if-match'];
              if (typeof key !== 'string' || (match !== undefined && typeof match !== 'string'))
                fail(400, 'invalid_request', 'Invalid command headers.');
              data = await options.payments!.classify(
                actor,
                (request.params as { id: string }).id,
                request.body as import('../payments/comparisons.js').ComparisonDecision,
                key,
                match,
              );
            } else if (name === 'listPaymentReviews') {
              const page = await options.payments!.reviews(
                actor,
                query.limit === undefined ? 50 : Number(query.limit),
                query.cursor,
              );
              return reply.send({ data: page.items, page: { nextCursor: page.nextCursor } });
            } else if (name === 'resolvePaymentReview') {
              const key = request.headers['idempotency-key'],
                match = request.headers['if-match'];
              if (typeof key !== 'string' || (match !== undefined && typeof match !== 'string'))
                fail(400, 'invalid_request', 'Invalid command headers.');
              data = await options.payments!.decide(
                actor,
                (request.params as { id: string }).id,
                request.body as { decision: 'resolved' | 'waived'; reason: string },
                key,
                match,
              );
              reply.header('ETag', data.editToken);
            } else {
              const kind = (
                {
                  runPaymentInbox: 'inbox',
                  runPaymentReconciliation: 'reconciliation',
                  runPeriodClose: 'periods',
                  runPayments: 'all',
                } as const
              )[name as 'runPayments'];
              data = await options.payments!.maintenance(
                actor,
                kind,
                (request.body as { limit?: number })?.limit ?? 100,
              );
            }
            return reply.send({ data });
          } else if (publicConfig) {
            result =
              name === 'getRoot'
                ? options.config!.root()
                : name === 'getBuild'
                  ? options.config!.build()
                  : name === 'getHealth'
                    ? options.config!.health()
                    : name === 'getReadiness'
                      ? await options.config!.readiness()
                      : await options.config!.bootstrap();
          } else if (configEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            if (method === 'get')
              result = await options.config!.read(actor!, name as ConfigOperation, query);
            else {
              const key = request.headers['idempotency-key'],
                match = request.headers['if-match'];
              if (typeof key !== 'string' || key.length < 1 || key.length > 128)
                fail(
                  400,
                  'idempotency_key_required',
                  'Supply an Idempotency-Key of 1 to 128 characters.',
                );
              if (match !== undefined && (typeof match !== 'string' || match.length > 128))
                fail(400, 'invalid_precondition', 'Invalid If-Match header.');
              result = await options.config!.command(
                actor!,
                name as ConfigOperation,
                request.params as { key?: string; app?: string; platform?: string; id?: string },
                (request.body ?? {}) as Body,
                key,
                match as string | undefined,
              );
            }
          } else if (accountEndpoint) {
            if (name === 'uploadAvatar') {
              const body = request.body as { file?: { toBuffer?: () => Promise<Buffer> } };
              const part = body?.file;
              if (!part || typeof part.toBuffer !== 'function')
                fail(400, 'invalid_request', 'Supply an image to upload.');
              result = await options.account!.handle(
                actor!,
                name as AccountOperation,
                await part.toBuffer(),
                (part as { mimetype?: string }).mimetype,
                request.headers['idempotency-key'] as string | undefined,
              );
            } else
              result = await options.account!.handle(
                actor!,
                name as AccountOperation,
                (request.body ?? {}) as Body,
                undefined,
                request.headers['idempotency-key'] as string | undefined,
              );
          } else if (pricingEndpoint || purchaseEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            const params = request.params as { id?: string; plan?: string };
            if (name === 'previewPurchase')
              result = await options.pricing!.preview(actor!, (request.body ?? {}) as Body);
            else if (name === 'verifyPurchasePayment') {
              if (request.body !== undefined)
                fail(400, 'invalid_request', 'This operation has no request body.');
              result = await options.purchases!.verifyPayment(actor, params.id ?? '');
            } else if (method === 'get')
              result = pricingEndpoint
                ? await options.pricing!.read(actor!, name as PricingOperation, params, query)
                : await options.purchases!.read(actor!, name as PurchaseOperation, params, query);
            else {
              const key = request.headers['idempotency-key'],
                match = request.headers['if-match'];
              if (typeof key !== 'string' || key.length < 1 || key.length > 128)
                fail(
                  400,
                  'idempotency_key_required',
                  'Supply an Idempotency-Key of 1 to 128 characters.',
                );
              if (match !== undefined && (typeof match !== 'string' || match.length > 128))
                fail(400, 'invalid_precondition', 'Invalid If-Match header.');
              result = pricingEndpoint
                ? await options.pricing!.command(
                    actor!,
                    name as PricingOperation,
                    params.id ?? params.plan ?? '',
                    (request.body ?? {}) as Body,
                    key,
                    match as string | undefined,
                  )
                : await options.purchases!.create(actor!, (request.body ?? {}) as Body, key);
            }
          } else if (sharingEndpoint) {
            if (!input && request.body !== undefined)
              fail(400, 'invalid_request', 'This operation has no request body.');
            if (Object.keys(request.query as object).length)
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            result = await options.sharing!.execute(
              actor!,
              name as SharingOperation,
              (request.params as { id?: string }).id,
              (request.body ?? {}) as Body,
              request.headers['if-match'] as string | undefined,
            );
          } else if (inboxEndpoint) {
            if (!input && request.body !== undefined)
              fail(400, 'invalid_request', 'This operation has no request body.');
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            if (name === 'getNotificationUnreadCount')
              result = await options.inbox!.unreadCount(actor);
            else if (name === 'listNotifications') result = await options.inbox!.list(actor, query);
            else if (name === 'markNotificationRead')
              result = await options.inbox!.markRead(actor, (request.params as { id: string }).id);
            else if (name === 'markAllNotificationsRead')
              result = await options.inbox!.markAllRead(actor);
            else if (name === 'getNotificationPreferences')
              result = await options.inbox!.getPreferences(actor);
            else
              result = await options.inbox!.updatePreferences(
                actor,
                request.body as { dailyAskTime: string; optionalUpdatesEnabled: boolean },
                request.headers['if-match'] as string | undefined,
              );
          } else if (standbyEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const listing = name === 'listMyStandby' || name === 'listOpsStandby';
            const demandListing =
              name === 'listMyRouteInterests' || name === 'listOpsRouteInterests';
            if (
              Object.entries(query).some(
                ([k, v]) =>
                  (!listing && !demandListing) ||
                  !(
                    name === 'listOpsStandby'
                      ? ['cursor', 'limit', 'routeId', 'state', 'plan', 'day', 'q']
                      : ['cursor', 'limit']
                  ).includes(k) ||
                  typeof v !== 'string' ||
                  v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            const target = (request.params as { id?: string }).id;
            if (demandListing)
              result = await options.standby!.interests(
                actor,
                name === 'listOpsRouteInterests',
                query,
              );
            else if (name === 'requestNewRoute') {
              const key = request.headers['idempotency-key'];
              if (typeof key !== 'string' || !key || key.length > 128)
                fail(400, 'idempotency_key_required', 'Supply an Idempotency-Key.');
              result = await options.standby!.requestRoute(actor, request.body as Body, key);
            } else if (name === 'withdrawRouteInterest')
              result = await options.standby!.withdrawRoute(actor, target!);
            else if (listing)
              result = await options.standby!.list(actor, name === 'listOpsStandby', query);
            else if (name === 'joinStandby')
              result = await options.standby!.join(actor, request.body as Body);
            else if (name === 'withdrawStandby')
              result = await options.standby!.withdraw(actor, target!);
            else if (name === 'offerStandby' || name === 'offerNewRoute') {
              const key = request.headers['idempotency-key'];
              if (typeof key !== 'string' || !key || key.length > 128)
                fail(400, 'idempotency_key_required', 'Supply an Idempotency-Key.');
              result = await options.standby!.offer(
                actor,
                target!,
                request.body as Body,
                key,
                name === 'offerNewRoute',
              );
            } else {
              const key = request.headers['idempotency-key'];
              if (typeof key !== 'string' || !key || key.length > 128)
                fail(400, 'idempotency_key_required', 'Supply an Idempotency-Key.');
              result = await options.standby!.accept(actor, target!, key);
            }
          } else if (autoRenewalEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            if (!input && request.body !== undefined)
              fail(400, 'invalid_request', 'This operation has no request body.');
            result = await options.autoRenewals!.handle(
              actor,
              name as AutoRenewalOperation,
              (request.body ?? {}) as Body,
              query,
            );
          } else if (membershipEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            const params = request.params as { id?: string; restrictionId?: string };
            if (name === 'previewPersonalPause')
              result = await options.membership!.previewPersonalPause(
                actor,
                (request.body ?? {}) as Body,
              );
            else if (name === 'runPersonalPauseResumes')
              result = await options.membership!.resumeDuePersonalPauses(
                actor,
                (request.body as { limit?: number })?.limit,
              );
            else if (name === 'runAskDispatch' || name === 'runReservationDefaults')
              result = await options.membership!.maintenance(
                actor,
                name,
                request.body as {
                  travelDate: string;
                  direction: string;
                  limit?: number;
                  routeId?: string;
                },
              );
            else if (method === 'get')
              result = await options.membership!.read(
                actor,
                name as MembershipOperation,
                query,
                params.id,
              );
            else {
              const key = request.headers['idempotency-key'],
                match = request.headers['if-match'];
              if (typeof key !== 'string' || (match !== undefined && typeof match !== 'string'))
                fail(400, 'invalid_request', 'Invalid command headers.');
              if (!input && request.body !== undefined)
                fail(400, 'invalid_request', 'This operation has no request body.');
              result = await options.membership!.command(
                actor,
                name as MembershipOperation,
                params.restrictionId ?? params.id,
                (request.body ?? {}) as Body,
                key,
                match,
                params.restrictionId ? params.id : undefined,
              );
            }
          } else if (driverEndpoint) {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([k, v]) => !allowed.has(k) || typeof v !== 'string' || v.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            if (name === 'getDriverSelf') result = await options.drivers!.self(actor);
            else if (method === 'get') result = await options.drivers!.list(actor, query);
            else {
              const key = request.headers['idempotency-key'],
                ifMatch = request.headers['if-match'];
              if (typeof key !== 'string' || !key || key.length > 128)
                fail(
                  400,
                  'idempotency_key_required',
                  'Supply an Idempotency-Key of 1 to 128 characters.',
                );
              if (ifMatch !== undefined && (typeof ifMatch !== 'string' || ifMatch.length > 128))
                fail(400, 'invalid_precondition', 'Invalid If-Match header.');
              result = await options.drivers!.command(
                actor,
                name as Exclude<DriverOperation, 'listOpsDrivers'>,
                (request.params as { id?: string }).id,
                (request.body ?? {}) as Body,
                key,
                ifMatch,
              );
            }
          } else if (authentication) {
            if (!input && request.body !== undefined)
              fail(400, 'invalid_request', 'This operation has no request body.');
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([key, value]) =>
                  !allowed.has(key) || typeof value !== 'string' || value.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            const key = request.headers['idempotency-key'];
            if (key !== undefined && typeof key !== 'string')
              fail(400, 'invalid_request', 'Invalid command key.');
            result = await options.auth!.handle(
              name as AuthOperation,
              actor,
              request.body,
              query,
              (request.params as { id?: string }).id,
              key,
              request.ip,
            );
          } else if (method === 'get') {
            const query = request.query as Record<string, string | undefined>;
            const allowed = new Set(
              operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
            );
            if (
              Object.entries(query).some(
                ([key, value]) =>
                  !allowed.has(key) || typeof value !== 'string' || value.length > 128,
              )
            )
              fail(400, 'invalid_query', 'Unsupported query parameters.');
            result = (tripReads as readonly string[]).includes(name)
              ? await service.readTrips(
                  actor ?? null,
                  name as TripRead,
                  request.params as { id?: string },
                  query,
                )
              : (catalogReads as readonly string[]).includes(name)
                ? await service.readCatalog(
                    actor ?? null,
                    name as CatalogRead,
                    request.params as { id?: string; versionId?: string },
                    query,
                  )
                : await service.list(actor, name as Read, query, request.params as { id?: string });
          } else {
            if (!input && request.body !== undefined)
              fail(400, 'invalid_request', 'This command has no request body.');
            const key = request.headers['idempotency-key'],
              ifMatch = request.headers['if-match'];
            if (
              name !== 'recordPosition' &&
              (typeof key !== 'string' || key.length < 1 || key.length > 128)
            )
              fail(
                400,
                'idempotency_key_required',
                'Supply an Idempotency-Key of 1 to 128 characters.',
              );
            if (ifMatch !== undefined && (typeof ifMatch !== 'string' || ifMatch.length > 128))
              fail(400, 'invalid_precondition', 'Invalid If-Match header.');
            const target = (request.params as { id?: string }).id ?? 'collection';
            result = await service.command(
              actor,
              name as Command,
              target,
              (request.body ?? {}) as Body,
              typeof key === 'string' ? key : '',
              ifMatch as string | undefined,
              (request.params as { versionId?: string }).versionId,
            );
          }
          for (const [key, value] of Object.entries(result.headers)) reply.header(key, value);
          return reply.code(result.status).send(result.body);
        },
      });
    }
  }
  return app;
}
