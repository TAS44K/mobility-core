import type { Pool } from 'pg';
import type { PlanOfferEmail } from '../../src/notifications/email.js';
import type { TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup, files } from './financial-fixture.js';
import { FinancialFoundation } from '../../src/payments/foundation.js';
import { MembershipService } from '../../src/membership/service.js';
import { Pricing } from '../../src/payments/pricing.js';
import { Purchases } from '../../src/payments/purchases.js';
import { createTransportApp } from '../../src/http/app.js';
import { StandbyService } from '../../src/membership/standby.js';
import assert from 'node:assert/strict';

type Response = { statusCode: number; body: string; json(): any };
export function expectStatus(response: Response, code: number) {
  assert.equal(response.statusCode, code, response.body);
  return response.json().data;
}

/** A rider, an admin and a corridor, priced from the database rather than a stub. */
export async function fixture(
  t: TestContext,
  target = true,
  requireOffer = false,
  serviceFrom?: string,
  offerEmail?: (pool: Pool) => PlanOfferEmail,
) {
  const f = await setup(t, {}, false, files.length, serviceFrom);
  await f.owner.query("UPDATE app.users SET first_name='Test',last_name='Rider' WHERE id=$1", [
    f.actor.userId,
  ]);
  await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [f.adminId]);
  const admin = { userId: f.adminId, sessionId: f.adminId };
  const pricing = new Pricing({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    cursorSecret: Buffer.alloc(32, 11),
  });
  // Real time unless a test sets it: the late-ask cut-off reads this clock.
  let membershipClock: Date | null = null;
  const membership = new MembershipService({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    cursorSecret: Buffer.alloc(32, 11),
    fareForSelection: pricing.fareForSelection,
    now: () => membershipClock ?? new Date(),
  });
  const financial = new FinancialFoundation({
    ...f.dependencies,
    requireOffer,
    // The real seam: checkout prices itself from app.route_fares and
    // app.plan_pricing, with no quote stub in sight.
    quote: pricing.quote,
    assertCheckoutAllowed: membership.assertCheckoutAllowed,
    assertPeriodCanClose: membership.assertPeriodCanClose,
    materializeAssignment: membership.materializeAssignment,
  });
  let initialized = 0;
  const purchases = new Purchases({
    pool: f.runtime,
    financial,
    authorizeSession: f.dependencies.authorizeSession,
    cursorSecret: Buffer.alloc(32, 11),
    initializeCheckout: target
      ? async (request) => {
          initialized += 1;
          return {
            authorizationUrl: `https://checkout.example/pay/${request.reference}`,
            expiresAt: new Date(Date.now() + 3600_000),
          };
        }
      : undefined,
  });
  const standby = new StandbyService({
    offerEmail: offerEmail?.(f.runtime),
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    purchases,
    cursorSecret: Buffer.alloc(32, 11),
  });
  const app = await createTransportApp({
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 11),
    authorizeSession: f.dependencies.authorizeSession,
    coordinateReservations: membership.coordinateReservations,
    membership,
    pricing,
    purchases,
    standby,
    verifyAccess: async (header) =>
      ({ 'Bearer rider': f.actor, 'Bearer other': f.other, 'Bearer ops': admin })[
        header as string
      ] ?? null,
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
  });
  t.after(() => app.close());
  const call = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    options: {
      who?: string;
      client?: 'commuter' | 'ops';
      payload?: unknown;
      key?: string;
      match?: string;
    } = {},
  ) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer ${options.who ?? 'rider'}`,
        'x-trotxi-client':
          options.client ?? ((options.who ?? 'rider') === 'ops' ? 'ops' : 'commuter'),
        'x-trotxi-build': '1',
        ...((options.client ?? ((options.who ?? 'rider') === 'ops' ? 'ops' : 'commuter')) === 'ops'
          ? {}
          : { 'x-trotxi-platform': 'android' }),
        ...(method === 'GET' ? {} : { 'idempotency-key': options.key ?? randomUUID() }),
        ...(options.match ? { 'if-match': options.match } : {}),
      },
      ...(() => {
        const payload = method !== 'GET' ? withReason(url, options.payload) : options.payload;
        return payload === undefined ? {} : { payload: payload as never };
      })(),
    }) as Promise<Response>;
  /** Publish a fare, because a corridor with no fare cannot be bought. */
  const publishFare = (amount: number, effectiveFrom = new Date(Date.now() - 86400000)) =>
    call('POST', `/v1/ops/routes/${f.input.routeId}/fares`, {
      who: 'ops',
      payload: {
        amount: { amountMinor: amount, currency: 'GHS' },
        effectiveFrom: effectiveFrom.toISOString(),
        note: 'Test fare',
      },
    });
  return {
    ...f,
    setMembershipClock: (at: Date | null) => {
      membershipClock = at;
    },
    admin,
    app,
    pricing,
    purchases,
    standby,
    financial,
    membership,
    call,
    publishFare,
    initialized: () => initialized,
  };
}

export async function offeredFixture(
  t: TestContext,
  futureService = false,
  offerEmail?: (pool: Pool) => PlanOfferEmail,
) {
  const start = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const f = await fixture(t, true, true, futureService ? start : undefined, offerEmail);
  await f.owner.query("UPDATE app.users SET display_name='Offer rider' WHERE id=$1", [
    f.actor.userId,
  ]);
  const verify = () =>
    f.owner.query(
      `INSERT INTO app.commuter_phone_verifications(user_id,phone_hash,last_four,verified_at,method)
    VALUES ($1,$2,'1234',clock_timestamp(),'account_upgrade')`,
      [f.actor.userId, 'a'.repeat(64)],
    );
  for (const leg of f.input.legs)
    expectStatus(
      await f.call('POST', `/v1/ops/routes/${f.input.routeId}/fares`, {
        who: 'ops',
        payload: {
          patternVersionId: leg.patternVersionId,
          pickupOccurrenceId: leg.pickupOccurrenceId,
          dropoffOccurrenceId: leg.dropoffOccurrenceId,
          amount: { amountMinor: leg.direction === 'outbound' ? 500 : 800, currency: 'GHS' },
          effectiveFrom: '2026-01-01T00:00:00Z',
          note: 'Test fare',
        },
      }),
      201,
    );
  const selection = { ...f.input, useCredit: false };
  const request = { selection, travelDays: [1, 3, 5] };
  const end = new Date(Date.now() + 17 * 86400000).toISOString().slice(0, 10);
  const offerInput = {
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    coverageStart: start,
    coverageEnd: end,
    price: { amountMinor: 7000, currency: 'GHS' },
    credits: [
      { direction: 'outbound', creditPerUnusedRide: { amountMinor: 100, currency: 'GHS' } },
      { direction: 'return', creditPerUnusedRide: { amountMinor: 200, currency: 'GHS' } },
    ],
  };
  const join = async () =>
    expectStatus(await f.call('POST', '/v1/me/standby', { payload: request }), 201);
  const offer = async (appId: string, key = randomUUID(), input = offerInput) =>
    expectStatus(
      await f.call('POST', `/v1/ops/standby/${appId}/offers`, { who: 'ops', key, payload: input }),
      201,
    );
  const accept = (appId: string, key = randomUUID()) =>
    f.call('POST', `/v1/me/standby/${appId}/accept`, { key });
  return { ...f, verify, request, offerInput, join, offer, accept, start, end };
}

function withReason(url: string, payload: unknown): unknown {
  if (!/^\/v1\/ops\/(standby\/[^/]+\/offers$|plan-pricing\/)/.test(url)) return payload;
  if (payload === undefined) return { reason: 'Test reason' };
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && !('reason' in payload))
    return { ...payload, reason: 'Test reason' };
  return payload;
}
