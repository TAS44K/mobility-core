// Authoritative Zod contract, including explicitly deferred operations.
// build-transport-contract.mjs selects the implemented subset for API/SDK/docs.
import { z } from '../../../services/api-next/node_modules/zod/index.js';

export const registry = z.registry();
export const schemas = {};
const named = (name, schema) => {
  registry.add(schema, { id: name });
  schemas[name] = schema;
  return schema;
};
const obj = (properties) => z.strictObject(properties);
const text = (max = 200) => z.string().min(1).max(max);
const id = text(128);
const instant = z.iso.datetime();
const date = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const count = z.int().nonnegative();
const money = named('Money', obj({ amountMinor: count, currency: z.literal('GHS') }));
const point = named(
  'Point',
  obj({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }),
);
// Legacy annual purchases remain readable, but cannot be requested again.
const plan = z.enum(['weekly', 'biweekly', 'monthly', 'annual']);
const availablePlan = z.enum(['weekly', 'biweekly', 'monthly']);
const direction = z.enum(['outbound', 'return']);
const periodState = z.enum(['open', 'closed', 'reversed']);
const tripState = z.enum(['scheduled', 'active', 'completed', 'cancelled']);
const role = z.enum(['commuter', 'driver', 'admin']);
const note = z.string().max(2000);
const version = count;
const audit = { createdAt: instant, updatedAt: instant, version };

named(
  'ErrorResponse',
  obj({
    error: obj({
      code: text(100),
      message: text(500),
      requestId: id,
      fieldErrors: z.array(obj({ field: text(), code: text() })).optional(),
    }),
  }),
);
named('Health', obj({ status: z.enum(['ok', 'unavailable']) }));
named('Build', obj({ service: text(), version: text(), commit: text() }));
named('Root', obj({ docs: text(), health: text() }));
named(
  'Bootstrap',
  obj({
    serverTime: instant,
    applications: z.array(
      obj({
        app: z.enum(['commuter', 'driver']),
        platform: z.enum(['ios', 'android']),
        minSupportedBuild: count,
        storeUrl: z.url().nullable(),
        apiMajor: z.literal(1),
        featureRollouts: z
          .array(
            obj({
              key: z
                .string()
                .max(64)
                .regex(/^[a-z][a-z0-9_]*$/),
              minimumBuild: z.int().min(1).max(999_999_999),
            }),
          )
          .max(64)
          .optional()
          .describe('Features available on this app and platform from the specified build onward.'),
      }),
    ),
    operations: obj({
      phone: text().nullable(),
      whatsapp: text().nullable(),
      email: text().nullable(),
      hours: text().nullable(),
    }),
    mapTiles: obj({
      url: z.url().nullable(),
      styleUrl: z.url().nullable(),
      darkStyleUrl: z.url().nullable(),
      attribution: text(1000),
    }),
  }),
);
named(
  'Account',
  obj({
    id,
    displayName: text(),
    firstName: text(60).nullable().optional(),
    lastName: text(60).nullable().optional(),
    otherNames: text(80).nullable().optional(),
    // A contact address is not proof of an email sign-in credential.
    email: z.email().nullable(),
    phone: text().nullable(),
    avatarUrl: z.url().nullable(),
    role,
    createdAt: instant,
    isSuperadmin: z.boolean().optional(),
    fleetMonitoring: z.boolean().optional(),
    phoneRegistrationPending: z.boolean().optional(),
  }),
);
named(
  'ProfileUpdate',
  obj({
    displayName: text(100).optional(),
    firstName: text(60).optional(),
    lastName: text(60).optional(),
    otherNames: text(80).nullable().optional(),
  }),
);
named(
  'PasskeyStatus',
  obj({
    registered: z.boolean(),
    passkeyCount: count,
    registrationPending: z.boolean(),
    // This particular session, not the whole account, passed WebAuthn.
    verified: z.boolean(),
  }),
);
const base64url = z
  .string()
  .min(1)
  .max(65536)
  .regex(/^[A-Za-z0-9_-]+$/);
const transport = text(32);
const credentialDescriptor = obj({
  id: base64url,
  type: z.literal('public-key'),
  transports: z.array(transport).optional(),
});
named(
  'PasskeyRegistrationOptions',
  obj({
    rp: obj({ id: text(253), name: text(100) }),
    user: obj({ id: base64url, name: text(320), displayName: text(200) }),
    challenge: base64url,
    pubKeyCredParams: z.array(obj({ type: z.literal('public-key'), alg: z.int() })).min(1),
    timeout: z.number().positive().optional(),
    excludeCredentials: z.array(credentialDescriptor).optional(),
    authenticatorSelection: obj({
      authenticatorAttachment: z.enum(['cross-platform', 'platform']).optional(),
      requireResidentKey: z.boolean().optional(),
      residentKey: z.enum(['discouraged', 'preferred', 'required']).optional(),
      userVerification: z.enum(['discouraged', 'preferred', 'required']).optional(),
    }).optional(),
    hints: z.array(text(64)).optional(),
    attestation: z.enum(['direct', 'enterprise', 'indirect', 'none']).optional(),
    attestationFormats: z.array(text(64)).optional(),
    extensions: z.looseObject({}).optional(),
  }),
);
named(
  'PasskeyAuthenticationOptions',
  obj({
    challenge: base64url,
    timeout: z.number().positive().optional(),
    rpId: text(253).optional(),
    allowCredentials: z.array(credentialDescriptor).optional(),
    userVerification: z.enum(['discouraged', 'preferred', 'required']).optional(),
    hints: z.array(text(64)).optional(),
    extensions: z.looseObject({}).optional(),
  }),
);
const credentialEnvelope = {
  id: base64url,
  rawId: base64url,
  authenticatorAttachment: z.enum(['cross-platform', 'platform']).nullable().optional(),
  clientExtensionResults: z.looseObject({}),
  type: z.literal('public-key'),
};
named(
  'PasskeyRegistrationResponse',
  obj({
    ...credentialEnvelope,
    response: obj({
      clientDataJSON: base64url,
      attestationObject: base64url,
      authenticatorData: base64url.optional(),
      transports: z.array(transport).optional(),
      publicKeyAlgorithm: z.int().optional(),
      publicKey: base64url.optional(),
    }),
  }),
);
named(
  'PasskeyAuthenticationResponse',
  obj({
    ...credentialEnvelope,
    response: obj({
      clientDataJSON: base64url,
      authenticatorData: base64url,
      signature: base64url,
      userHandle: base64url.nullable().optional(),
    }),
  }),
);

named('Avatar', obj({ url: z.url(), expiresAt: instant }));
named('AvatarUpload', obj({ file: z.string().meta({ format: 'binary' }) }));
named('Session', obj({ id, createdAt: instant, expiresAt: instant, current: z.boolean() }));
named('DeviceInput', obj({ token: text(4096), platform: z.enum(['ios', 'android']) }));
named('Device', obj({ id, platform: z.enum(['ios', 'android']), updatedAt: instant }));
named(
  'RiderNotification',
  obj({
    id,
    kind: z.enum([
      'seat_ask',
      'seat_held',
      'seat_unseated',
      'ride_used',
      'credit_converted',
      'trip_changed',
      'trip_cancelled',
      'standby_offered',
      'trip_sharing_request',
      'trip_sharing_approved',
      'trip_sharing_declined',
      'trip_sharing_revoked',
    ]),
    target: obj({ type: z.enum(['reservation', 'credit', 'standby', 'shared_trip']), id }),
    createdAt: instant,
    readAt: instant.nullable(),
  }),
);
named('NotificationReadCount', obj({ readCount: count }));
const dailyAskTime = z.string().regex(/^((0[6-9]|1\d|20):[0-5]\d|21:00)$/);
named(
  'NotificationPreferences',
  obj({
    dailyAskTime,
    optionalUpdatesEnabled: z.boolean(),
    updatedAt: instant,
    version,
  }),
);
named('NotificationPreferencesInput', obj({ dailyAskTime, optionalUpdatesEnabled: z.boolean() }));
// Riders and drivers each have their own terms. The app shows the current
// version whenever this user has not accepted it, at first use and after
// every newly published version.
named(
  'TermsStatus',
  obj({
    audience: z.enum(['commuter', 'driver']),
    currentVersion: date,
    acceptedVersion: date.nullable(),
    acceptanceRequired: z.boolean(),
  }),
);
named('TermsAcceptance', obj({ acceptedTerms: z.literal(true), termsVersion: date }));
named(
  'GoogleSignIn',
  obj({
    idToken: text(8192),
    acceptedTerms: z.literal(true).optional(),
    termsVersion: z
      .string()
      .regex(/^(2026-10-14|2026-11-22)$/)
      .optional(),
  }),
);
named(
  'OpsGoogleSignIn',
  obj({
    idToken: text(8192),
    invitationToken: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .optional(),
  }),
);
named(
  'OperatorInvitationInput',
  obj({ email: z.email().max(320), name: z.string().trim().min(1).max(100), reason: note }),
);
named(
  'OperatorAccessInput',
  obj({ action: z.enum(['delete', 'make_superadmin', 'make_admin']), reason: note }),
);
named('OperatorCommandResult', obj({ id }));
named('OpsAccessSummary', obj({ activeSuperadmins: count }));
named(
  'OpsTeamEntry',
  obj({
    id,
    name: text(),
    email: z.email().nullable(),
    kind: z.enum(['member', 'invitation']),
    state: z.enum(['active', 'pending', 'claimed', 'expired', 'cancelled']),
    isSuperadmin: z.boolean(),
    expiresAt: instant.nullable(),
    emailState: z.enum(['pending', 'accepted', 'cancelled', 'failed', 'unknown']).nullable(),
  }),
);
named('PhoneSignInRequest', obj({ phone: text(32) }));
named('PhonePasswordSignIn', obj({ phone: text(32), password: z.string().min(1).max(128) }));
const newPassword = z.string().min(6).max(128);
named(
  'PhoneRegistration',
  obj({
    firstName: text(60),
    lastName: text(60),
    otherNames: text(80).nullable().optional(),
    email: z.email().max(320),
    password: newPassword,
    acceptedTerms: z.literal(true),
    termsVersion: z.string().regex(/^(2026-10-14|2026-11-22)$/),
  }),
);
named(
  'EmailSignup',
  obj({
    email: z.email().max(320),
    firstName: text(60),
    lastName: text(60),
    otherNames: text(80).nullable().optional(),
    acceptedTerms: z.literal(true),
    termsVersion: z.string().regex(/^(2026-10-14|2026-11-22)$/),
  }),
);
named('EmailAddress', obj({ email: z.email().max(320) }));
named('EmailSignIn', obj({ email: z.email().max(320), password: z.string().min(1).max(128) }));
named(
  'EmailAccessComplete',
  obj({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password: newPassword }),
);
named(
  'PasswordChange',
  obj({ currentPassword: z.string().min(1).max(128), password: newPassword }),
);
named('EmailAccessMessage', obj({ message: text(500) }));
named(
  'EmailAccessStatus',
  obj({ email: z.email().nullable(), passwordEnabled: z.boolean(), emailVerified: z.boolean() }),
);
named('ContactEmailVerify', obj({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }));
named('PhoneSignInVerify', obj({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) }));
named(
  'PhonePasswordReset',
  obj({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/), password: newPassword }),
);
named('PhoneVerificationStart', obj({ phone: text(32) }));
named(
  'PhoneVerificationConfirm',
  obj({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) }),
);
named('PhoneVerificationResult', obj({ status: z.enum(['verified', 'review']) }));
named(
  'VerificationStatus',
  obj({
    phone: obj({
      status: z.enum(['incomplete', 'pending', 'verified', 'review', 'unavailable']),
      maskedNumber: text(32).nullable(),
      verifiedAt: instant.nullable(),
    }),
    standbyEligible: z.boolean(),
    missing: z.array(z.enum(['phone', 'profile'])),
  }),
);
named(
  'PhoneChallenge',
  obj({ challengeId: z.uuid(), expiresAt: instant, resendAfterSeconds: z.int().min(60).max(60) }),
);
named(
  'AppleSignIn',
  obj({
    idToken: text(8192),
    nonce: text(256).optional(),
    authorizationCode: text(4096).optional(),
    displayName: text(100).optional(),
    acceptedTerms: z.literal(true).optional(),
    termsVersion: z
      .string()
      .regex(/^(2026-10-14|2026-11-22)$/)
      .optional(),
  }),
);
named(
  'DriverSignIn',
  obj({ code: text(32), pin: z.string().regex(/^\d{6}$/), ownDevice: z.boolean() }),
);
named('RefreshInput', obj({ refreshToken: text(4096) }));
named(
  'Tokens',
  obj({
    accessToken: text(8192),
    refreshToken: text(4096),
    accessExpiresAt: instant,
    refreshExpiresAt: instant,
    account: schemas.Account,
  }),
);
named(
  'DriverTokens',
  schemas.Tokens.extend({
    driver: obj({ id, name: text() }),
    // An operations-issued PIN: the session reaches only the driver's own
    // record and PIN change until the driver sets a private PIN.
    mustChangePin: z.boolean(),
    temporaryPinExpiresAt: instant.nullable(),
  }),
);
named(
  'PinChange',
  obj({ currentPin: z.string().regex(/^\d{6}$/), newPin: z.string().regex(/^\d{6}$/) }),
);

