import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { CompactSign, SignJWT } from 'jose';
import { BoardingProofs } from '../src/boarding/proofs.js';

test('compact journey passes are small, authenticated, short-lived and independent of bus allocation', async () => {
  const key = randomBytes(32),
    proofs = new BoardingProofs(key);
  const binding = { userId: randomUUID(), reservationId: randomUUID(), tripId: randomUUID() };
  const now = new Date('2026-01-02T06:25:00Z');
  const pass = await proofs.issue(binding, now);
  assert.ok(pass.qrToken.length < 180);
  const decoded = await proofs.verify(pass.qrToken, now);
  assert.equal(decoded.userId, binding.userId);
  assert.equal(decoded.reservationId, binding.reservationId);
  assert.equal(decoded.tripId, undefined);
  const moved = await proofs.issue({ ...binding, tripId: randomUUID() }, now);
  assert.equal(pass.boardingCode, moved.boardingCode);
  assert.notEqual(pass.qrToken, moved.qrToken);
  await proofs.verify(pass.qrToken, new Date(now.getTime() + 64_000));
  for (const time of [now.getTime() - 6_000, now.getTime() + 65_000])
    await assert.rejects(proofs.verify(pass.qrToken, new Date(time)), {
      code: 'invalid_boarding_proof',
    });
  await assert.rejects(new BoardingProofs(randomBytes(32)).verify(pass.qrToken, now), {
    code: 'invalid_boarding_proof',
  });
  const parts = pass.qrToken.split('.');
  const payload = parts[1]!;
  parts[1] = (payload[0] === 'a' ? 'b' : 'a') + payload.slice(1);
  await assert.rejects(proofs.verify(parts.join('.'), now), { code: 'invalid_boarding_proof' });
  const malformed = await new CompactSign(Buffer.alloc(51))
    .setProtectedHeader({ alg: 'HS256', typ: 'tbp2' })
    .sign(key);
  await assert.rejects(proofs.verify(malformed, now), { code: 'invalid_boarding_proof' });
});

test('legacy boarding JWTs remain trip-bound and access tokens cannot become passes', async () => {
  const key = randomBytes(32),
    proofs = new BoardingProofs(key);
  const userId = randomUUID(),
    reservationId = randomUUID(),
    tripId = randomUUID();
  const now = new Date('2026-01-02T06:25:00Z');
  const issue = (audience: string) =>
    new SignJWT({ reservationId, tripId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(userId)
      .setIssuer('trotxi-replacement')
      .setAudience(audience)
      .setJti(randomUUID())
      .setIssuedAt(now.getTime() / 1000)
      .setExpirationTime(now.getTime() / 1000 + 60)
      .sign(key);
  const decoded = await proofs.verify(await issue('trotxi-boarding-pass'), now);
  assert.equal(decoded.tripId, tripId);
  assert.equal(decoded.userId, userId);
  await assert.rejects(proofs.verify(await issue('trotxi-access'), now), {
    code: 'invalid_boarding_proof',
  });
});
