import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghanaPhone, MnotifySender, SmsSendError } from '../src/notifications/mnotify.js';

test('Ghana local and international numbers have one SMS identity', () => {
  for (const phone of ['024 123 4567', '233241234567', '+233241234567'])
    assert.equal(ghanaPhone(phone), '+233241234567');
  for (const phone of [
    '+15551234567',
    '241234567',
    '+2332412345678',
    '0301234567',
    '233301234567',
    '+233301234567',
  ])
    assert.throws(() => ghanaPhone(phone));
});

test('SMS explicit refusals differ from ambiguous responses and never leak provider bodies', async () => {
  for (const status of [400, 401, 402, 403, 404, 413, 422, 429, 500, 502, 408]) {
    const sender = new MnotifySender(
      'private-key',
      'TROTXI',
      false,
      (async () => new Response('private-key recipient PIN', { status })) as typeof fetch,
    );
    await assert.rejects(sender.send('0241234567', 'private PIN'), (error: unknown) => {
      assert.ok(error instanceof SmsSendError);
      assert.equal(error.outcome, [500, 502, 408].includes(status) ? 'unknown' : 'rejected');
      assert.ok(!error.message.includes('private'));
      return true;
    });
  }
  for (const [body, outcome] of [
    [{ summary: { total_sent: 0, total_rejected: 1 } }, 'rejected'],
    [{ status: 'error', code: 'undocumented-code' }, 'unknown'],
    [{ summary: { total_sent: 1, total_rejected: 0 } }, 'unknown'],
  ] as const) {
    const sender = new MnotifySender('private-key', 'TROTXI', false, (async () =>
      Response.json(body)) as typeof fetch);
    await assert.rejects(sender.send('0241234567', 'test'), (error: unknown) => {
      assert.ok(error instanceof SmsSendError);
      assert.equal(error.outcome, outcome);
      return true;
    });
  }
});
test('refusals carry a reason an operator can act on', async () => {
  // An empty cash wallet and an unapproved sender ID both refuse a send while
  // the SMS credit bundle still looks funded. Telling them apart is the whole
  // point: one needs a top-up, the other needs the sender ID fixed.
  for (const [status, reason] of [
    [401, 'unauthorized'],
    [402, 'wallet_empty'],
    [403, 'refused'],
    [400, 'refused'],
    [422, 'refused'],
    [429, 'rate_limited'],
    [500, 'server_error'],
    [408, 'server_error'],
  ] as const) {
    const sender = new MnotifySender(
      'private-key',
      'TROTXI',
      false,
      (async () => new Response('private-key recipient PIN', { status })) as typeof fetch,
    );
    await assert.rejects(sender.send('0241234567', 'private PIN'), (error: unknown) => {
      assert.ok(error instanceof SmsSendError);
      assert.equal(error.reason, reason);
      assert.ok(!error.message.includes('private'));
      return true;
    });
  }
  const refused = new MnotifySender('private-key', 'TROTXI', false, (async () =>
    Response.json({ summary: { total_sent: 0, total_rejected: 1 } })) as typeof fetch);
  await assert.rejects(refused.send('0241234567', 'test'), (error: unknown) => {
    assert.ok(error instanceof SmsSendError);
    assert.equal(error.reason, 'recipient_rejected');
    return true;
  });
  const odd = new MnotifySender('private-key', 'TROTXI', false, (async () =>
    Response.json({ status: 'error', code: 'undocumented-code' })) as typeof fetch);
  await assert.rejects(odd.send('0241234567', 'test'), (error: unknown) => {
    assert.ok(error instanceof SmsSendError);
    assert.equal(error.reason, 'unexpected_response');
    return true;
  });
  const offline = new MnotifySender('private-key', 'TROTXI', false, (async () => {
    throw new Error('connect ETIMEDOUT');
  }) as typeof fetch);
  await assert.rejects(offline.send('0241234567', 'test'), (error: unknown) => {
    assert.ok(error instanceof SmsSendError);
    assert.equal(error.reason, 'unreachable');
    assert.equal(error.outcome, 'unknown');
    return true;
  });
  const wrongNumber = new MnotifySender('private-key', 'TROTXI', false, (async () => {
    throw new Error('fetch should not run');
  }) as typeof fetch);
  await assert.rejects(wrongNumber.send('0441234567', 'test'), (error: unknown) => {
    assert.ok(error instanceof SmsSendError);
    assert.equal(error.reason, 'invalid_recipient');
    return true;
  });
});
test('mNotify sends exactly once as a plain SMS, billed to SMS credits', async () => {
  let calls = 0;
  const sender = new MnotifySender('test-key', 'TROTXI', false, (async (url, init) => {
    calls++;
    assert.equal(String(url), 'https://api.mnotify.com/api/sms/quick?key=test-key');
    assert.deepEqual(JSON.parse(String(init?.body)), {
      recipient: ['233241234567'],
      sender: 'TROTXI',
      message: 'test code',
      is_schedule: false,
    });
    return Response.json({
      code: '2000',
      status: 'success',
      summary: {
        _id: 'receipt',
        total_sent: 1,
        total_rejected: 0,
      },
    });
  }) as typeof fetch);
  assert.equal(await sender.send('0241234567', 'test code'), 'receipt');
  assert.equal(calls, 1);
});
test('an OTP deployment marks the send as OTP and still sends exactly once', async () => {
  let calls = 0;
  const sender = new MnotifySender('test-key', 'TROTXI', true, (async (_url, init) => {
    calls++;
    assert.deepEqual(JSON.parse(String(init?.body)), {
      recipient: ['233241234567'],
      sender: 'TROTXI',
      message: 'test code',
      is_schedule: false,
      sms_type: 'otp',
    });
    return Response.json({
      code: '2000',
      status: 'success',
      summary: { _id: 'receipt', total_sent: 1, total_rejected: 0 },
    });
  }) as typeof fetch);
  assert.equal(await sender.send('0241234567', 'test code'), 'receipt');
  assert.equal(calls, 1);
  // An empty cash wallet is a refusal to fix by topping up, not a lost reply.
  const unfunded = new MnotifySender(
    'test-key',
    'TROTXI',
    true,
    (async () => new Response(null, { status: 402 })) as typeof fetch,
  );
  await assert.rejects(unfunded.send('0241234567', 'test code'), (error: unknown) => {
    assert.ok(error instanceof SmsSendError);
    assert.equal(error.outcome, 'rejected');
    assert.equal(error.reason, 'wallet_empty');
    return true;
  });
});
test('uncertain SMS outcomes never retry or expose secrets', async () => {
  let calls = 0;
  const sender = new MnotifySender('private-key', 'TROTXI', false, (async () => {
    calls++;
    throw new Error('private-key 0241234567 OTP 123456');
  }) as typeof fetch);
  await assert.rejects(sender.send('0241234567', '123456'), (error: unknown) => {
    assert.ok(error instanceof SmsSendError);
    assert.equal(error.message, 'sms_delivery_unconfirmed');
    return true;
  });
  assert.equal(calls, 1);
});