named(
  'Route',
  obj({
    id,
    name: text(),
    description: note.nullable(),
    patternIds: z.array(id),
    acceptsDriverRequests: z.boolean(),
    archived: z.boolean(),
    editToken: text(128),
    ...audit,
  }),
);
named(
  'RouteInput',
  obj({
    name: text(),
    description: note.optional(),
    acceptsDriverRequests: z.boolean().default(false),
  }),
);
named(
  'RouteEdit',
  obj({
    name: text().optional(),
    description: note.nullable().optional(),
    acceptsDriverRequests: z.boolean().optional(),
    archived: z.boolean().optional(),
  }),
);
named(
  'Stop',
  obj({ id, name: text(), location: point, archived: z.boolean(), editToken: text(128), ...audit }),
);
named('StopInput', obj({ name: text(), location: point }));
named(
  'StopEdit',
  obj({ name: text().optional(), location: point.optional(), archived: z.boolean().optional() }),
);
named('Pattern', obj({ id, routeId: id, direction, publishedVersionId: id.nullable(), ...audit }));
named('PatternInput', obj({ routeId: id, direction }));
named('StopOccurrence', obj({ id, stopId: id, ordinal: count, name: text(), location: point }));
named(
  'PatternVersion',
  obj({
    id,
    patternId: id,
    revision: z.int().min(1),
    state: z.enum(['draft', 'published', 'retired']),
    effectiveFrom: instant.nullable(),
    effectiveTo: instant.nullable(),
    stops: z.array(schemas.StopOccurrence).min(2),
    geometryId: id.nullable(),
    editToken: text(128),
    ...audit,
  }),
);
named(
  'PatternVersionInput',
  obj({
    workingDraftRevision: z.int().positive().optional(),
    stops: z
      .array(obj({ stopId: id, name: text(), location: point }))
      .min(2)
      .max(500),
    // Configured road geometry, not straight lines guessed between stops. The
    // positional distance array maps to the request's ordered stop occurrences,
    // whose UUIDs do not exist until this atomic command succeeds.
    geometry: obj({
      points: z.array(point).min(2).max(10000),
      stopDistancesMeters: z.array(z.number().nonnegative()).min(2).max(500),
    }),
  }),
);
const routeDraftState = named(
  'RouteDraftState',
  obj({
    stopIds: z.array(id).max(500),
    stopNames: z.array(text().nullable()).max(500).optional(),
    legs: z.array(obj({ waypoints: z.array(point).max(10000), reviewed: z.boolean() })).max(499),
    activeLeg: count.max(498),
    selectedStopId: id.nullable(),
    waypointLatitude: z.string().max(32),
    waypointLongitude: z.string().max(32),
    camera: obj({
      center: point,
      zoom: z.number().min(0).max(24),
      bearing: z.number().min(-180).max(180),
      pitch: z.number().min(0).max(85),
    }).nullable(),
  }),
);
named('SaveRouteDraftInput', obj({ expectedRevision: count, draft: routeDraftState }));
named(
  'RouteDraftCheckpoint',
  obj({
    patternId: id,
    revision: count,
    savedAt: instant.nullable(),
    draft: routeDraftState.nullable(),
  }),
);
named('PublishVersionInput', obj({ reason: note, effectiveFrom: instant }));
named(
  'Geometry',
  obj({
    id,
    patternVersionId: id,
    points: z.array(point),
    source: z.enum(['observed', 'configured']),
    createdAt: instant,
  }),
);
named(
  'Schedule',
  obj({
    id,
    departureId: id,
    patternId: id,
    patternVersionId: id,
    serviceWindow: z.enum(['morning', 'evening']),
    localDeparture: time,
    plannedDurationMinutes: z
      .int()
      .min(1)
      .max(1440)
      .optional()
      .describe('Planned minutes from scheduled departure to the terminal stop.'),
    timeZone: z.literal('Africa/Accra'),
    weekdays: z.array(z.int().min(1).max(7)),
    effectiveFrom: date,
    effectiveTo: date.nullable(),
    ...audit,
  }),
);
named(
  'RouteCatalogEntry',
  obj({
    route: schemas.Route,
    patterns: z.array(schemas.Pattern),
    versions: z.array(schemas.PatternVersion),
    schedules: z.array(schemas.Schedule),
  }).describe(
    'A current route with its open departures and exactly the patterns and versions those departures name.',
  ),
);
named(
  'ScheduleInput',
  obj({
    departure: z.discriminatedUnion('kind', [
      obj({ kind: z.literal('new') }),
      obj({ kind: z.literal('existing'), departureId: id }),
    ]),
    patternVersionId: id,
    serviceWindow: z.enum(['morning', 'evening']),
    localDeparture: time,
    plannedDurationMinutes: z
      .int()
      .min(1)
      .max(1440)
      .optional()
      .describe('Planned minutes from scheduled departure to the terminal stop.'),
    timeZone: z.literal('Africa/Accra'),
    weekdays: z.array(z.int().min(1).max(7)).min(1).max(7),
    effectiveFrom: date,
    effectiveTo: date.nullable(),
  }),
);
named(
  'CommuteLeg',
  obj({
    direction,
    scheduleId: id,
    patternVersionId: id,
    pickupOccurrenceId: id,
    dropoffOccurrenceId: id,
  }),
);
named(
  'CommuteLegView',
  schemas.CommuteLeg.extend({
    localDeparture: time,
    timeZone: z.literal('Africa/Accra'),
    pickupName: text(),
    dropoffName: text(),
  }),
);
named(
  'CommuteAssignment',
  obj({
    id,
    routeId: id,
    routeName: text(),
    effectiveFrom: date,
    effectiveTo: date.nullable(),
    legs: z.array(schemas.CommuteLegView).length(2),
  }),
);
named(
  'AccessBlock',
  obj({
    kind: z.enum(['paused', 'dispute', 'ops_restriction']),
    scope: z.enum(['period', 'account']),
    periodId: id.nullable(),
  }),
);
named(
  'Coverage',
  obj({
    id,
    startsAt: instant,
    endsAt: instant.nullable(),
    state: periodState,
    paused: z.boolean(),
    // automatic while a saved-card renewal of this period is still pending.
    renewalMode: z.enum(['manual', 'automatic']),
  }),
);
// Card auto-renewal. The rider's choice, the card that honours it (display
// details only), and the renewal of their current period if one is pending.
named('AutoRenewalInput', obj({ enabled: z.boolean() }));
// One rider's renewal as Ops sees it: whose, when, how it is going, and why
// it stopped, so a stalled or changed renewal gets a new offer in time.
named(
  'OpsAutoRenewal',
  obj({
    id,
    riderId: id,
    riderName: text().nullable(),
    state: z.enum([
      'scheduled',
      'reminded',
      'charging',
      'paid',
      'failed',
      'needs_offer',
      'lapsed',
      'cancelled',
    ]),
    failureCode: text(50).nullable(),
    attempts: count,
    periodEndsAt: instant,
    nextAttemptAt: instant.nullable(),
    price: money,
    card: obj({ brand: text(50), last4: z.string().regex(/^[0-9]{4}$/) }).nullable(),
    renewalPurchaseId: id.nullable(),
    updatedAt: instant,
  }),
);
named(
  'AutoRenewal',
  obj({
    enabled: z.boolean(),
    card: obj({
      brand: text(50),
      last4: z.string().regex(/^[0-9]{4}$/),
      expMonth: z.int().min(1).max(12),
      expYear: z.int().min(2000).max(2100),
    }).nullable(),
    upcoming: obj({
      state: z.enum(['scheduled', 'reminded', 'charging', 'failed', 'needs_offer']),
      periodEndsAt: instant,
      chargeFrom: instant,
      nextAttemptAt: instant.nullable(),
      price: money,
      failureCode: z
        .enum([
          'card_declined',
          'charge_unconfirmed',
          'fare_changed',
          'service_changed',
          'no_card',
          'coverage_conflict',
          'renewal_blocked',
        ])
        .nullable(),
    }).nullable(),
  }),
);
named(
  'Membership',
  obj({
    membership: obj({ id, lifecycle: z.enum(['open', 'ended']) }).nullable(),
    coverage: schemas.Coverage.nullable(),
    upcomingCoverage: schemas.Coverage.nullable().optional(),
    nextJourney: obj({ tripId: id, travelDate: date, direction, scheduledAt: instant })
      .nullable()
      .optional()
      .describe('Next undecided journey covered by the plan, including runs awaiting a vehicle.'),
    lastCoverageEndedAt: instant.nullable(),
    access: obj({ canReserve: z.boolean(), blocks: z.array(schemas.AccessBlock) }),
    commute: schemas.CommuteAssignment.nullable(),
    entitlements: obj({
      remainingRides: count,
      credit: money,
      heldCredit: money,
      availableCredit: money,
    }),
  }),
);
named(
  'BillingPeriod',
  obj({
    id,
    purchaseId: id,
    startsAt: instant,
    originalEndsAt: instant,
    effectiveEndsAt: instant.nullable(),
    state: periodState,
    paused: z.boolean(),
    ridesGranted: count,
    ridesRemaining: count,
    blocks: z.array(schemas.AccessBlock),
  }),
);
named(
  'PurchaseInput',
  obj({
    plan: availablePlan,
    routeId: id,
    legs: z.array(schemas.CommuteLeg).length(2),
    useCredit: z.boolean(),
  }),
);
named('PurchaseSelection', schemas.PurchaseInput.extend({ plan }));
named(
  'SubscriptionOfferLeg',
  schemas.CommuteLeg.extend({
    pickupName: text(),
    dropoffName: text(),
    fareId: id,
    fare: money,
    ridesGranted: z.int().min(1).max(366),
    travelDays: z.array(z.int().min(1).max(7)).min(1).max(7),
    creditPerUnusedRide: money,
  }),
);
named(
  'SubscriptionOfferTerms',
  obj({
    coverageStart: date,
    coverageEnd: date,
    price: money,
    legs: z.array(schemas.SubscriptionOfferLeg).length(2),
  }),
);
named(
  'RouteInterestInput',
  obj({
    origin: text(100),
    destination: text(100),
    outboundTime: time,
    returnTime: time,
    travelDays: z.array(z.int().min(1).max(7)).min(1).max(7),
    plan: availablePlan,
    notes: z.string().max(400).optional(),
  }),
);
named(
  'RouteInterest',
  obj({
    id,
    riderId: id,
    riderName: text(),
    preferences: schemas.RouteInterestInput,
    createdAt: instant,
    state: z.enum(['pending', 'withdrawn', 'offered']),
  }),
);
named(
  'StandbyJoinInput',
  obj({
    selection: schemas.PurchaseInput,
    travelDays: z.array(z.int().min(1).max(7)).min(1).max(7),
  }),
);
named(
  'StandbyOffer',
  obj({
    id,
    state: z.enum(['offered', 'accepting', 'checkout_open', 'cancelled']),
    expiresAt: instant,
    purchaseId: id.nullable(),
    terms: schemas.SubscriptionOfferTerms.nullable(),
  }),
);
named(
  'StandbyApplication',
  obj({
    id,
    riderId: id,
    riderName: text(),
    routeName: text(),
    state: z.enum(['submitted', 'offered', 'withdrawn', 'checkout_open', 'completed']),
    selection: schemas.PurchaseSelection,
    travelDays: z.array(z.int().min(1).max(7)),
    offer: schemas.StandbyOffer.nullable(),
    createdAt: instant,
  }),
);
named(
  'StandbyOfferInput',
  obj({
    expiresAt: instant,
    coverageStart: date,
    coverageEnd: date,
    price: money,
    credits: z.array(obj({ direction, creditPerUnusedRide: money })).length(2),
    reason: note,
  }),
);
named(
  'Purchase',
  obj({
    id,
    plan,
    state: z.enum([
      'awaiting_payment',
      'processing',
      'fulfilled',
      'failed',
      'cancelled',
      'review_required',
    ]),
    collectionState: z.enum(['pending', 'successful', 'failed', 'unknown']),
    price: money,
    offerTerms: schemas.SubscriptionOfferTerms.nullable().optional(),
    appliedCredit: money,
    cashDue: money,
    checkout: obj({ url: z.url(), expiresAt: instant.nullable() }).nullable(),
    billingPeriodId: id.nullable(),
    failureCode: text().nullable(),
    createdAt: instant,
  }),
);
named('PurchaseQuoteInput', obj({ plan: availablePlan, routeId: id, useCredit: z.boolean() }));
named('PersonalPauseInput', obj({ startDate: date, resumeDate: date }));
named('PersonalResumeInput', obj({ resumeDate: date }));
named(
  'PersonalPause',
  obj({
    id,
    startDate: date,
    resumeDate: date,
    status: z.enum(['scheduled', 'paused', 'resumed', 'terminated']),
    projectedEndsAt: z.string().datetime().nullable(),
    extensionApplied: z.boolean(),
  }),
);
named(
  'PersonalPausePreview',
  obj({
    startDate: date,
    resumeDate: date,
    projectedEndsAt: z.string().datetime(),
    cancelledReservationIds: z.array(id),
  }),
);
named('OptionalPersonalPause', schemas.PersonalPause.nullable());
named('RefundInitiationInput', obj({ amount: money, reason: text(500) }));
named(
  'RefundInitiation',
  obj({
    id,
    purchaseId: id,
    amount: money,
    reason: text(500),
    state: z.enum(['submitting', 'accepted', 'unknown']),
    providerRefundId: text(30).nullable(),
    createdAt: instant,
  }),
);
named('RefundInitiationCollection', obj({ items: z.array(schemas.RefundInitiation).max(1) }));
named(
  'PurchaseQuote',
  obj({
    routeId: id,
    plan,
    ridesGranted: count,
    fare: money,
    price: money,
    availableCredit: money,
    appliedCredit: money,
    cashDue: money,
    minimumCashDue: money,
    renewalMode: z.literal('manual'),
    binding: z.literal(false),
    quotedAt: instant,
  }),
);
named(
  'RideEntry',
  obj({
    id,
    deltaRides: z.int(),
    reason: z.enum(['allocation', 'boarding', 'no_show', 'returned', 'refund', 'converted']),
    billingPeriodId: id,
    createdAt: instant,
  }),
);
named(
  'CreditEntry',
  obj({
    id,
    deltaMinor: z.int(),
    currency: z.literal('GHS'),
    reason: z.enum([
      'month_end_conversion',
      'purchase_applied',
      'refund_restored',
      'refund_conversion_recovered',
      'conversion_reversed',
      'adjustment',
    ]),
    createdAt: instant,
  }),
);
named(
  'CommuteRequestInput',
  obj({
    routeId: id,
    legs: z.array(schemas.CommuteLeg).length(2),
    requestedDate: date,
    pauseIfWaitlisted: z.boolean().default(false),
    note: note.optional(),
  }),
);
named(
  'CommuteRequest',
  obj({
    id,
    status: z.enum(['submitted', 'waitlisted', 'approved', 'applied', 'rejected', 'cancelled']),
    requested: schemas.CommuteRequestInput,
    effectiveDate: date.nullable(),
    paused: z.boolean(),
    decisionNote: note.nullable(),
    ...audit,
  }),
);
named('DecisionEvent', obj({ id, action: text(), note: note.nullable(), occurredAt: instant }));
named(
  'CommuteDecision',
  z.discriminatedUnion('action', [
    obj({ action: z.literal('approve'), slotId: id, effectiveDate: date, note }),
    ...['waitlist', 'pause', 'resume', 'apply', 'cancel', 'reject'].map((action) =>
      obj({ action: z.literal(action), note }),
    ),
  ]),
);
named(
  'CommuteSlotInput',
  obj({ routeId: id, legs: z.array(schemas.CommuteLeg).length(2), availableFrom: date }),
);
named(
  'CommuteSlot',
  schemas.CommuteSlotInput.extend({
    id,
    editToken: text(128),
    state: z.enum(['available', 'held', 'assigned', 'retired']),
    ...audit,
  }),
);
named(
  'Reservation',
  obj({
    id,
    tripId: id.nullable(),
    travelDate: date,
    tripStatus: tripState.nullable().optional(),
    tripScheduledAt: instant.nullable().optional(),
    direction,
    status: z.enum([
      'pending',
      'reserved',
      'declined',
      'unseated',
      'boarded',
      'no_show',
      'operator_cancelled',
    ]),
    pickupOccurrenceId: id.nullable(),
    dropoffOccurrenceId: id.nullable(),
    source: z.enum(['confirmation', 'default']),
    journeyConfirmed: z
      .boolean()
      .optional()
      .describe('Travel is confirmed; pending status means Ops has not allocated a bus seat yet.'),
    ...audit,
  }),
);
const reservationStop = obj({
  occurrenceId: id,
  name: text(),
  location: point,
  ordinal: z.int().nonnegative(),
});
named('RideRatingInput', obj({ stars: z.int().min(1).max(5) }));
named('RideRating', obj({ stars: z.int().min(1).max(5), ratedAt: instant }));
named(
  'RideReceipt',
  obj({
    reference: id,
    plan,
    rideDeductedAt: instant,
    tripCompletedAt: instant,
    ridesUsed: count,
    ridesRemainingAfter: count,
  }),
);
named(
  'ReservationDetail',
  obj({
    reservation: schemas.Reservation,
    rating: schemas.RideRating.nullable().optional(),
    receipt: schemas.RideReceipt.nullable()
      .optional()
      .describe(
        'Owned, completed boarded journey only. Balance is the period ledger balance through the debit, ordered by createdAt and id. Trip completion is not a pickup or drop-off arrival timestamp.',
      ),
    // Pending and declined decisions have no trip or selected stop yet.
    route: obj({ id, name: text() })
      .nullable()
      .describe('Current corridor name; the reservation does not snapshot route renames.'),
    trip: obj({
      id,
      scheduledAt: instant.describe('Operational scheduled departure, not a pickup-stop ETA.'),
      status: tripState,
      vehicleLabel: text().nullable(),
      vehiclePlate: text(32).nullable(),
    }).nullable(),
    pickupStop: reservationStop
      .nullable()
      .describe('Published stop-occurrence snapshot; null until a trip is assigned.'),
    dropoffStop: reservationStop
      .nullable()
      .describe('Published stop-occurrence snapshot; null until a trip is assigned.'),
  }),
);
named(
  'ReservationDecision',
  obj({
    travelDate: date,
    direction,
    decision: z.enum(['confirm', 'decline']),
    tripId: id.optional(),
  }),
);
named(
  'Pass',
  obj({
    reservationId: id,
    tripId: id,
    qrToken: text(4096),
    expiresAt: instant,
    boardingCode: z.string().regex(/^[A-Z2-9]{4}$/),
  }),
);
named(
  'ReservationDecisionResult',
  obj({ reservation: schemas.Reservation, pass: schemas.Pass.nullable() }),
);

