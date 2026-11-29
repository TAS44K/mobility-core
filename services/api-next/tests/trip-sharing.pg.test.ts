import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers/financial-fixture.js';
import { MembershipService } from '../src/membership/service.js';
import { FinancialFoundation } from '../src/payments/foundation.js';
import { TripSharing } from '../src/transport/trip-sharing.js';
import { RiderInbox } from '../src/notifications/inbox.js';
import { createTransportApp } from '../src/http/app.js';
import { AccountService } from '../src/account/service.js';
import { PushNotifications } from '../src/notifications/push.js';
import { currentCommuterTermsVersion } from '../src/auth/terms.js';

const data = (response: any) => response.body.data;
async function fixture(t: TestContext) {
  const f = await setup(t);
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const membership = new MembershipService({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    cursorSecret: Buffer.alloc(32, 9),
    now: () => new Date(),
    fareForSelection: async () => 600,
  });
  const financial = new FinancialFoundation({
    ...f.dependencies,
    assertCheckoutAllowed: membership.assertCheckoutAllowed,
    assertPeriodCanClose: membership.assertPeriodCanClose,
    materializeAssignment: membership.materializeAssignment,
  });
  const from = new Date(Date.now() - 86_400_000);
  const purchase = await financial.checkout(f.actor, f.input, randomUUID(), from);
  assert.equal(await financial.fulfill(f.settle(purchase, from)), 'fulfilled');
  const trip = (
    await f.owner.query(
      `INSERT INTO app.trips(schedule_id,departure_id,pattern_version_id,service_date,scheduled_at)
    SELECT id,departure_id,pattern_version_id,$2::date,$2::date+local_departure FROM app.service_schedules WHERE id=$1 RETURNING *`,
      [f.input.legs[0]!.scheduleId, day],
    )
  ).rows[0];
  const reservation = data(
    await membership.command(
      f.actor,
      'decideReservation',
      undefined,
      { travelDate: day, direction: 'outbound', decision: 'confirm', tripId: trip.id },
      randomUUID(),
    ),
  ).reservation;
  assert.equal(reservation.journeyConfirmed, true);
  assert.equal(
    reservation.status,
    'pending',
    'Confirmation remains independent of vehicle assignment.',
  );
  for (const [user, name] of [
    [f.actor.userId, 'Kofi Mensah'],
    [f.other.userId, 'Ama Mensah'],
  ]) {
    await f.owner.query('UPDATE app.users SET display_name=$2 WHERE id=$1', [user, name]);
    await f.owner.query(
      "INSERT INTO app.terms_acceptances(user_id,audience,terms_version,channel) VALUES($1,'commuter',$2,'commuter_app')",
      [user, currentCommuterTermsVersion],
    );
  }
  const sharing = new TripSharing({
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 9),
    encryptionKey: Buffer.alloc(32, 10),
    webOrigin: 'https://ops.trotxi.test',
    authorizeSession: f.dependencies.authorizeSession,
  });
  const inbox = new RiderInbox({
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 9),
    authorizeSession: f.dependencies.authorizeSession,
  });
  const app = await createTransportApp({
    pool: f.runtime,
    cursorSecret: Buffer.alloc(32, 9),
    authorizeSession: f.dependencies.authorizeSession,
    coordinateReservations: membership.coordinateReservations,
    membership,
    sharing,
    inbox,
    verifyAccess: async (value) =>
      value === 'Bearer owner' ? f.actor : value === 'Bearer recipient' ? f.other : null,
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
  });
  t.after(() => app.close());
  const call = (
    method: 'GET' | 'POST',
    url: string,
    who = 'owner',
    body?: object,
    match?: string,
    web = false,
  ) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer ${who}`,
        'x-trotxi-client': 'commuter',
        'x-trotxi-build': '1',
        'x-trotxi-platform': web ? 'web' : 'ios',
        ...(match ? { 'if-match': match } : {}),
      },
      ...(body ? { payload: body } : {}),
    });
  const create = async () => {
    const response = await call('POST', `/v1/me/reservations/${reservation.id}/sharing`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  const request = async (share: any) => {
    const token = new URLSearchParams(new URL(share.shareUrl).hash.slice(1)).get('share')!;
    const response = await call(
      'POST',
      '/v1/me/shared-trips/request-access',
      'recipient',
      { token },
      undefined,
      true,
    );
    assert.equal(response.statusCode, 200, response.body);
    return response.json().data;
  };
  return { ...f, trip, reservation, sharing, inbox, call, create, request };
}

test('SHARE-01 invitation is idempotent and discloses no journey before individual approval', async (t) => {
  const f = await fixture(t),
    share = await f.create(),
    repeat = await f.create();
  assert.equal(share.id, repeat.id);
  assert.equal(share.shareUrl, repeat.shareUrl);
  const stored = (await f.owner.query('SELECT * FROM app.trip_shares')).rows[0];
  const token = new URLSearchParams(new URL(share.shareUrl).hash.slice(1)).get('share')!;
  assert.notEqual(stored.token_digest, token);
  assert.equal(stored.token_ciphertext.includes(Buffer.from(token)), false);
  const waiting = await f.request(share);
  await f.call('GET', '/v1/me/notifications/unread-count');
  assert.equal(waiting.state, 'pending');
  assert.equal(waiting.journey, null);
  assert.deepEqual(await f.request(share), waiting, 'Repeated requests do not notify twice.');
  assert.equal(
    (
      await f.owner.query(
        "SELECT count(*)::int AS n FROM app.rider_notifications WHERE kind='trip_sharing_request'",
      )
    ).rows[0].n,
    1,
  );
  const wrong = await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'owner');
  assert.equal(wrong.statusCode, 404);
  const ownerShare = (await f.call('GET', `/v1/me/reservations/${f.reservation.id}/sharing`)).json()
    .data.share;
  const access = ownerShare.requests[0];
  assert.equal(access.state, 'pending');
  const missing = await f.call('POST', `/v1/me/trip-share-access/${access.id}/decision`, 'owner', {
    decision: 'approve',
  });
  assert.equal(missing.statusCode, 428);
  const stale = await f.call(
    'POST',
    `/v1/me/trip-share-access/${access.id}/decision`,
    'owner',
    { decision: 'approve' },
    '"old"',
  );
  assert.equal(stale.statusCode, 412);
  const approved = await f.call(
    'POST',
    `/v1/me/trip-share-access/${access.id}/decision`,
    'owner',
    { decision: 'approve' },
    `W/${access.editToken}`,
  );
  assert.equal(approved.statusCode, 200, approved.body);
  const view = await f.call(
    'GET',
    `/v1/me/shared-trips/${waiting.id}`,
    'recipient',
    undefined,
    undefined,
    true,
  );
  assert.equal(view.statusCode, 200, view.body);
  assert.equal(view.json().data.state, 'approved');
  assert.equal(view.json().data.journey.live.state, 'not_started');
  assert.equal(view.json().data.journey.live.position, null);
  assert.equal('phone' in view.json().data.journey, false);
  assert.equal('boardingCode' in view.json().data.journey, false);
  const count = await f.call('GET', '/v1/me/notifications/unread-count');
  assert.equal(count.statusCode, 200, count.body);
  assert.equal(count.json().data.unreadCount, 1);
});

test('SHARE-02 another recipient, invalid tokens, withdrawn access and revoked links cannot disclose a trip', async (t) => {
  const f = await fixture(t),
    share = await f.create(),
    waiting = await f.request(share);
  const other = await f.call('GET', `/v1/me/reservations/${f.reservation.id}/sharing`, 'recipient');
  assert.equal(other.statusCode, 404);
  const bad = await f.call('POST', '/v1/me/shared-trips/request-access', 'recipient', {
    token: 'x'.repeat(43),
  });
  assert.equal(bad.statusCode, 404);
  const invalid = await f.call('POST', '/v1/me/shared-trips/request-access', 'recipient', {
    token: 'x'.repeat(43),
    approved: true,
  });
  assert.equal(invalid.statusCode, 400);
  const withdrawn = await f.call('POST', `/v1/me/shared-trips/${waiting.id}/withdraw`, 'recipient');
  assert.equal(withdrawn.statusCode, 200, withdrawn.body);
  assert.equal(withdrawn.json().data.state, 'withdrawn');
  assert.equal(withdrawn.json().data.journey, null);
  const revoke = await f.call(
    'POST',
    `/v1/me/trip-shares/${share.id}/revoke`,
    'owner',
    undefined,
    share.editToken,
  );
  assert.equal(revoke.statusCode, 200, revoke.body);
  assert.equal(revoke.json().data.shareUrl, null);
  const row = (
    await f.owner.query('SELECT token_digest,token_ciphertext FROM app.trip_shares WHERE id=$1', [
      share.id,
    ])
  ).rows[0];
  assert.deepEqual(row, { token_digest: null, token_ciphertext: null });
  const oldToken = new URLSearchParams(new URL(share.shareUrl).hash.slice(1)).get('share')!;
  const old = await f.call('POST', '/v1/me/shared-trips/request-access', 'recipient', {
    token: oldToken,
  });
  assert.equal(old.statusCode, 404);
});

test('SHARE-03 individual revocation and current funding restrictions are checked before the live cache', async (t) => {
  const f = await fixture(t),
    share = await f.create(),
    waiting = await f.request(share);
  const pending = (await f.call('GET', `/v1/me/reservations/${f.reservation.id}/sharing`)).json()
    .data.share.requests[0];
  const approval = await f.call(
    'POST',
    `/v1/me/trip-share-access/${pending.id}/decision`,
    'owner',
    { decision: 'approve' },
    pending.editToken,
  );
  assert.equal(approval.statusCode, 200, approval.body);
  assert.equal(
    (await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'recipient')).json().data.state,
    'approved',
  );
  await f.owner.query(
    "INSERT INTO app.account_restrictions(user_id,reason,actor_user_id,review_at) VALUES($1,'fixture',$2,clock_timestamp()+interval '1 day')",
    [f.actor.userId, f.adminId],
  );
  const blocked = await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'recipient');
  assert.equal(blocked.statusCode, 200, blocked.body);
  assert.equal(blocked.json().data.journey, null);
  assert.equal(blocked.json().data.state, 'unavailable');
  const revoked = await f.call(
    'POST',
    `/v1/me/trip-share-access/${pending.id}/decision`,
    'owner',
    { decision: 'revoke' },
    approval.json().data.editToken,
  );
  assert.equal(revoked.statusCode, 200, revoked.body);
  const after = await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'recipient');
  assert.equal(after.json().data.state, 'revoked');
  assert.equal(after.json().data.journey, null);
});

test('SHARE-04 driver contact is owned, absent without assignment, and web metadata never widens other operations', async (t) => {
  const f = await fixture(t);
  const own = await f.call('GET', `/v1/me/reservations/${f.reservation.id}/driver-contact`);
  assert.equal(own.statusCode, 200, own.body);
  assert.deepEqual(own.json().data, {
    available: false,
    name: null,
    phone: null,
    reason: 'not_assigned',
  });
  const other = await f.call(
    'GET',
    `/v1/me/reservations/${f.reservation.id}/driver-contact`,
    'recipient',
  );
  assert.equal(other.statusCode, 404);
  const web = await f.call('GET', '/v1/me/notifications', 'recipient', undefined, undefined, true);
  assert.equal(web.statusCode, 400);
  await f.owner.query('UPDATE app.test_fin_sessions SET active=false WHERE user_id=$1', [
    f.actor.userId,
  ]);
  const expired = await f.call('POST', `/v1/me/reservations/${f.reservation.id}/sharing`);
  assert.ok([401, 403].includes(expired.statusCode), expired.body);
});

async function approve(f: Awaited<ReturnType<typeof fixture>>) {
  const share = await f.create(),
    waiting = await f.request(share);
  const request = (await f.call('GET', `/v1/me/reservations/${f.reservation.id}/sharing`)).json()
    .data.share.requests[0];
  const response = await f.call(
    'POST',
    `/v1/me/trip-share-access/${request.id}/decision`,
    'owner',
    { decision: 'approve' },
    request.editToken,
  );
  assert.equal(response.statusCode, 200, response.body);
  return { share, waiting, access: response.json().data };
}
async function assign(f: Awaited<ReturnType<typeof fixture>>) {
  const user = (await f.owner.query("INSERT INTO app.users(role) VALUES('driver') RETURNING id"))
    .rows[0].id;
  const driver = (
    await f.owner.query(
      "INSERT INTO app.drivers(user_id,name,phone) VALUES($1,'Assigned driver','+233241234567') RETURNING id",
      [user],
    )
  ).rows[0].id;
  await f.owner.query(
    "INSERT INTO app.driver_credentials(driver_id,driver_code,pin_hash) VALUES($1,'DR-ABCD',$2)",
    [driver, 'a'.repeat(64)],
  );
  const vehicle = (
    await f.owner.query(
      "INSERT INTO app.vehicles(plate,capacity) VALUES('SHARING 01',20) RETURNING id",
    )
  ).rows[0].id;
  await f.owner.query('UPDATE app.trips SET assigned_driver_id=$2,vehicle_id=$3 WHERE id=$1', [
    f.trip.id,
    driver,
    vehicle,
  ]);
  return { driver, user, vehicle };
}
test('SHARE-05 contact follows current assignment and shared snapshots end permanently with the journey', async (t) => {
  const f = await fixture(t),
    { waiting } = await approve(f),
    assigned = await assign(f);
  const contact = await f.call('GET', `/v1/me/reservations/${f.reservation.id}/driver-contact`);
  assert.equal(contact.statusCode, 200, contact.body);
  assert.equal(contact.json().data.phone, '+233241234567');
  await f.owner.query(
    "UPDATE app.trips SET status='active',started_at=clock_timestamp() WHERE id=$1",
    [f.trip.id],
  );
  const position = (
    await f.owner.query(
      `INSERT INTO app.trip_positions(trip_id,client_fix_id,captured_at,effective_captured_at,received_at,location,payload_digest)
    VALUES($1,gen_random_uuid(),statement_timestamp(),statement_timestamp(),statement_timestamp(),ST_SetSRID(ST_MakePoint(-0.2,5.6),4326),$2) RETURNING id`,
      [f.trip.id, 'b'.repeat(64)],
    )
  ).rows[0].id;
  await f.owner.query(
    `INSERT INTO app.trip_live_positions(trip_id,position_id,effective_captured_at,received_at,location)
    SELECT trip_id,id,effective_captured_at,received_at,location FROM app.trip_positions WHERE id=$1`,
    [position],
  );
  const live = await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'recipient');
  assert.equal(live.statusCode, 200, live.body);
  assert.equal(live.json().data.journey.live.state, 'live');
  assert.equal(live.json().data.journey.live.position.location.latitude, 5.6);
  assert.ok(!JSON.stringify(live.json().data).includes('+233'));
  await f.owner.query(
    "UPDATE app.trips SET status='completed',completed_at=clock_timestamp() WHERE id=$1",
    [f.trip.id],
  );
  const ended = await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'recipient');
  assert.equal(ended.json().data.state, 'ended');
  assert.equal(ended.json().data.journey, null);
  const after = await f.call('GET', `/v1/me/reservations/${f.reservation.id}/driver-contact`);
  assert.equal(after.json().data.available, false);
  assert.equal(
    (await f.owner.query('SELECT token_digest FROM app.trip_shares')).rows[0].token_digest,
    null,
  );
  assert.ok(assigned.driver);
});
test('SHARE-06 consent mutations do not wait for cross-user notification FK locks', async (t) => {
  const f = await fixture(t),
    share = await f.create();
  const c = await f.owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [f.actor.userId]);
    const waiting = await f.request(share);
    assert.equal(waiting.state, 'pending');
    await c.query('ROLLBACK');
    const access = (await f.call('GET', `/v1/me/reservations/${f.reservation.id}/sharing`)).json()
      .data.share.requests[0];
    await c.query('BEGIN');
    await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [f.other.userId]);
    const approved = await f.call(
      'POST',
      `/v1/me/trip-share-access/${access.id}/decision`,
      'owner',
      { decision: 'approve' },
      access.editToken,
    );
    assert.equal(approved.statusCode, 200, approved.body);
    await c.query('ROLLBACK');
    const notice = await f.call('GET', '/v1/me/notifications/unread-count', 'recipient');
    assert.equal(notice.statusCode, 200, notice.body);
    assert.equal(notice.json().data.unreadCount, 1);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
test('SHARE-07 cancellation scrubs invitations and old links cannot reopen the journey', async (t) => {
  const f = await fixture(t),
    { waiting, share } = await approve(f);
  await f.owner.query("UPDATE app.trips SET status='cancelled' WHERE id=$1", [f.trip.id]);
  const result = await f.call('GET', `/v1/me/shared-trips/${waiting.id}`, 'recipient');
  assert.equal(result.json().data.state, 'ended');
  assert.equal(result.json().data.journey, null);
  const old = await f.request(share).catch(() => null);
  assert.equal(old, null);
});

test('SHARE-08 sharing notices reach the correct account once through generic push hints', async (t) => {
  const f = await fixture(t);
  const account = new AccountService({
    pool: f.runtime,
    authorizeSession: f.dependencies.authorizeSession,
    deviceKey: Buffer.alloc(32, 2),
  });
  for (const [actor, token] of [
    [f.actor, 'sharing-owner-device'],
    [f.other, 'sharing-recipient-device'],
  ] as const) {
    await account.handle(
      actor,
      'registerDevice',
      { platform: 'android', token },
      undefined,
      randomUUID(),
    );
  }
  const sent: { token: string; notificationId: string; kind: string | undefined }[] = [];
  const push = new PushNotifications({
    pool: f.runtime,
    deviceKey: Buffer.alloc(32, 2),
    sender: {
      send: async (token, notificationId, _, kind) => {
        sent.push({ token, notificationId, kind });
        return 'accepted';
      },
    },
  });
  const share = await f.create();
  await f.request(share);
  await push.drain();
  await push.drain();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.token, 'sharing-owner-device');
  assert.equal(sent[0]!.kind, 'inbox_update');
  const access = (await f.call('GET', `/v1/me/reservations/${f.reservation.id}/sharing`)).json()
    .data.share.requests[0];
  const approved = await f.call(
    'POST',
    `/v1/me/trip-share-access/${access.id}/decision`,
    'owner',
    { decision: 'approve' },
    access.editToken,
  );
  assert.equal(approved.statusCode, 200, approved.body);
  await push.drain();
  assert.equal(sent.length, 2);
  assert.equal(sent[1]!.token, 'sharing-recipient-device');
  assert.equal(sent[1]!.kind, 'inbox_update');
  const revoked = await f.call(
    'POST',
    `/v1/me/trip-share-access/${access.id}/decision`,
    'owner',
    { decision: 'revoke' },
    approved.json().data.editToken,
  );
  assert.equal(revoked.statusCode, 200, revoked.body);
  await push.drain();
  await push.drain();
  assert.equal(sent.length, 3);
  assert.equal(sent[2]!.token, 'sharing-recipient-device');
  assert.equal(new Set(sent.map((x) => x.notificationId)).size, 3);
  const legacy = await f.call('GET', '/v1/me/notifications', 'recipient');
  assert.equal(legacy.statusCode, 200, legacy.body);
  assert.equal(
    legacy.json().data.length,
    0,
    'Older clients must not receive unknown notification kinds.',
  );
  const current = await f.call('GET', '/v1/me/notifications?includeSharing=true', 'recipient');
  assert.equal(current.statusCode, 200, current.body);
  assert.equal(current.json().data.length, 2);
});
