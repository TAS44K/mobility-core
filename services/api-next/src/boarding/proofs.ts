import { createHmac, randomUUID } from 'node:crypto';
import { CompactSign, compactVerify, jwtVerify } from 'jose';
import { fail } from '../transport/errors.js';

const audience = 'trotxi-boarding-pass';
const issuer = 'trotxi-replacement';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const compactType = 'tbp2';
const uuidBytes = (value: string) => {
  if (!uuid.test(value)) throw new Error('Invalid boarding identity');
  return Buffer.from(value.replaceAll('-', ''), 'hex');
};
const readUuid = (bytes: Uint8Array) => {
  const hex = Buffer.from(bytes).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
export interface PassBinding {
  userId: string;
  reservationId: string;
  tripId: string;
}
export class BoardingProofs {
  constructor(private readonly key: Buffer) {
    if (!Buffer.isBuffer(key) || key.length !== 32)
      throw new Error('Dedicated 32-byte boarding proof key required');
  }
  digest(value: string) {
    return createHmac('sha256', this.key).update(value).digest('hex');
  }
  code(reservationId: string, tripId: string) {
    // A stable, scoped fallback, not a new code on every rotating QR. The key
    // never leaves the server; neither codes nor their low-entropy input hashes
    // are stored in command receipts. A collision is refused, never guessed.
    const bytes = createHmac('sha256', this.key).update(`code:${tripId}:${reservationId}`).digest();
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    return Array.from(bytes.subarray(0, 4), (b) => alphabet[b & 31]).join('');
  }
  journeyCode(reservationId: string) {
    const bytes = createHmac('sha256', this.key)
      .update(`journey-code:v2:${reservationId}`)
      .digest();
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    return Array.from(bytes.subarray(0, 4), (b) => alphabet[b & 31]).join('');
  }
  async issue(binding: PassBinding, now: Date) {
    const issued = Math.floor(now.getTime() / 1000),
      expires = issued + 60;
    // Standard HS256 JWS with a fixed, versioned binary payload. Three UUIDs
    // and an issuance time replace verbose JWT claims, making the QR much less
    // dense. Reservation identity survives Ops allocating a different bus run.
    const payload = Buffer.alloc(52);
    uuidBytes(binding.userId).copy(payload, 0);
    uuidBytes(binding.reservationId).copy(payload, 16);
    uuidBytes(randomUUID()).copy(payload, 32);
    payload.writeUInt32BE(issued, 48);
    const qrToken = await new CompactSign(payload)
      .setProtectedHeader({ alg: 'HS256', typ: compactType })
      .sign(this.key);
    return {
      reservationId: binding.reservationId,
      tripId: binding.tripId,
      qrToken,
      expiresAt: new Date(expires * 1000).toISOString(),
      boardingCode: this.journeyCode(binding.reservationId),
    };
  }
  async verify(token: string, now: Date) {
    try {
      const compact = await compactVerify(token, this.key, { algorithms: ['HS256'] });
      if (compact.protectedHeader.typ === compactType) {
        if (compact.payload.length !== 52) throw new Error('claims');
        const issued = Buffer.from(compact.payload).readUInt32BE(48);
        const current = Math.floor(now.getTime() / 1000);
        if (!Number.isFinite(current) || issued > current + 5 || current >= issued + 65)
          throw new Error('claims');
        return {
          userId: readUuid(compact.payload.subarray(0, 16)),
          reservationId: readUuid(compact.payload.subarray(16, 32)),
          jti: readUuid(compact.payload.subarray(32, 48)),
          tripId: undefined,
        };
      }
      // Existing apps may still display the previous, trip-bound 60-second
      // proof during rollout. Keep its original claim and scope checks.
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        audience,
        issuer,
        currentDate: now,
        clockTolerance: 5,
        requiredClaims: ['sub', 'jti', 'iat', 'exp', 'reservationId', 'tripId'],
      });
      const values = [payload.sub, payload.jti, payload.reservationId, payload.tripId];
      if (
        values.some((v) => typeof v !== 'string' || !uuid.test(v)) ||
        typeof payload.iat !== 'number' ||
        typeof payload.exp !== 'number' ||
        payload.exp - payload.iat !== 60 ||
        payload.iat > Math.floor(now.getTime() / 1000) + 5
      )
        throw new Error('claims');
      return {
        userId: payload.sub!,
        jti: payload.jti!,
        reservationId: payload.reservationId as string,
        tripId: payload.tripId as string,
      };
    } catch {
      fail(
        409,
        'invalid_boarding_proof',
        'Refresh the boarding pass or use another verification method.',
      );
    }
  }
}