named(
  'Trip',
  obj({
    id,
    departureId: id,
    serviceDate: date,
    runNumber: z.int().min(1).max(100),
    routeId: id,
    patternId: id,
    patternVersionId: id,
    direction,
    scheduledAt: instant,
    status: tripState,
    vehicleLabel: text().nullable(),
  }),
);
named(
  'DriverTrip',
  schemas.Trip.extend({
    // The plate, not the label. A plate is mandatory on a vehicle and a label
    // is not, so a driver handed a vehicle with no label had nothing at all to
    // identify it by. Added here rather than on Trip: the rider catalogue says
    // what is running, never which bus was assigned to whom.
    vehiclePlate: text(32).nullable(),
    assignmentChangedAt: instant.nullable().optional(),
    startedAt: instant.nullable(),
    completedAt: instant.nullable(),
    currentStopOccurrenceId: id.nullable(),
    stops: z.array(schemas.StopOccurrence),
    version,
    editToken: text(128),
  }),
);
named(
  'OpsTrip',
  schemas.DriverTrip.extend({
    scheduleId: id,
    assignedDriverId: id.nullable(),
    vehicleId: id.nullable(),
    scheduleConflict: obj({
      driver: z.boolean().nullable(),
      vehicle: z.boolean().nullable(),
    }).optional(),
  }),
);
named(
  'TripInput',
  obj({
    scheduleId: id,
    serviceDate: date,
    // Optional on the wire as well as at runtime; emitted OpenAPI must not
    // require a property whose omission is deliberately defaulted by Zod.
    runNumber: z.int().min(1).max(100).default(1).optional(),
    scheduledAt: instant,
  }),
);
named('TripEdit', obj({ scheduledAt: instant }));
named('ReservationAllocationInput', obj({ tripId: id }));
named(
  'TripAssignment',
  obj({
    driverId: id.nullable(),
    vehicleId: id.nullable(),
    routePartner: obj({ routeId: id, companyId: id, routeVersion: z.int().positive() }).optional(),
    confirmRelief: z.literal(true).optional(),
  }),
);
named('ReasonInput', obj({ reason: note }));
named('RiderErasureInput', obj({ reason: text(2000), confirmAccountId: id }));
named('ArrivalInput', obj({ stopOccurrenceId: id, correction: z.boolean().default(false) }));
named(
  'PositionInput',
  obj({
    clientFixId: z.uuid(),
    capturedAt: instant,
    latitude: point.shape.latitude,
    longitude: point.shape.longitude,
    accuracyMeters: z.number().nonnegative().optional(),
  }),
);
named(
  'PositionReceipt',
  obj({
    clientFixId: z.uuid(),
    receivedAt: instant,
    capturedAt: instant,
    effectiveCapturedAt: instant,
    acceptedForLive: z.boolean(),
    clockAdjusted: z.boolean(),
  }),
);
named(
  'StopEta',
  obj({
    stopOccurrenceId: id,
    durationSeconds: count,
    distanceMeters: z.number().nonnegative(),
    basis: z.enum(['observed', 'fallback']),
  }),
);
named(
  'LiveTrip',
  obj({
    trip: schemas.Trip.describe(
      'Current trip details included with the live snapshot so clients do not issue a second read.',
    ),
    tripId: id,
    patternVersionId: id,
    geometryId: id.nullable(),
    riderPickupOccurrenceId: id.nullable(),
    lastReachedStopOccurrenceId: id
      .nullable()
      .optional()
      .describe(
        'Last stop arrival recorded by the driver or Operations. This is progress evidence, not proof that the vehicle remains at that stop.',
      ),
    state: z.enum(['not_started', 'awaiting_fix', 'live', 'stale', 'ended']),
    position: obj({
      location: point,
      capturedAt: instant,
      receivedAt: instant,
      ageSeconds: count,
    }).nullable(),
    etas: z.array(schemas.StopEta),
    serverTime: instant,
  }),
);
// Account-bound sharing: no journey fields are populated before approval.
named(
  'TripShareAccess',
  obj({
    id,
    recipientName: text(),
    recipientHint: text(),
    editToken: text(128),
    state: z.enum(['pending', 'approved', 'declined', 'revoked', 'withdrawn']),
    approvedAt: instant.nullable(),
    decidedAt: instant.nullable(),
    ...audit,
  }),
);
named(
  'TripShare',
  obj({
    id,
    reservationId: id,
    shareUrl: z.url().nullable(),
    editToken: text(128),
    state: z.enum(['active', 'revoked', 'expired', 'ended']),
    expiresAt: instant,
    revokedAt: instant.nullable(),
    requests: z.array(schemas.TripShareAccess).max(25),
    ...audit,
  }),
);
named('OptionalTripShare', obj({ share: schemas.TripShare.nullable() }));
named('TripShareRequest', obj({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }));
named('TripShareDecision', obj({ decision: z.enum(['approve', 'decline', 'revoke']) }));
named(
  'SharedTripJourney',
  obj({
    routeName: text(),
    ownerName: text(),
    vehiclePlate: text(32).nullable(),
    pickupStop: reservationStop.nullable(),
    dropoffStop: reservationStop.nullable(),
    live: schemas.LiveTrip,
  }),
);
named(
  'SharedTrip',
  obj({
    id,
    state: z.enum([
      'pending',
      'approved',
      'declined',
      'revoked',
      'withdrawn',
      'expired',
      'ended',
      'unavailable',
    ]),
    ownerName: text().nullable(),
    createdAt: instant,
    expiresAt: instant,
    journey: schemas.SharedTripJourney.nullable(),
  }),
);
named(
  'DriverContact',
  obj({
    available: z.boolean(),
    name: text().nullable(),
    phone: text(32).nullable(),
    reason: z.enum(['not_assigned', 'not_available', 'journey_ended']).nullable(),
  }),
);
named('NotificationUnreadCount', obj({ unreadCount: count }));

named(
  'ManifestRider',
  obj({
    reservationId: id,
    displayName: text(),
    journeyConfirmed: z.boolean().optional(),
    avatarUrl: z.url().nullable(),
    status: schemas.Reservation.shape.status,
    pickupOccurrenceId: id,
    dropoffOccurrenceId: id,
  }),
);
named(
  'Manifest',
  obj({
    tripId: id,
    revision: id,
    generatedAt: instant,
    expiresAt: instant,
    complete: z.literal(true),
    riders: z.array(schemas.ManifestRider).max(500),
  }),
);
named(
  'BoardingInput',
  z.discriminatedUnion('kind', [
    obj({ kind: z.literal('qr'), token: text(4096) }),
    obj({ kind: z.literal('code'), code: z.string().regex(/^[A-Za-z2-9]{4}$/) }),
    obj({ kind: z.literal('photo'), reservationId: id }),
  ]),
);
named(
  'BoardingResult',
  obj({
    reservationId: id,
    status: z.enum(['boarded', 'no_show']),
    alreadyApplied: z.boolean(),
    chargedRides: z.int().min(0).max(1),
  }),
);
named(
  'TripSummary',
  obj({
    tripId: id,
    status: tripState,
    boarded: count,
    noShows: count,
    unseated: count,
    scanned: count,
    codeVerified: count,
    photoVerified: count,
  }),
);
named(
  'IncidentInput',
  obj({
    tripId: id.optional(),
    category: z.enum(['vehicle', 'collision', 'passenger_safety', 'route_blocked', 'other']),
    note: note.optional(),
    location: point.optional(),
  }),
);
named(
  'Incident',
  obj({
    id,
    tripId: id.nullable(),
    vehicleId: id.nullable(),
    category: schemas.IncidentInput.shape.category,
    note: note.nullable(),
    location: point.nullable(),
    status: z.enum(['open', 'acknowledged', 'resolved']),
    resolution: note.nullable(),
    redactedAt: instant.nullable(),
    createdAt: instant,
  }),
);
const supportPriority = z.enum(['normal', 'high', 'urgent']);
const supportCategory = z.enum(['account_booking', 'journey', 'payment', 'access', 'other']);
named(
  'SupportCaseInput',
  obj({
    personId: id,
    routeId: id.nullable().optional(),
    relatedCaseId: id.nullable().optional(),
    subject: text(160),
    category: supportCategory,
    priority: supportPriority,
    description: text(2000),
  }),
);
named(
  'SupportCaseEscalationInput',
  obj({ supervisorId: id, priority: supportPriority, reason: text(2000) }),
);
const handoffReason = text(2000).regex(/\S/);
named('SupportHandoffRequest', obj({ recipientId: id, reason: handoffReason }));
named(
  'SupportHandoffDecision',
  z.discriminatedUnion('decision', [
    obj({ handoffId: id, decision: z.literal('accept') }),
    obj({ handoffId: id, decision: z.literal('decline'), reason: handoffReason }),
  ]),
);
const callParticipant = z.enum(['rider', 'driver']);
const callOutcome = z.enum(['ended', 'no_answer', 'failed', 'cancelled']);
const callToken = z.string().regex(/^[a-f0-9]{64}$/);
const callSeconds = z.int().min(0).max(2147483647);
named(
  'SupportCallContact',
  obj({
    kind: z.enum(['rider', 'driver', 'liaison']),
    personId: id.nullable(),
    name: text().nullable(),
    phone: text(64).nullable(),
    source: z.enum(['verified_rider_phone', 'driver_directory']).nullable(),
    unavailableReason: z.enum(['not_linked', 'phone_unavailable']).nullable(),
    contactToken: callToken.nullable(),
  }),
);
named('SupportCallContacts', obj({ contacts: z.array(schemas.SupportCallContact).length(3) }));
const callInputFields = {
  participantKind: callParticipant,
  personId: id,
  contactToken: callToken,
  occurredAt: instant.nullable(),
};
named(
  'SupportCallInput',
  z.discriminatedUnion('outcome', [
    obj({
      ...callInputFields,
      outcome: z.literal('ended'),
      durationSeconds: callSeconds.nullable(),
    }),
    obj({
      ...callInputFields,
      outcome: z.enum(['no_answer', 'failed', 'cancelled']),
      durationSeconds: z.null().optional(),
    }),
  ]),
);
named(
  'SupportCall',
  obj({
    id,
    participantKind: callParticipant,
    personId: id,
    personName: text().nullable(),
    recordedById: id,
    recordedByName: text().nullable(),
    recordedAt: instant,
    occurredAt: instant.nullable(),
    durationSeconds: callSeconds.nullable(),
    outcome: callOutcome,
    source: z.literal('staff_report'),
  }),
);
const nextReply = z.enum(['participant', 'staff', 'none']);
named('SupportReplyInput', obj({ nextReply }));
named('SupportReviewInput', obj({ escalationId: id }));
const reopenReason = text(2000).regex(/\S/);
const reopenProposal = { reason: reopenReason, details: reopenReason.optional() };
named('SupportReopenInput', obj(reopenProposal));
named(
  'SupportReopenReviewInput',
  obj({ ...reopenProposal, reviewReason: reopenReason, supervisorId: id }),
);
named(
  'SupportReopenDecision',
  z.discriminatedUnion('decision', [
    obj({ reviewId: id, decision: z.literal('approve') }),
    obj({ reviewId: id, decision: z.literal('decline'), reason: reopenReason }),
  ]),
);
named(
  'SupportReopenReview',
  obj({
    id,
    status: z.enum(['pending', 'approved', 'declined']),
    requesterId: id,
    requesterName: text().nullable(),
    supervisorId: id,
    supervisorName: text().nullable(),
    recipientActive: z.boolean(),
    reason: reopenReason,
    details: reopenReason.nullable(),
    reviewReason: reopenReason,
    requestedAt: instant,
    decidedAt: instant.nullable(),
    decisionReason: reopenReason.nullable(),
  }),
);
named('SupportClosureInput', obj({ reason: text(2000) }));
named('SupportActionReceipt', obj({ id, editToken: text(128) }));
named('SupportSupervisor', obj({ id, name: text(200).nullable() }));
named(
  'SupportCase',
  obj({
    id,
    reference: text(40),
    subject: text(160),
    description: text(2000),
    category: supportCategory,
    priority: supportPriority,
    personId: id,
    personName: text(200).nullable(),
    personRole: z.enum(['commuter', 'driver']),
    routeId: id.nullable(),
    routeName: text().nullable(),
    ownerId: id.nullable(),
    ownerName: text().nullable(),
    ownerActive: z.boolean(),
    handoff: obj({
      id,
      requesterId: id,
      requesterName: text().nullable(),
      recipientId: id,
      recipientName: text().nullable(),
      recipientActive: z.boolean(),
      reason: text(2000),
      requestedAt: instant,
      status: z.enum(['pending', 'accepted', 'declined']),
      decidedAt: instant.nullable(),
      decisionReason: text(2000).nullable(),
    }).nullable(),
    createdAt: instant,
    closedAt: instant.nullable(),
    closureNote: text(2000).nullable(),
    reopenedAt: instant.nullable(),
    nextReply: nextReply.nullable().optional(),
    reopenRequiresReview: z.boolean().nullable(),
    reopenReview: schemas.SupportReopenReview.nullable(),
    editToken: text(128),
    escalation: obj({
      id,
      priority: supportPriority,
      supervisorId: id,
      supervisorName: text().nullable(),
      recipientActive: z.boolean(),
    }).nullable(),
  }),
);
named(
  'SupportCaseEvent',
  obj({
    id,
    action: z.enum([
      'created',
      'claimed',
      'escalated',
      'reviewed',
      'closed',
      'handoff_requested',
      'handoff_accepted',
      'handoff_declined',
      'call_recorded',
      'reply_participant',
      'reply_staff',
      'reply_none',
      'reopened',
      'reopen_review_requested',
      'reopen_review_declined',
    ]),
    reopenReviewId: id.nullable().optional(),
    reopenReviewReason: reopenReason.nullable().optional(),
    reopenDetails: reopenReason.nullable().optional(),
    previousClosure: obj({
      closedAt: instant,
      closureNote: text(2000).nullable(),
      ownerId: id.nullable(),
      ownerName: text().nullable(),
    })
      .nullable()
      .optional(),
    handoffId: id.nullable(),
    recipientId: id.nullable(),
    recipientName: text().nullable(),
    actorId: id,
    actorName: text().nullable(),
    occurredAt: instant,
    supervisorId: id.nullable(),
    supervisorName: text().nullable(),
    priority: supportPriority.nullable(),
    reason: text(2000).nullable(),
    superseded: z.boolean(),
  }),
);
named('IncidentDecision', obj({ status: z.enum(['acknowledged', 'resolved']), resolution: note }));
named(
  'WorkRequestInput',
  z.discriminatedUnion('kind', [
    obj({
      kind: z.literal('route_change'),
      routeId: id,
      fromDate: date.optional(),
      note: note.optional(),
    }),
    obj({ kind: z.literal('leave'), fromDate: date, toDate: date, note: note.optional() }),
  ]),
);
named(
  'WorkRequest',
  obj({
    id,
    request: schemas.WorkRequestInput,
    status: z.enum(['pending', 'approved', 'declined', 'withdrawn']),
    decisionNote: note.nullable(),
    ...audit,
  }),
);
named('WorkDecision', obj({ status: z.enum(['approved', 'declined']), decisionNote: note }));
// Where operations emails sign-in instructions. Not a verified identity and
// never used to sign in or recover an account.
const driverEmail = z.email().max(320);
const availabilityWindow = obj({ from: instant, until: instant });
named(
  'DriverInput',
  obj({
    name: text(),
    phone: text().optional(),
    email: driverEmail.optional(),
    licenseNumber: text().optional(),
    fleetOperatorId: z.uuid().optional(),
    availability: availabilityWindow.optional(),
    userId: id.optional(),
  }),
);
named(
  'Driver',
  obj({
    id,
    name: text(),
    phone: text().nullable(),
    email: driverEmail.nullable(),
    licenseNumber: text().nullable(),
    fleetOperator: obj({ id, name: text() }).nullable().optional(),
    availability: availabilityWindow.nullable().optional(),
    availableNow: z.boolean().nullable().optional(),
    userId: id.nullable(),
    archived: z.boolean(),
    credential: obj({
      driverCode: text(32),
      status: z.enum(['active', 'suspended']),
      mustChangePin: z.boolean(),
      temporaryPinExpiresAt: instant.nullable(),
      lockedUntil: instant.nullable(),
    }).nullable(),
    // The latest sign-in email for this driver. queued is not sent and
    // provider_accepted is not delivered; nothing here confirms delivery.
    credentialEmail: obj({
      purpose: z.enum(['onboarding', 'pin_reset']),
      state: z.enum(['queued', 'provider_accepted', 'cancelled', 'failed', 'unknown']),
      failureCode: text(100).nullable(),
      queuedAt: instant,
    }).nullable(),
    credentialSms: obj({
      purpose: z.enum(['onboarding', 'pin_reset']),
      state: z.enum(['queued', 'sending', 'provider_accepted', 'cancelled', 'failed', 'unknown']),
      failureCode: text(100).nullable(),
      queuedAt: instant,
    })
      .nullable()
      .optional(),
    editToken: text(128),
    ...audit,
  }),
);
named(
  'DriverEdit',
  obj({
    name: text().optional(),
    phone: text().nullable().optional(),
    email: driverEmail.nullable().optional(),
    licenseNumber: text().nullable().optional(),
    fleetOperatorId: z.uuid().nullable().optional(),
    availability: availabilityWindow.nullable().optional(),
    userId: id.nullable().optional(),
    archived: z.boolean().optional(),
  }),
);
named(
  'VehicleInput',
  obj({
    plate: text(32),
    label: text().nullable(),
    make: text().nullable(),
    colour: text().nullable(),
    capacity: z.int().min(1).max(500),
  }),
);
// Route and Stop expose editToken because their single-resource GETs are
// deferred and a collection ETag cannot supply a per-row If-Match value.
// getOpsVehicle is deferred for the same reason, so Vehicle needs it too:
// without it an ops client can only edit a bus it just created.
named(
  'Vehicle',
  schemas.VehicleInput.extend({ id, archived: z.boolean(), editToken: text(128), ...audit }),
);
named(
  'VehicleEdit',
  obj({
    plate: text(32).optional(),
    label: text().nullable().optional(),
    make: text().nullable().optional(),
    colour: text().nullable().optional(),
    capacity: z.int().min(1).max(500).optional(),
    archived: z.boolean().optional(),
  }),
);
named('RoleEdit', obj({ role, reason: note }));
// Preserve existing ops-generated codes when omitted; an explicit code is optional.
named(
  'CredentialIssue',
  obj({
    code: text(32).optional(),
    emailInstructions: z.boolean().optional(),
    smsInstructions: z.boolean().optional(),
  }),
);
named(
  'PinResetInput',
  obj({
    reason: note,
    emailInstructions: z.boolean().optional(),
    smsInstructions: z.boolean().optional(),
  }),
);
named(
  'CredentialSecret',
  obj({
    code: text(32),
    pin: z.string().regex(/^\d{6}$/),
    temporaryPinExpiresAt: instant,
    // Present when email was requested: the message is queued, not yet sent.
    email: obj({ id, to: driverEmail, state: z.enum(['queued']) }).nullable(),
    sms: obj({ id, to: z.string().regex(/^\+233[25]\d{8}$/), state: z.enum(['queued']) })
      .nullable()
      .optional(),
  }),
);
named('CredentialAction', obj({ action: z.enum(['suspend', 'activate', 'unlock']), reason: note }));
named(
  'FareInput',
  obj({
    amount: money,
    effectiveFrom: instant,
    // Why this price: every fare change is recorded with its reason.
    note,
    patternVersionId: id.optional(),
    pickupOccurrenceId: id.optional(),
    dropoffOccurrenceId: id.optional(),
  }),
);
named(
  'Fare',
  schemas.FareInput.extend({
    // Fares published before reasons were required have none.
    note: note.optional(),
    id,
    routeId: id,
    effectiveTo: instant.nullable(),
    journey: obj({ pickup: text(), dropoff: text(), direction }).optional(),
  }),
);
named(
  'PlanPricing',
  obj({
    plan: availablePlan,
    ridesPerPeriod: z.int().positive(),
    priceMultiplierBp: z.int().positive(),
    takeRateBp: z.int().min(0).max(10000),
    creditPerRide: money,
    editToken: text(128),
    version,
  }),
);
named(
  'PricingEdit',
  obj({
    ridesPerPeriod: z.int().positive().optional(),
    priceMultiplierBp: z.int().positive().optional(),
    takeRateBp: z.int().min(0).max(10000).optional(),
    creditPerRide: money.optional(),
    reason: note,
  }),
);
named(
  'MinimumVersion',
  obj({
    app: z.enum(['commuter', 'driver']),
    platform: z.enum(['ios', 'android']),
    minSupportedBuild: count,
    apiMajor: z.literal(1),
    storeUrl: z.url(),
    version,
    editToken: text(128),
  }),
);
named(
  'MinimumVersionEdit',
  obj({ minSupportedBuild: count, apiMajor: z.literal(1), storeUrl: z.url(), reason: note }),
);
named(
  'PaymentReview',
  obj({
    id,
    kind: z.enum(['refund', 'dispute', 'manual_review']),
    editToken: text(128),
    purchaseId: id,
    status: text(50),
    amount: money,
    reason: text().nullable(),
    updatedAt: instant,
  }),
);
named('ReviewDecision', obj({ decision: z.enum(['resolved', 'waived']), reason: note }));
named('RestrictionInput', obj({ reason: note, reviewAt: instant }));
named(
  'Restriction',
  obj({
    id,
    userId: id,
    reason: note,
    reviewAt: instant,
    active: z.boolean(),
    editToken: text(128),
    ...audit,
  }),
);
named(
  'TraceHoldInput',
  obj({
    incidentId: id,
    tripId: id,
    receivedFrom: instant,
    receivedTo: instant,
    reason: note,
    reviewAt: instant,
  }),
);
// Release requires If-Match and there is no single-hold GET, so the list and
// the create response are the only places a client can learn the token.
named(
  'TraceHold',
  schemas.TraceHoldInput.extend({
    id,
    state: z.enum(['active', 'released']),
    editToken: text(128),
    ...audit,
  }),
);
named('MaintenanceInput', obj({ limit: z.int().min(1).max(100).default(100) }));
named(
  'TripGenerationInput',
  obj({ serviceDate: date, routeId: id.optional(), limit: z.int().min(1).max(100).default(100) }),
);
named(
  'ServiceDayInput',
  obj({
    travelDate: date,
    direction,
    limit: z.int().min(1).max(100).default(100),
    routeId: id.optional(),
  }),
);
named(
  'MaintenanceResult',
  obj({
    considered: count,
    succeeded: count,
    blocked: count,
    failed: count,
    failures: z.array(obj({ resourceId: id, reason: text(100) })).max(100),
  }),
);
named(
  'PaymentMaintenanceResult',
  obj({
    inbox: schemas.MaintenanceResult,
    reconciliation: schemas.MaintenanceResult,
    periods: schemas.MaintenanceResult,
  }),
);
named('WebhookAck', obj({ received: z.literal(true) }));
// decideIncident requires If-Match and getOpsIncident is not offered, so the
// ops row carries its own edit token: a collection ETag cannot supply a
// per-row precondition value.
named(
  'OpsIncident',
  schemas.Incident.extend({
    driverId: id.nullable(),
    driverName: text().nullable(),
    handledBy: id.nullable(),
    handledAt: instant.nullable(),
    version,
    editToken: text(128),
  }),
);
named(
  'OpsCommuteRequest',
  schemas.CommuteRequest.extend({
    riderId: id,
    riderName: text().nullable(),
    routeName: text().nullable(),
    slotId: id.nullable(),
    decidedBy: id.nullable(),
    editToken: text(128),
  }),
);
// The decide operations require If-Match and the single-resource reads are
// deferred, so the ops rows must carry their own edit token: a collection
// ETag cannot supply a per-row precondition value.
named(
  'OpsWorkRequest',
  schemas.WorkRequest.extend({
    driverId: id,
    driverName: text().nullable(),
    decidedBy: id.nullable(),
    editToken: text(128),
  }),
);
named(
  'OpsPurchase',
  schemas.Purchase.extend({
    riderId: id,
    riderName: text().nullable(),
    attempts: z.array(
      obj({
        id,
        providerReference: text(),
        providerTransactionId: text().nullable(),
        environment: z.enum(['test', 'live']),
        status: z.enum(['pending', 'successful', 'failed', 'unknown']),
        receivedAmount: money.nullable(),
      }),
    ),
  }),
);

const comparisonKind = z.enum(['charge', 'refund']);
const comparisonDecision = z.enum(['matched', 'flagged']);
named(
  'PaymentComparison',
  obj({
    id,
    kind: comparisonKind,
    purchaseId: id,
    riderId: id,
    riderName: text().nullable(),
    recordedAmount: money.nullable(),
    providerAmount: money.nullable(),
    differenceMinor: z.int().nullable(),
    paymentReference: text(),
    providerReference: text().nullable(),
    paymentStatus: text(),
    environment: z.enum(['test', 'live']),
    status: z.enum(['open', 'matched', 'flagged']),
    reason: text(500).nullable(),
    createdAt: instant,
    editToken: text(128),
  }),
);
named(
  'ComparisonDecision',
  obj({ kind: comparisonKind, decision: comparisonDecision, reason: text(500) }),
);
named('ComparisonReceipt', schemas.ComparisonDecision.extend({ id }));
// One row of the ops purchase list: what the table shows and nothing it does
// not. Attempt history, offer terms and checkout links are per purchase, so
// they stay on getOpsPurchase instead of riding along with up to 200 rows.
named(
  'OpsPurchaseRow',
  schemas.Purchase.omit({ offerTerms: true, checkout: true, billingPeriodId: true }).extend({
    riderId: id,
    riderName: text().nullable(),
    ledgerStatus: z.enum(['settled', 'pending', 'refunded']).nullable().optional(),
  }),
);

// The live board (ops-console.md 4.1). One request, one snapshot: the console
// must not list trips and then fan out per trip for positions and reservations,
// or the screen slows with every bus and the numbers disagree with each other
// mid-render.
//
// This returns the window's runs and nothing else. The four stat tiles are sums
// over `trips`, so the console computes them and they cannot contradict the
// table underneath them. Sending a separate tiles object would mean a contract
// change, and three review gates, every time a screen gains a tile. The screens
// are still being designed; the facts they are drawn from are not.
//
// What cannot be derived client-side is here: staleness needs one clock and one
// threshold, and two surfaces deciding it separately would disagree.
named(
  'OpsRider',
  obj({
    id,
    displayName: text(),
    phone: text().nullable(),
    email: z.email().nullable(),
    role,
    // What the rider can do today, not a raw lifecycle: a paused rider still
    // holds a current period, and a lapsed one has a membership but no period.
    status: z.enum(['active', 'paused', 'lapsed', 'none']),
    plan: plan.nullable(),
    routeName: text().nullable(),
    // Rides left in the current period. Null with no current period, which
    // is different from a period with none left.
    ridesLeft: count.nullable(),
    availableCredit: money,
    membershipId: id.optional(),
    membershipEndedAt: instant.optional(),
    joinedAt: instant,
    // Role changes require If-Match; the list is the screen's only source of
    // the per-user token, so do not make the client reconstruct it.
    editToken: text(128),
  }),
);
named(
  'OpsRiderDetail',
  obj({
    rider: schemas.OpsRider,
    membership: obj({
      id,
      lifecycle: z.enum(['open', 'ended']),
      endedAt: instant.nullable().optional(),
      periodId: id.nullable(),
      periodPurchaseId: id.nullable().optional(),
      startsAt: instant.nullable(),
      endsAt: instant.nullable(),
    }).nullable(),
    restrictions: z.array(schemas.Restriction),
    reservations: z.array(
      obj({
        id,
        serviceDate: date,
        direction,
        status: text(50),
        routeName: text().nullable(),
        scheduledAt: instant.nullable(),
      }),
    ),
    purchases: z.array(obj({ id, plan, state: text(50), cashDue: money, createdAt: instant })),
  }),
);
const conversationPerson = obj({ id, displayName: text() });
named(
  'OpsConversation',
  obj({
    id,
    subject: text().nullable(),
    members: z.array(conversationPerson),
    lastText: text(4000),
    updatedAt: instant,
    unread: z.number().int().nonnegative(),
  }),
);
named('OpsMessage', obj({ id, author: conversationPerson, text: text(4000), createdAt: instant }));
named(
  'StartOpsConversation',
  obj({ recipients: z.array(id).min(1).max(20), subject: text(120).optional(), text: text(4000) }),
);
named('SendOpsMessage', obj({ text: text(4000) }));
named('ReadOpsMessages', obj({ throughMessageId: id }));
named('OpsConversationReceipt', obj({ conversationId: id, messageId: id }));
named(
  'OpsOperator',
  obj({
    id,
    displayName: text(),
    email: z.email().nullable(),
    passkeyCount: count,
    activeSessions: count,
    lastPasskeyUsedAt: instant.nullable(),
    joinedAt: instant,
    editToken: text(128),
  }),
);
named(
  'OpsDelivery',
  obj({
    id,
    channel: z.enum(['email', 'push']),
    kind: text(100),
    userId: id,
    state: text(50),
    attempts: count,
    providerId: text(512).nullable(),
    failureCode: text(100).nullable(),
    createdAt: instant,
  }),
);
named(
  'OpsAccountErasure',
  obj({
    userId: id,
    erasedAt: instant,
    sessionsRevoked: count,
    devicesRevoked: count,
    identitiesScrubbed: count,
    trackedTasks: count,
    trackedDone: count,
    trackedCancelled: count,
    trackedPending: count,
    trackedUnavailable: count,
    trackedCleanupState: z.enum(['pending', 'retry_needed', 'tracked_complete']),
  }),
);
named(
  'OpsAuditEvent',
  obj({
    id,
    area: z.enum([
      'catalog',
      'trip',
      'schedule',
      'fleet',
      'support',
      'driver',
      'membership',
      'standby',
      'communications',
      'boarding',
      'pricing',
      'configuration',
      'security',
      'payments',
      'gps',
      'maintenance',
    ]),
    action: text(100),
    actorId: id,
    actorName: text(),
    targetId: text(200),
    reason: note.nullable(),
    occurredAt: instant,
  }),
);
named(
  'OpsSystemHealth',
  obj({
    generatedAt: instant,
    schedulerEnabled: z.boolean(),
    groups: z.array(
      obj({
        name: z.enum([
          'push',
          'messages',
          'report-schedules',
          'payments',
          'privacy',
          'timetable',
          'no-shows-catch-up',
          'defaults',
          'nightly',
          'asks',
          'no-shows',
        ]),
        state: z.enum(['disabled', 'waiting', 'running', 'healthy', 'overdue', 'failed']),
        lastStartedAt: instant.nullable(),
        lastSucceededAt: instant.nullable(),
        lastFailedAt: instant.nullable(),
        nextWindowAt: instant.nullable(),
      }),
    ),
    queues: z.array(
      obj({
        name: z.enum(['email', 'push', 'driver_sms', 'payment_events']),
        pending: count,
        failed: count,
        unknown: count,
        oldestPendingAt: instant.nullable(),
      }),
    ),
  }),
);
named(
  'OpsReliefReview',
  obj({
    tripId: id,
    vehicleId: id.nullable(),
    checkedAt: instant,
    currentVehicleOwner: text().nullable().optional(),
    proposedVehicleOwner: text().nullable().optional(),
    total: count,
    candidates: z.array(
      obj({
        driverId: id,
        name: text(),
        passed: count,
        total: count,
        percent: z.int().min(0).max(100),
        status: z.enum(['matched', 'needs_confirmation', 'unavailable']),
        checks: z.array(
          obj({
            key: z.enum([
              'driverCredentials',
              'confirmedWindow',
              'leaveClear',
              'driverSchedule',
              'vehicleSeats',
              'vehicleSchedule',
            ]),
            state: z.enum(['met', 'failed', 'unknown']),
          }),
        ),
      }),
    ),
  }),
);
const fleetContact = named(
  'OpsFleetContact',
  obj({
    id,
    name: text(),
    fleetDesk: text().nullable(),
    phone: text(64).nullable(),
    email: text(254).nullable(),
  }),
);
named('FleetMember', obj({ accountId: id, displayName: text().nullable(), grantedAt: instant }));
named('FleetMemberDecision', obj({ accountId: id, decision: z.enum(['grant', 'revoke']) }));
named('FleetMemberStatus', obj({ accountId: id, companyId: id, granted: z.boolean() }));
named(
  'OperatorFleetSummary',
  obj({ id, name: text(), ownedVehicles: count, operatedRoutes: count, activeTrips: count }),
);
named(
  'OperatorFleetAsset',
  obj({
    id,
    name: text(),
    label: text().nullable(),
    seats: count.nullable(),
    publishedDirections: z
      .array(
        obj({
          direction,
          stops: z.array(obj({ name: text(), location: point })),
        }),
      )
      .optional(),
    running: z.boolean(),
    nextDeparture: instant.nullable(),
  }),
);
named(
  'OpsPartnerWindow',
  obj({
    routeId: id,
    routeVersion: z.int().positive(),
    companyId: id.nullable(),
    companyName: text().nullable(),
    trip: obj({
      id,
      driverId: id.nullable(),
      vehicleId: id.nullable(),
      plate: text().nullable(),
      startsAt: instant,
      endsAt: instant.nullable(),
      editToken: text(128),
    }).nullable(),
  }),
);
named(
  'OpsPartnerVehicle',
  obj({
    id,
    plate: text(),
    label: text().nullable(),
    capacity: count,
    companyId: id,
    companyName: text(),
    readiness: z.enum(['ready', 'capacity', 'conflict', 'unknown', 'closed']),
  }),
);
named('OpsRoutePartner', obj({ routeId: id, operator: fleetContact.nullable() }));
named(
  'OpsFleetCompany',
  obj({
    operator: fleetContact,
    region: text().nullable(),
    recordedVehicles: count,
    operatingPool: text().nullable(),
    depot: text().nullable(),
    recordResponsibility: text(500).nullable(),
    editToken: text(128),
  }),
);

named(
  'FleetCompanyEdit',
  obj({
    name: text().optional(),
    region: text().nullable().optional(),
    operatingPool: text().nullable().optional(),
    depot: text().nullable().optional(),
    recordResponsibility: text(500).nullable().optional(),
    fleetDesk: text().nullable().optional(),
    phone: text(64).nullable().optional(),
    email: z.email().max(254).nullable().optional(),
  }),
);
named(
  'FleetCompanyListing',
  obj({ id, name: text(), region: text().nullable(), recordedVehicles: count }),
);
named('CompanyOwnedVehicle', obj({ id, plate: text(), label: text().nullable(), capacity: count }));

named(
  'OpsRouteServiceDay',
  obj({
    date,
    toleranceMinutes: count,
    routes: z.array(
      obj({
        routeId: id,
        stopIds: z.array(id),
        completed: count,
        measuredArrivals: count,
        onTimeArrivals: count,
      }),
    ),
  }),
);
const accessPerson = obj({ id: z.uuid(), name: z.string().nullable() });
const accessScope = z.enum(['export_payment_summaries', 'edit_route_drafts', 'publish_routes']);
const accessRequestKind = z.enum(['request', 'renewal']);
const accessReasons = z.enum([
  'job_responsibility',
  'temporary_cover',
  'scheduled_renewal',
  'unnecessary_access',
  'insufficient_justification',
  'duplicate_request',
]);
named(
  'OpsAccessOptions',
  obj({
    scope: accessScope,
    routePermissions: z.array(
      obj({
        scope: z.enum(['edit_route_drafts', 'publish_routes']),
        currentAccess: z.enum(['none', 'granted']),
        grantId: z.uuid().nullable(),
        expiresAt: instant.nullable(),
      }),
    ),
    visiblePendingCount: count,
    reviewers: z.array(accessPerson),
    currentAccess: z.enum(['none', 'granted', 'superadmin']),
    grantId: z.uuid().nullable(),
    expiresAt: instant.nullable(),
  }),
);
named(
  'OpsAccessReviewInput',
  obj({
    kind: accessRequestKind,
    scope: accessScope,
    reviewerId: z.uuid(),
    reason: text(2000),
    expiresAt: instant.nullable(),
    priorGrantId: z.uuid().nullable(),
  }),
);
named(
  'OpsAccessDecisionInput',
  obj({
    decision: z.enum(['approve', 'decline']),
    reason: accessReasons,
    note: text(2000).optional(),
  }),
);
named(
  'OpsAccessReview',
  obj({
    id: z.uuid(),
    kind: accessRequestKind,
    scope: accessScope,
    requester: accessPerson,
    reviewer: accessPerson,
    effectiveAccess: z.enum(['superadmin', 'granted', 'none']),
    effectiveExpiresAt: instant.nullable(),
    requestReason: text(2000),
    createdAt: instant,
    requestedExpiresAt: instant.nullable(),
    priorGrantId: z.uuid().nullable(),
    priorExpiresAt: instant.nullable(),
    state: z.enum(['pending', 'approved', 'declined']),
    canDecide: z.boolean(),
    decision: obj({
      by: accessPerson,
      at: instant,
      reason: accessReasons,
      note: text(2000).nullable(),
      grantId: z.uuid().nullable(),
    }).nullable(),
  }),
);
named('OpsPaymentSummaryExport', obj({ fromDate: date, toDate: date, csv: text(4096) }));
const scheduledReportFields = {
  name: text(100),
  report: z.literal('network_performance'),
  format: z.literal('csv'),
  frequency: z.enum(['daily', 'weekly', 'monthly']),
  localTime: time,
  timezone: z.literal('Africa/Accra'),
};
const reportRecipient = named(
  'OpsReportRecipient',
  obj({ id: z.uuid(), name: z.string().nullable() }),
);
named(
  'OpsReportScheduleInput',
  obj({ ...scheduledReportFields, recipientIds: z.array(z.uuid()).min(1).max(100) }),
);
named(
  'OpsReportSchedule',
  obj({
    id: z.uuid(),
    ...scheduledReportFields,
    createdAt: instant,
    nextRunAt: instant,
    recipients: z.array(reportRecipient),
  }),
);
named(
  'OpsReportRunFile',
  obj({
    runId: z.uuid(),
    fromDate: date,
    toDate: date,
    csv: text(2048),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
);
const reportRun = named(
  'OpsReportRun',
  obj({
    id: z.uuid(),
    dueAt: instant,
    status: z.enum(['queued', 'no_eligible_recipients', 'owner_ineligible']),
    recipientCount: count,
    deliveredCount: count.nullable(),
    mailServerConfirmedCount: count.nullable().optional(),
    fileAvailable: z.boolean().optional(),
    filePeriod: obj({ fromDate: date, toDate: date }).nullable().optional(),
  }),
);
const historyRun = named(
  'OpsReportHistoryRun',
  reportRun.extend({
    scheduleId: z.uuid(),
    scheduleName: text(100),
    deliverySummary: obj({
      recordedRecipientCount: count,
      unavailableRecipientCount: count,
      queuedCount: count,
      retryingCount: count,
      acceptedCount: count,
      failedCount: count,
      cancelledCount: count,
      unknownCount: count,
    }),
    generatedAt: instant.nullable(),
  }),
);
const reportAttemptStatus = z.enum([
  'queued',
  'retrying',
  'accepted',
  'failed',
  'cancelled',
  'unknown',
]);
const reportRetryInput = named(
  'OpsReportRetryInput',
  obj({ recipientId: z.uuid(), previousAttemptId: z.uuid() }),
);
named('OpsReportRetryBatchInput', obj({ recipients: z.array(reportRetryInput).min(1).max(100) }));
named(
  'OpsReportRunDetail',
  historyRun.extend({
    recipients: z.array(
      obj({
        id: z.uuid(),
        name: z.string().nullable(),
        currentEligibility: z.enum(['eligible', 'ineligible', 'unavailable']),
        deliveryStatus: z.union([z.literal('unavailable'), reportAttemptStatus]),
        mailServerAcceptedAt: instant.nullable().optional(),
        attempts: z.array(
          obj({
            id: z.uuid(),
            status: reportAttemptStatus,
            queuedAt: instant,
            firstAttemptAt: instant.nullable(),
            transportAttempts: count,
            reason: z.string().nullable(),
            providerAcceptanceId: z.string().nullable(),
            mailServerAcceptedAt: instant.nullable().optional(),
          }),
        ),
        retryAvailable: z.boolean(),
      }),
    ),
  }),
);

named(
  'OpsReportSummary',
  obj({
    generatedAt: instant,
    fromDate: date,
    toDate: date,
    riders: obj({ total: count, active: count, paused: count, restricted: count }),
    trips: obj({
      occupiedSeats: count.optional(),
      availableSeats: count.optional(),
      measuredDepartures: count.optional(),
      measuredArrivals: count.optional(),
      onTimeArrivals: count.optional(),
      arrivalToleranceMinutes: count.optional(),
      total: count,
      completed: count,
      cancelled: count,
      boarded: count,
      noShows: count,
    }),
    payments: obj({ collected: money, refunded: money, openReviews: count }),
    delivery: obj({ pending: count, failed: count }),
  }),
);
named(
  'OpsRiderSummary',
  obj({
    generatedAt: instant,
    enabledAccounts: count.optional(),
    waitingRiders: count.optional(),
    active: count,
    paused: count,
    lapsed: count,
    weekly: count,
    biweekly: count,
    monthly: count,
    annual: count,
    // Money riders can still spend, net of credit already held for checkout.
    creditOutstanding: money,
    // Across riders with a current period, boardings and no-shows only.
    // Null when nobody has a current period, rather than a misleading zero.
    averageRidesUsed: z.number().min(0).nullable(),
  }),
);
named(
  'OpsOverview',
  obj({
    generatedAt: instant,
    // Echoed back so a late response cannot be read as the other window.
    window: z.enum(['morning', 'evening']),
    // Echoed for the same reason: a board left open past midnight must not
    // show yesterday's numbers under today's heading.
    serviceDate: date,
    staleFixAfterSeconds: count,
    // Summed from the same rows as the trips below, so a tile cannot disagree
    // with the table under it.
    tiles: obj({
      trips: count,
      inProgress: count,
      completed: count,
      cancelled: count,
      // Seats across runs that are not cancelled and have a bus.
      seatCapacity: count,
      seatsConfirmed: count,
      boarded: count,
      noShows: count,
      // Still marked reserved on a run that has finished: nobody decided
      // whether that rider boarded. The morning review works from this.
      awaitingResolution: count,
      staleGps: count,
      unassigned: count,
    }),
    trips: z.array(
      obj({
        tripId: id,
        scheduledAt: instant,
        status: z.enum(['scheduled', 'active', 'completed', 'cancelled']),
        patternId: id,
        patternVersionId: id,
        routeName: text().nullable(),
        driverId: id.nullable(),
        driverName: text().nullable(),
        // No phone here on purpose. Call driver needs a dialable number, and
        // the console already holds one from GET /v1/ops/drivers, which it
        // loads for the assignment pickers. Repeating it in a response polled
        // every ten seconds puts the number on the wire 360 times an hour to
        // save a join the console is already able to make.
        vehicleId: id.nullable(),
        vehicleLabel: text().nullable(),
        // The label is optional and the plate is not, so this is what actually
        // identifies the bus to a dispatcher reading the board.
        vehiclePlate: text().nullable(),
        // The seat ceiling reservations are checked against, rendered "12 / 18".
        capacity: count.nullable(),
        confirmed: count,
        boarded: count,
        noShow: count,
        // Confirmed and not yet boarded or marked absent.
        reserved: count,
        lastFixAt: instant.nullable(),
        // Null when there is no fix at all, which the board shows as NO FIX
        // rather than as an age of zero.
        fixAgeSeconds: count.nullable(),
        // For the live-vehicle map. Null before the first fix.
        lastPosition: point.nullable(),
        badge: z.enum(['on_time', 'stale_gps', 'unassigned']),
      }),
    ),
  }),
);

// What a signed-in driver can read about themselves. The driver record reaches
// the app once, inside the sign-in response, and a session outlives that by
// weeks: without this the app cannot show a licence, a driver code, or that a
// credential was suspended, and cannot recover any of it without signing out.
// Deliberately narrower than the ops view of the same driver: no archived_at,
// no linked user id, no failed-attempt count.
named(
  'DriverSelf',
  obj({
    id: id,
    name: text(),
    phone: text(32).nullable(),
    licenseNumber: text(64).nullable(),
    // The code read down a phone line to identify the driver, and whether the
    // PIN they hold still works. A locked credential is why the app is
    // refusing them, so the app has to be able to say so.
    credential: obj({
      driverCode: text(32),
      status: z.enum(['active', 'suspended', 'revoked']),
      mustChangePin: z.boolean(),
      temporaryPinExpiresAt: instant.nullable(),
      lockedUntil: instant.nullable(),
    }).nullable(),
  }),
);

export const operations = [];
const op = (method, path, operationId, response, options = {}) => {
  const access =
    options.access ??
    (path.startsWith('/v1/ops/')
      ? 'ops'
      : path.startsWith('/v1/driver/')
        ? 'driver_assigned_or_own'
        : path.startsWith('/v1/me/')
          ? 'self'
          : 'public');
  operations.push({ method, path, operationId, response, access, ...options });
};
const get = (path, name, response, options) => op('get', path, name, response, options);
const post = (path, name, input, response, options) =>
  op('post', path, name, response, { input, ...options });
const edit = (method, path, name, input, response, options) =>
  op(method, path, name, response, { input, etag: true, ...options });
const del = (path, name, options) => op('delete', path, name, null, { status: 204, ...options });
const list = (path, name, response, options) =>
  get(path, name, response, { list: true, ...options });
get('/', 'getRoot', 'Root', { stable: true });
get('/healthz', 'getHealth', 'Health', { stable: true });
get('/readyz', 'getReadiness', 'Health', { stable: true });
get('/version', 'getBuild', 'Build', { stable: true });
get('/bootstrap', 'getBootstrap', 'Bootstrap', { stable: true });
post('/v1/auth/ops/google', 'signInOpsGoogle', 'OpsGoogleSignIn', 'Tokens', {
  retry: 'credential',
  sensitive: true,
});
list('/v1/ops/team', 'listOpsTeam', 'OpsTeamEntry');
post(
  '/v1/ops/team/invitations',
  'inviteOperator',
  'OperatorInvitationInput',
  'OperatorCommandResult',
  { status: 200, sensitive: true },
);
post(
  '/v1/ops/team/invitations/{id}/resend',
  'resendOperatorInvitation',
  'ReasonInput',
  'OperatorCommandResult',
  { status: 200, sensitive: true },
);
post(
  '/v1/ops/team/invitations/{id}/cancel',
  'cancelOperatorInvitation',
  'ReasonInput',
  'OperatorCommandResult',
  { status: 200 },
);
post(
  '/v1/ops/team/members/{id}/access',
  'updateOperatorAccess',
  'OperatorAccessInput',
  'OperatorCommandResult',
  { status: 200 },
);
for (const provider of ['google', 'apple', 'driver'])
  post(
    `/v1/auth/${provider}`,
    `signIn${provider[0].toUpperCase() + provider.slice(1)}`,
    `${provider[0].toUpperCase() + provider.slice(1)}SignIn`,
    provider === 'driver' ? 'DriverTokens' : 'Tokens',
    { retry: 'credential', sensitive: true },
  );
post('/v1/auth/email/signup', 'requestEmailSignup', 'EmailSignup', 'EmailAccessMessage', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/email/login', 'signInEmail', 'EmailSignIn', 'Tokens', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/email/reset', 'requestPasswordReset', 'EmailAddress', 'EmailAccessMessage', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/email/complete', 'completeEmailAccess', 'EmailAccessComplete', null, {
  status: 204,
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/email/verify', 'confirmContactEmail', 'ContactEmailVerify', null, {
  status: 204,
  retry: 'credential',
  sensitive: true,
});
get('/v1/me/email-access', 'getEmailAccess', 'EmailAccessStatus', { access: 'self' });
post('/v1/me/email-access/verify', 'resendContactEmail', null, 'EmailAccessMessage', {
  access: 'self',
  retry: 'credential',
  sensitive: true,
});
post('/v1/me/email-access/link', 'startEmailLink', 'EmailAddress', 'EmailAccessMessage', {
  access: 'self',
  retry: 'credential',
  sensitive: true,
});
post('/v1/me/email-access/complete', 'finishEmailLink', 'EmailAccessComplete', null, {
  access: 'self',
  status: 204,
  retry: 'credential',
  sensitive: true,
});
post('/v1/me/password', 'changePassword', 'PasswordChange', null, {
  access: 'self',
  status: 204,
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/phone/request', 'requestPhoneSignIn', 'PhoneSignInRequest', 'PhoneChallenge', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/phone/verify', 'verifyPhoneSignIn', 'PhoneSignInVerify', 'Tokens', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/phone/password', 'signInPhonePassword', 'PhonePasswordSignIn', 'Tokens', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/phone/reset', 'resetPhonePassword', 'PhonePasswordReset', null, {
  status: 204,
  retry: 'credential',
  sensitive: true,
});
post('/v1/me/phone-registration', 'completePhoneRegistration', 'PhoneRegistration', null, {
  access: 'self',
  status: 204,
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/refresh', 'refreshSession', 'RefreshInput', 'Tokens', {
  retry: 'credential',
  sensitive: true,
});
post('/v1/auth/logout', 'logoutSession', 'RefreshInput', null, {
  status: 204,
  retry: 'credential',
  sensitive: true,
});
// A phishing-resistant passkey check for operations accounts. These answer an
// admin whose session is not yet elevated; every other operation refuses one.
get('/v1/auth/passkeys', 'getPasskeyStatus', 'PasskeyStatus', { access: 'self' });
post(
  '/v1/auth/passkeys/registration/options',
  'startPasskeyRegistration',
  null,
  'PasskeyRegistrationOptions',
  {
    access: 'self',
    retry: 'credential',
    sensitive: true,
  },
);
post(
  '/v1/auth/passkeys/registration/verification',
  'finishPasskeyRegistration',
  'PasskeyRegistrationResponse',
  null,
  {
    access: 'self',
    status: 204,
    retry: 'credential',
    sensitive: true,
  },
);
post(
  '/v1/auth/passkeys/authentication/options',
  'startPasskeyAuthentication',
  null,
  'PasskeyAuthenticationOptions',
  {
    access: 'self',
    retry: 'credential',
    sensitive: true,
  },
);
post(
  '/v1/auth/passkeys/authentication/verification',
  'finishPasskeyAuthentication',
  'PasskeyAuthenticationResponse',
  null,
  {
    access: 'self',
    status: 204,
    retry: 'credential',
    sensitive: true,
  },
);
post('/v1/ops/users/{id}/passkeys/reset', 'resetOperatorPasskeys', 'ReasonInput', null, {
  status: 204,
  retry: 'credential',
  sensitive: true,
});
get('/v1/driver/me', 'getDriverSelf', 'DriverSelf', { access: 'driver_own' });
post('/v1/auth/driver/pin', 'changeDriverPin', 'PinChange', null, {
  access: 'driver_own',
  status: 204,
  sensitive: true,
});
get('/v1/me', 'getAccount', 'Account', { access: 'self' });
get('/v1/me/terms', 'getTermsStatus', 'TermsStatus', { access: 'self' });
post('/v1/me/terms', 'acceptTerms', 'TermsAcceptance', 'TermsStatus', {
  access: 'self',
  status: 200,
  retry: 'idempotent_state',
});
get('/v1/me/verification', 'getVerification', 'VerificationStatus', { access: 'rider_own' });
post(
  '/v1/me/phone-verification/start',
  'startPhoneVerification',
  'PhoneVerificationStart',
  'PhoneChallenge',
  {
    access: 'rider_own',
    retry: 'credential',
    sensitive: true,
  },
);
post(
  '/v1/me/phone-verification/confirm',
  'confirmPhoneVerification',
  'PhoneVerificationConfirm',
  'PhoneVerificationResult',
  {
    access: 'rider_own',
    retry: 'credential',
    sensitive: true,
  },
);
named(
  'RouteInterestOfferInput',
  obj({
    routeId: id,
    legs: z.array(schemas.CommuteLeg).length(2),
    offer: schemas.StandbyOfferInput,
  }),
);
list('/v1/me/route-interests', 'listMyRouteInterests', 'RouteInterest', { access: 'rider_own' });
post('/v1/me/route-interests', 'requestNewRoute', 'RouteInterestInput', 'RouteInterest', {
  access: 'rider_own',
  status: 201,
});
post('/v1/me/route-interests/{id}/withdraw', 'withdrawRouteInterest', null, 'RouteInterest', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
list('/v1/ops/route-interests', 'listOpsRouteInterests', 'RouteInterest');
post(
  '/v1/ops/route-interests/{id}/offers',
  'offerNewRoute',
  'RouteInterestOfferInput',
  'StandbyApplication',
  { status: 201 },
);
list('/v1/me/standby', 'listMyStandby', 'StandbyApplication', { access: 'rider_own' });
post('/v1/me/standby', 'joinStandby', 'StandbyJoinInput', 'StandbyApplication', {
  access: 'rider_own',
  status: 201,
});
post('/v1/me/standby/{id}/withdraw', 'withdrawStandby', null, 'StandbyApplication', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
post('/v1/me/standby/{id}/accept', 'acceptStandbyOffer', null, 'Purchase', {
  access: 'rider_own',
  retry: 'idempotency_key',
  sensitive: true,
  status: 201,
});
list('/v1/ops/standby', 'listOpsStandby', 'StandbyApplication');
post('/v1/ops/standby/{id}/offers', 'offerStandby', 'StandbyOfferInput', 'StandbyApplication', {
  status: 201,
});
edit('patch', '/v1/me', 'updateAccount', 'ProfileUpdate', 'Account', {
  access: 'self',
  etag: false,
});
del('/v1/me', 'eraseAccount', { access: 'self', retry: 'erasure' });
get('/v1/me/avatar', 'getAvatar', 'Avatar');
op('put', '/v1/me/avatar', 'uploadAvatar', 'Avatar', {
  input: 'AvatarUpload',
  contentType: 'multipart/form-data',
  sensitive: true,
});
del('/v1/me/avatar', 'deleteAvatar');
list('/v1/me/sessions', 'listSessions', 'Session');
del('/v1/me/sessions/{id}', 'revokeSession');
post('/v1/me/devices', 'registerDevice', 'DeviceInput', 'Device');
list('/v1/me/notifications', 'listNotifications', 'RiderNotification', { access: 'rider_own' });
post('/v1/me/notifications/read', 'markAllNotificationsRead', null, 'NotificationReadCount', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
post('/v1/me/notifications/{id}/read', 'markNotificationRead', null, 'RiderNotification', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
get('/v1/me/notification-preferences', 'getNotificationPreferences', 'NotificationPreferences', {
  access: 'rider_own',
});
edit(
  'patch',
  '/v1/me/notification-preferences',
  'updateNotificationPreferences',
  'NotificationPreferencesInput',
  'NotificationPreferences',
  { access: 'rider_own', retry: 'conditional_state' },
);
get('/v1/me/membership', 'getMembership', 'Membership', { access: 'rider_own' });
get('/v1/me/auto-renewal', 'getAutoRenewal', 'AutoRenewal', { access: 'rider_own' });
op('put', '/v1/me/auto-renewal', 'setAutoRenewal', 'AutoRenewal', {
  input: 'AutoRenewalInput',
  access: 'rider_own',
  retry: 'idempotent_state',
});
del('/v1/me/auto-renewal/card', 'removeAutoRenewalCard', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
get('/v1/me/membership/pause', 'getPersonalPause', 'OptionalPersonalPause', {
  access: 'rider_own',
});
post(
  '/v1/me/membership/pause-preview',
  'previewPersonalPause',
  'PersonalPauseInput',
  'PersonalPausePreview',
  { access: 'rider_own', retry: 'safe_read' },
);
post('/v1/me/membership/pauses', 'createPersonalPause', 'PersonalPauseInput', 'PersonalPause', {
  access: 'rider_own',
  status: 201,
});
post(
  '/v1/me/membership/pauses/{id}/resume',
  'resumePersonalPause',
  'PersonalResumeInput',
  'PersonalPause',
  { access: 'rider_own' },
);
post(
  '/v1/ops/maintenance/personal-pause-resumes',
  'runPersonalPauseResumes',
  'MaintenanceInput',
  'MaintenanceResult',
  { retry: 'safe_batch' },
);
for (const [path, name, type] of [
  ['billing-periods', 'BillingPeriods', 'BillingPeriod'],
  ['purchases', 'Purchases', 'Purchase'],
  ['commute-requests', 'CommuteRequests', 'CommuteRequest'],
  ['reservations', 'Reservations', 'Reservation'],
]) {
  list(`/v1/me/${path}`, `list${name}`, type, { access: 'rider_own' });
  if (type !== 'Reservation')
    get(`/v1/me/${path}/{id}`, `get${type}`, type, { access: 'rider_own' });
}
get('/v1/me/reservations/{id}', 'getReservation', 'ReservationDetail', {
  access: 'rider_own',
});
get('/v1/me/reservations/{id}/sharing', 'getReservationSharing', 'OptionalTripShare', {
  access: 'rider_own',
});
post('/v1/me/reservations/{id}/sharing', 'createTripShare', null, 'TripShare', {
  access: 'rider_own',
  retry: 'idempotent_state',
  sensitive: true,
});
post('/v1/me/trip-shares/{id}/revoke', 'revokeTripShare', null, 'TripShare', {
  access: 'rider_own',
  etag: true,
  retry: 'conditional_state',
  sensitive: true,
});
post(
  '/v1/me/trip-share-access/{id}/decision',
  'decideTripShareAccess',
  'TripShareDecision',
  'TripShareAccess',
  { access: 'rider_own', etag: true, retry: 'conditional_state' },
);
post(
  '/v1/me/shared-trips/request-access',
  'requestTripShareAccess',
  'TripShareRequest',
  'SharedTrip',
  { access: 'rider_own', retry: 'idempotent_state', sensitive: true },
);
get('/v1/me/shared-trips/{id}', 'getSharedTrip', 'SharedTrip', { access: 'rider_own' });
post('/v1/me/shared-trips/{id}/withdraw', 'withdrawSharedTrip', null, 'SharedTrip', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
get('/v1/me/reservations/{id}/driver-contact', 'getReservationDriverContact', 'DriverContact', {
  access: 'rider_own',
  sensitive: true,
});
get('/v1/me/notifications/unread-count', 'getNotificationUnreadCount', 'NotificationUnreadCount', {
  access: 'rider_own',
});
post('/v1/me/reservations/{id}/rating', 'rateReservation', 'RideRatingInput', 'RideRating', {
  access: 'rider_own',
});
for (const [path, name, type] of [
  ['ride-entries', 'RideEntries', 'RideEntry'],
  ['credit-entries', 'CreditEntries', 'CreditEntry'],
  ['commute-assignments', 'CommuteAssignments', 'CommuteAssignment'],
])
  list(`/v1/me/${path}`, `list${name}`, type, { access: 'rider_own' });
post('/v1/me/purchases', 'createPurchase', 'PurchaseInput', 'Purchase', {
  access: 'rider_own',
  status: 201,
});
post('/v1/me/purchases/{id}/verify-payment', 'verifyPurchasePayment', null, 'Purchase', {
  access: 'rider_own',
  retry: 'idempotent_state',
});
post('/v1/me/purchase-quotes', 'previewPurchase', 'PurchaseQuoteInput', 'PurchaseQuote', {
  access: 'rider_own',
  retry: 'safe_read',
});
post(
  '/v1/ops/purchases/{id}/refunds',
  'initiateRefund',
  'RefundInitiationInput',
  'RefundInitiation',
  { status: 202 },
);
get('/v1/ops/purchases/{id}/refunds', 'listRefundInitiations', 'RefundInitiationCollection');
post('/v1/me/commute-requests', 'createCommuteRequest', 'CommuteRequestInput', 'CommuteRequest', {
  access: 'rider_own',
  status: 201,
});
post('/v1/me/commute-requests/{id}/withdraw', 'withdrawCommuteRequest', null, 'CommuteRequest', {
  access: 'rider_own',
});
post(
  '/v1/me/reservation-decisions',
  'decideReservation',
  'ReservationDecision',
  'ReservationDecisionResult',
  { access: 'rider_own', sensitive: true },
);
post('/v1/me/reservations/{id}/pass', 'issuePass', null, 'Pass', {
  access: 'rider_own',
  sensitive: true,
  retry: 'short_lived',
});
list('/v1/routes', 'listRoutes', 'Route');
get('/v1/routes/{id}', 'getRoute', 'Route');
list('/v1/routes/{id}/schedules', 'listRouteSchedules', 'Schedule');
list('/v1/route-catalog', 'listRouteCatalog', 'RouteCatalogEntry');
get('/v1/route-patterns/{id}', 'getPattern', 'Pattern');
get('/v1/route-patterns/{id}/versions/{versionId}', 'getPatternVersion', 'PatternVersion');
get('/v1/route-geometries/{id}', 'getGeometry', 'Geometry');
list('/v1/trips', 'listTrips', 'Trip', { access: 'signed_in_catalog' });
get('/v1/trips/{id}', 'getTrip', 'Trip', { access: 'signed_in_catalog' });
get('/v1/trips/{id}/live', 'getLiveTrip', 'LiveTrip', { access: 'live_eligible' });
list('/v1/driver/trips', 'listDriverTrips', 'DriverTrip');
get('/v1/driver/trips/{id}', 'getDriverTrip', 'DriverTrip');
get('/v1/driver/trips/{id}/manifest', 'getManifest', 'Manifest');
get('/v1/driver/trips/{id}/summary', 'getTripSummary', 'TripSummary');
for (const action of ['start', 'complete'])
  post(`/v1/driver/trips/{id}/${action}`, `${action}Trip`, null, 'DriverTrip');
post('/v1/driver/trips/{id}/arrivals', 'recordArrival', 'ArrivalInput', 'DriverTrip', {
  etag: true,
});
post('/v1/driver/trips/{id}/positions', 'recordPosition', 'PositionInput', 'PositionReceipt', {
  retry: 'fix_id',
});
post('/v1/driver/trips/{id}/boardings', 'boardRider', 'BoardingInput', 'BoardingResult', {
  sensitive: true,
});
post(
  '/v1/driver/trips/{id}/reservations/{reservationId}/no-show',
  'markNoShow',
  null,
  'BoardingResult',
);
list('/v1/driver/incidents', 'listDriverIncidents', 'Incident', { access: 'driver_own' });
post('/v1/driver/incidents', 'reportIncident', 'IncidentInput', 'Incident', {
  access: 'driver_own',
  status: 201,
});
list('/v1/driver/requests', 'listDriverRequests', 'WorkRequest', { access: 'driver_own' });
post('/v1/driver/requests', 'createDriverRequest', 'WorkRequestInput', 'WorkRequest', {
  access: 'driver_own',
  status: 201,
});
post('/v1/driver/requests/{id}/withdraw', 'withdrawDriverRequest', null, 'WorkRequest', {
  access: 'driver_own',
});
list('/v1/driver/available-routes', 'listDriverAvailableRoutes', 'Route', { access: 'driver_own' });
for (const [path, type, input] of [
  ['routes', 'Route', 'RouteInput'],
  ['stops', 'Stop', 'StopInput'],
  ['vehicles', 'Vehicle', 'VehicleInput'],
  ['drivers', 'Driver', 'DriverInput'],
]) {
  list(`/v1/ops/${path}`, `listOps${type}s`, type);
  get(`/v1/ops/${path}/{id}`, `getOps${type}`, type);
  post(`/v1/ops/${path}`, `create${type}`, input, type, { status: 201 });
  edit('patch', `/v1/ops/${path}/{id}`, `update${type}`, `${type}Edit`, type);
}
get('/v1/ops/trips/{id}/relief-candidates', 'getOpsReliefCandidates', 'OpsReliefReview');
list('/v1/ops/trips', 'listOpsTrips', 'OpsTrip');
get('/v1/ops/trips/{id}/manifest', 'getOpsManifest', 'Manifest', { sensitive: true });
post(
  '/v1/ops/reservations/{id}/allocation',
  'allocateReservation',
  'ReservationAllocationInput',
  'ReservationDecisionResult',
);
post('/v1/ops/trips', 'createTrip', 'TripInput', 'OpsTrip', { status: 201 });
edit('patch', '/v1/ops/trips/{id}', 'rescheduleTrip', 'TripEdit', 'OpsTrip');
edit('put', '/v1/ops/trips/{id}/assignment', 'assignTrip', 'TripAssignment', 'OpsTrip');
post('/v1/ops/trips/{id}/cancel', 'cancelTrip', 'ReasonInput', 'OpsTrip', { etag: true });
get('/v1/ops/overview', 'getOpsOverview', 'OpsOverview');
list('/v1/ops/riders', 'listOpsRiders', 'OpsRider');
get('/v1/ops/riders/summary', 'getOpsRiderSummary', 'OpsRiderSummary');
get('/v1/ops/riders/{id}', 'getOpsRiderDetail', 'OpsRiderDetail');
post('/v1/ops/riders/{id}/erase', 'eraseCommuter', 'RiderErasureInput', 'OperatorCommandResult', {
  status: 200,
  sensitive: true,
});
list('/v1/ops/conversations', 'listOpsConversations', 'OpsConversation', { sensitive: true });
list('/v1/ops/conversations/{id}/messages', 'listOpsMessages', 'OpsMessage', { sensitive: true });
post(
  '/v1/ops/conversations',
  'startOpsConversation',
  'StartOpsConversation',
  'OpsConversationReceipt',
  { status: 201, sensitive: true },
);
post(
  '/v1/ops/conversations/{id}/messages',
  'sendOpsMessage',
  'SendOpsMessage',
  'OpsConversationReceipt',
  { status: 201, sensitive: true },
);
post(
  '/v1/ops/conversations/{id}/read',
  'readOpsMessages',
  'ReadOpsMessages',
  'OpsConversationReceipt',
  { status: 200, sensitive: true },
);
get('/v1/ops/audit/access-options', 'getOpsAccessOptions', 'OpsAccessOptions', { sensitive: true });
list('/v1/ops/audit/access-reviews', 'listOpsAccessReviews', 'OpsAccessReview', {
  sensitive: true,
});
get('/v1/ops/audit/access-reviews/{id}', 'getOpsAccessReview', 'OpsAccessReview', {
  sensitive: true,
});
post(
  '/v1/ops/audit/access-reviews',
  'createOpsAccessReview',
  'OpsAccessReviewInput',
  'OpsAccessReview',
  { sensitive: true, status: 201 },
);
post(
  '/v1/ops/audit/access-reviews/{id}/decision',
  'decideOpsAccessReview',
  'OpsAccessDecisionInput',
  'OpsAccessReview',
  { sensitive: true },
);
get('/v1/ops/payments/summary-export', 'exportOpsPaymentSummaries', 'OpsPaymentSummaryExport', {
  sensitive: true,
});
get('/v1/ops/audit/access-summary', 'getOpsAccessSummary', 'OpsAccessSummary');
list('/v1/ops/operators', 'listOpsOperators', 'OpsOperator');
list('/v1/ops/deliveries', 'listOpsDeliveries', 'OpsDelivery');
list('/v1/ops/account-erasures', 'listOpsAccountErasures', 'OpsAccountErasure');
list('/v1/ops/audit-events', 'listOpsAuditEvents', 'OpsAuditEvent');
get('/v1/ops/my-fleet', 'getMyFleetSummary', 'OperatorFleetSummary', { sensitive: true });
list('/v1/ops/my-fleet/vehicles', 'listMyFleetVehicles', 'OperatorFleetAsset', { sensitive: true });
list('/v1/ops/my-fleet/routes', 'listMyFleetRoutes', 'OperatorFleetAsset', { sensitive: true });
list('/v1/ops/fleet-companies/{id}/members', 'listOpsFleetMembers', 'FleetMember', {
  sensitive: true,
});
edit(
  'put',
  '/v1/ops/fleet-companies/{id}/access',
  'setOpsFleetAccess',
  'FleetMemberDecision',
  'FleetMemberStatus',
  { sensitive: true },
);
get('/v1/ops/routes/{id}/partner-window', 'getOpsPartnerWindow', 'OpsPartnerWindow', {
  sensitive: true,
});
list('/v1/ops/trips/{id}/partner-vehicles', 'listOpsPartnerVehicles', 'OpsPartnerVehicle', {
  sensitive: true,
});
get('/v1/ops/routes/{id}/partner', 'getOpsRoutePartner', 'OpsRoutePartner', { sensitive: true });
get('/v1/ops/fleet-companies/{id}', 'getOpsFleetCompany', 'OpsFleetCompany', { sensitive: true });
edit(
  'patch',
  '/v1/ops/fleet-companies/{id}',
  'updateOpsFleetCompany',
  'FleetCompanyEdit',
  'OpsFleetCompany',
  { sensitive: true },
);
list('/v1/ops/fleet-companies', 'listOpsFleetCompanies', 'FleetCompanyListing', {
  sensitive: true,
});
list('/v1/ops/fleet-companies/{id}/vehicles', 'listCompanyOwnedVehicles', 'CompanyOwnedVehicle', {
  sensitive: true,
});
get('/v1/ops/network/service-day', 'getOpsRouteServiceDay', 'OpsRouteServiceDay');
list('/v1/ops/reports/schedules', 'listOpsReportSchedules', 'OpsReportSchedule', {
  sensitive: true,
});
list('/v1/ops/reports/schedule-recipients', 'listOpsReportRecipients', 'OpsReportRecipient', {
  sensitive: true,
});
list('/v1/ops/reports/runs', 'listOpsReportHistory', 'OpsReportHistoryRun', { sensitive: true });
get('/v1/ops/reports/runs/{id}', 'getOpsReportRun', 'OpsReportRunDetail', { sensitive: true });
post(
  '/v1/ops/reports/runs/{id}/retry-deliveries',
  'retryOpsReportDeliveries',
  'OpsReportRetryBatchInput',
  'OpsReportRunDetail',
  { sensitive: true },
);
post(
  '/v1/ops/reports/runs/{id}/retry',
  'retryOpsReportRecipient',
  'OpsReportRetryInput',
  'OpsReportRunDetail',
  { sensitive: true },
);
get('/v1/ops/reports/runs/{id}/file', 'getOpsReportRunFile', 'OpsReportRunFile', {
  sensitive: true,
});
get('/v1/ops/reports/schedules/{id}', 'getOpsReportSchedule', 'OpsReportSchedule', {
  sensitive: true,
});
list('/v1/ops/reports/schedules/{id}/runs', 'listOpsReportRuns', 'OpsReportRun', {
  sensitive: true,
});
post(
  '/v1/ops/reports/schedules',
  'createOpsReportSchedule',
  'OpsReportScheduleInput',
  'OpsReportSchedule',
  { sensitive: true, status: 201 },
);

get('/v1/ops/reports/summary', 'getOpsReportSummary', 'OpsReportSummary');
get('/v1/ops/system-health', 'getOpsSystemHealth', 'OpsSystemHealth');
for (const [path, name, type, input] of [
  ['route-patterns', 'Pattern', 'Pattern', 'PatternInput'],
  ['service-schedules', 'Schedule', 'Schedule', 'ScheduleInput'],
  ['commute-slots', 'CommuteSlot', 'CommuteSlot', 'CommuteSlotInput'],
]) {
  list(`/v1/ops/${path}`, `list${name}s`, type);
  post(`/v1/ops/${path}`, `create${name}`, input, type, { status: 201 });
}
post(
  '/v1/ops/route-patterns/{id}/versions',
  'createPatternVersion',
  'PatternVersionInput',
  'PatternVersion',
  { status: 201 },
);
get(
  '/v1/ops/route-patterns/{id}/working-draft',
  'getRouteDraftCheckpoint',
  'RouteDraftCheckpoint',
  { sensitive: true },
);
post(
  '/v1/ops/route-patterns/{id}/working-draft',
  'saveRouteDraftCheckpoint',
  'SaveRouteDraftInput',
  'RouteDraftCheckpoint',
  { status: 200, sensitive: true },
);
list('/v1/ops/route-patterns/{id}/versions', 'listPatternVersions', 'PatternVersion');
get('/v1/ops/route-patterns/{id}/versions/{versionId}', 'getOpsPatternVersion', 'PatternVersion');
post(
  '/v1/ops/route-patterns/{id}/versions/{versionId}/publish',
  'publishPatternVersion',
  'PublishVersionInput',
  'PatternVersion',
  { etag: true },
);
post('/v1/ops/commute-slots/{id}/retire', 'retireCommuteSlot', 'ReasonInput', 'CommuteSlot', {
  etag: true,
});
list('/v1/ops/commute-requests', 'listOpsCommuteRequests', 'OpsCommuteRequest');
post(
  '/v1/ops/commute-requests/{id}/decisions',
  'decideCommuteRequest',
  'CommuteDecision',
  'OpsCommuteRequest',
  { etag: true },
);
list('/v1/ops/commute-requests/{id}/events', 'listCommuteEvents', 'DecisionEvent');
list('/v1/ops/support-cases', 'listOpsSupportCases', 'SupportCase', { sensitive: true });
list('/v1/ops/support-supervisors', 'listOpsSupportSupervisors', 'SupportSupervisor', {
  sensitive: true,
});
list('/v1/ops/support-handoff-recipients', 'listOpsSupportHandoffRecipients', 'SupportSupervisor', {
  sensitive: true,
});
get(
  '/v1/ops/support-cases/{id}/call-contacts',
  'getOpsSupportCallContacts',
  'SupportCallContacts',
  { sensitive: true },
);
list('/v1/ops/support-cases/{id}/calls', 'listOpsSupportCalls', 'SupportCall', { sensitive: true });
post(
  '/v1/ops/support-cases/{id}/calls',
  'recordOpsSupportCall',
  'SupportCallInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
list('/v1/ops/support-cases/{id}/events', 'listOpsSupportHistory', 'SupportCaseEvent', {
  sensitive: true,
});
post('/v1/ops/support-cases', 'createOpsSupportCase', 'SupportCaseInput', 'SupportActionReceipt', {
  status: 201,
  sensitive: true,
});
post(
  '/v1/ops/support-cases/{id}/next-reply',
  'recordOpsSupportReplyTurn',
  'SupportReplyInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post('/v1/ops/support-cases/{id}/claim', 'claimOpsSupportCase', null, 'SupportActionReceipt', {
  etag: true,
  sensitive: true,
});
post(
  '/v1/ops/support-cases/{id}/reopen',
  'reopenOpsSupportCase',
  'SupportReopenInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/reopen-reviews',
  'requestOpsSupportReopenReview',
  'SupportReopenReviewInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/reopen-review-decisions',
  'decideOpsSupportReopenReview',
  'SupportReopenDecision',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/handoffs',
  'requestOpsSupportHandoff',
  'SupportHandoffRequest',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/handoff-decisions',
  'decideOpsSupportHandoff',
  'SupportHandoffDecision',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/escalations',
  'escalateOpsSupportCase',
  'SupportCaseEscalationInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/reviews',
  'reviewOpsSupportEscalation',
  'SupportReviewInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
post(
  '/v1/ops/support-cases/{id}/closure',
  'closeOpsSupportCase',
  'SupportClosureInput',
  'SupportActionReceipt',
  { etag: true, sensitive: true },
);
list('/v1/ops/incidents', 'listOpsIncidents', 'OpsIncident');
post('/v1/ops/incidents/{id}/decisions', 'decideIncident', 'IncidentDecision', 'OpsIncident', {
  etag: true,
});
list('/v1/ops/driver-requests', 'listOpsDriverRequests', 'OpsWorkRequest');
post(
  '/v1/ops/driver-requests/{id}/decisions',
  'decideDriverRequest',
  'WorkDecision',
  'OpsWorkRequest',
  { etag: true },
);
edit('patch', '/v1/ops/users/{id}/role', 'changeRole', 'RoleEdit', 'Account');
post(
  '/v1/ops/drivers/{id}/credentials',
  'issueDriverCredential',
  'CredentialIssue',
  'CredentialSecret',
  { status: 201, sensitive: true },
);
post(
  '/v1/ops/drivers/{id}/credentials/reset-pin',
  'resetDriverPin',
  'PinResetInput',
  'CredentialSecret',
  { sensitive: true },
);
post(
  '/v1/ops/drivers/{id}/credentials/actions',
  'changeCredentialState',
  'CredentialAction',
  null,
  { status: 204 },
);
list('/v1/ops/routes/{id}/fares', 'listFares', 'Fare');
post('/v1/ops/routes/{id}/fares', 'createFare', 'FareInput', 'Fare', { status: 201 });
list('/v1/ops/plan-pricing', 'listPlanPricing', 'PlanPricing');
edit('patch', '/v1/ops/plan-pricing/{plan}', 'updatePlanPricing', 'PricingEdit', 'PlanPricing');
list('/v1/ops/min-versions', 'listMinimumVersions', 'MinimumVersion');
edit(
  'put',
  '/v1/ops/min-versions/{app}/{platform}',
  'setMinimumVersion',
  'MinimumVersionEdit',
  'MinimumVersion',
);
list('/v1/ops/payments/comparisons', 'listPaymentComparisons', 'PaymentComparison');
get('/v1/ops/payments/comparisons/{id}', 'getPaymentComparison', 'PaymentComparison');
post(
  '/v1/ops/payments/comparisons/{id}/decisions',
  'recordPaymentComparison',
  'ComparisonDecision',
  'ComparisonReceipt',
  { etag: true },
);
list('/v1/ops/payments/reviews', 'listPaymentReviews', 'PaymentReview');
list('/v1/ops/purchases', 'listOpsPurchases', 'OpsPurchaseRow');
list('/v1/ops/auto-renewals', 'listOpsAutoRenewals', 'OpsAutoRenewal');
get('/v1/ops/purchases/{id}', 'getOpsPurchase', 'OpsPurchase');
post(
  '/v1/ops/payments/reviews/{id}/decisions',
  'resolvePaymentReview',
  'ReviewDecision',
  'PaymentReview',
  { etag: true },
);
post(
  '/v1/ops/users/{id}/restrictions',
  'createAccountRestriction',
  'RestrictionInput',
  'Restriction',
  { status: 201 },
);
post(
  '/v1/ops/users/{id}/restrictions/{restrictionId}/release',
  'releaseAccountRestriction',
  'ReasonInput',
  'Restriction',
  { etag: true },
);
post('/v1/ops/trace-holds', 'createTraceHold', 'TraceHoldInput', 'TraceHold', { status: 201 });
list('/v1/ops/trace-holds', 'listTraceHolds', 'TraceHold');
post('/v1/ops/trace-holds/{id}/release', 'releaseTraceHold', 'ReasonInput', 'TraceHold', {
  etag: true,
});
for (const task of [
  'payments',
  'payment-inbox',
  'payment-reconciliation',
  'period-close',
  'ask-dispatch',
  'reservation-defaults',
  'no-shows',
  'route-learning',
  'gps-retention',
])
  post(
    `/v1/ops/maintenance/${task}`,
    `run${task
      .split('-')
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join('')}`,
    ['ask-dispatch', 'reservation-defaults', 'no-shows'].includes(task)
      ? 'ServiceDayInput'
      : 'MaintenanceInput',
    task === 'payments' ? 'PaymentMaintenanceResult' : 'MaintenanceResult',
    { access: 'ops_or_scoped_worker', retry: 'safe_batch' },
  );
post(
  '/v1/ops/maintenance/auto-renewals',
  'runAutoRenewals',
  'MaintenanceInput',
  'MaintenanceResult',
  { access: 'ops_or_scoped_worker', retry: 'safe_batch' },
);
post(
  '/v1/ops/maintenance/trip-generation',
  'runTripGeneration',
  'TripGenerationInput',
  'MaintenanceResult',
  {
    access: 'ops_or_scoped_worker',
    retry: 'safe_batch',
  },
);
post('/webhooks/resend', 'receiveResendWebhook', null, 'WebhookAck', {
  access: 'provider_signature',
  stable: true,
  retry: 'provider_event',
});
post('/webhooks/paystack', 'receivePaystackWebhook', null, 'WebhookAck', {
  access: 'provider_signature',
  stable: true,
  retry: 'provider_event',
});

// Named envelopes are emitted once and referenced by operations.
for (const operation of operations) {
  if (!operation.response) continue;
  if (operation.stable) {
    operation.responseSchema = operation.response;
    continue;
  }
  const model = schemas[operation.response];
  if (!model) throw new Error(`Missing response ${operation.response}`);
  const name = operation.response + (operation.list ? 'Page' : 'Response');
  if (!schemas[name])
    named(
      name,
      operation.list
        ? obj({
            data: z.array(model),
            page: obj({ nextCursor: id.nullable() }),
            ...(operation.response === 'OpsRider'
              ? {
                  membershipEndMonth: z
                    .string()
                    .regex(/^\d{4}-\d{2}$/)
                    .optional(),
                }
              : {}),
            ...(operation.response === 'StandbyApplication'
              ? {
                  routeDemand: z
                    .array(obj({ routeId: id, routeName: text(200), requests: count }))
                    .optional(),
                }
              : {}),
          })
        : obj({ data: model }),
    );
  operation.responseSchema = name;
}

export const exampleCases = [
  {
    name: 'never-subscribed',
    schema: 'MembershipResponse',
    value: {
      data: {
        membership: null,
        coverage: null,
        lastCoverageEndedAt: null,
        access: { canReserve: false, blocks: [] },
        commute: null,
        entitlements: {
          remainingRides: 0,
          credit: { amountMinor: 0, currency: 'GHS' },
          heldCredit: { amountMinor: 0, currency: 'GHS' },
          availableCredit: { amountMinor: 0, currency: 'GHS' },
        },
      },
    },
  },
  {
    name: 'awaiting-fix',
    schema: 'LiveTripResponse',
    value: {
      data: {
        trip: {
          id: 'trip-demo',
          departureId: 'departure-demo',
          serviceDate: '2026-09-14',
          runNumber: 1,
          routeId: 'route-demo',
          patternId: 'pattern-demo',
          patternVersionId: 'pattern-version-demo',
          direction: 'outbound',
          scheduledAt: '2026-09-14T10:00:00Z',
          status: 'active',
          vehicleLabel: null,
        },
        tripId: 'trip-demo',
        patternVersionId: 'pattern-version-demo',
        geometryId: null,
        riderPickupOccurrenceId: null,
        state: 'awaiting_fix',
        position: null,
        etas: [],
        serverTime: '2026-09-14T10:00:00Z',
      },
    },
  },
  {
    name: 'boarded',
    schema: 'BoardingResultResponse',
    value: {
      data: {
        reservationId: 'reservation-demo',
        status: 'boarded',
        alreadyApplied: false,
        chargedRides: 1,
      },
    },
  },
  {
    name: 'paused-and-disputed',
    schema: 'MembershipResponse',
    value: {
      data: {
        membership: { id: 'membership-demo', lifecycle: 'open' },
        coverage: {
          id: 'period-demo',
          startsAt: '2026-09-01T00:00:00Z',
          endsAt: null,
          state: 'open',
          paused: true,
          renewalMode: 'manual',
        },
        lastCoverageEndedAt: null,
        access: {
          canReserve: false,
          blocks: [
            { kind: 'paused', scope: 'period', periodId: 'period-demo' },
            { kind: 'dispute', scope: 'period', periodId: 'period-demo' },
          ],
        },
        commute: null,
        entitlements: {
          remainingRides: 20,
          credit: { amountMinor: 0, currency: 'GHS' },
          heldCredit: { amountMinor: 0, currency: 'GHS' },
          availableCredit: { amountMinor: 0, currency: 'GHS' },
        },
      },
    },
  },
  {
    name: 'stale-state',
    schema: 'ErrorResponse',
    value: {
      error: {
        code: 'version_conflict',
        message: 'Reload this resource before retrying.',
        requestId: 'request-demo',
      },
    },
  },
];
