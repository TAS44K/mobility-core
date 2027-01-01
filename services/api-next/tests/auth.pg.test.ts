import { test, after } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createReplacementApp } from '../src/http/replacement.js';
import { AuthService } from '../src/auth/service.js';
import { PhoneOtp } from '../src/auth/phone-otp.js';
import { EmailAuth, purgeExpiredEmailAccess } from '../src/auth/email-auth.js';
import { StandbyService } from '../src/membership/standby.js';
import type { Purchases } from '../src/payments/purchases.js';
import type { OtpSender } from '../src/notifications/mnotify.js';
import { SmsSendError } from '../src/notifications/mnotify.js';
import type { AuthOptions } from '../src/auth/service.js';
import { GoogleIdTokenVerifier } from '../src/auth/id-token-verifier.google.js';
import { AppleIdTokenVerifier } from '../src/auth/id-token-verifier.apple.js';
import { hashDriverPin } from '../src/auth/driver-pin.js';
import { hashToken, providerTokenBox } from '../src/auth/credentials.js';
import { TransactionalEmail } from '../src/notifications/email.js';
import { bootstrapSuperadmin } from '../src/auth/ops-bootstrap.js';
import { AccountService } from '../src/account/service.js';
import { ErasureJournal } from '../src/account/erasure-journal.js';
import { ErasureRecovery } from '../src/account/erasure-recovery.js';
import { MemoryErasureStore } from './helpers/erasure-store.js';
import { TransportError } from '../src/transport/errors.js';
import { currentCommuterTermsVersion, currentDriverTermsVersion } from '../src/auth/terms.js';
import type { PasskeyRelyingParty } from '../src/auth/passkeys.js';
import { grantRuntime, readMigrations } from '../src/db/migrate.js';
import { migratedTemplates } from './helpers/migrated-template.js';

const value = process.env.HARNESS_ADMIN_DATABASE_URL;
if (!value || process.env.HARNESS_ALLOW_CREATE_DATABASES !== '1')
  throw new Error('Disposable PostgreSQL required; auth tests never skip');
const url = new URL(value);
if (
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.pathname !== '/postgres' ||
  url.search ||
  url.hash
)
  throw new Error('Only disposable loopback postgres admin database is allowed');
const admin = new pg.Pool({ connectionString: url.href, max: 3, connectionTimeoutMillis: 3000 });
const migrations = await readMigrations(fileURLToPath(new URL('../migrations/', import.meta.url)));
const run = randomBytes(5).toString('hex'),
  owned: string[] = [],
  roles: string[] = [],
  evidence: string[] = [];
const templates = migratedTemplates(admin, url, migrations, run, (name) => owned.push(name));
let serial = 0;
const pair = await generateKeyPair('RS256'),
  jwk = await exportJWK(pair.publicKey);
const keys = createLocalJWKSet({ keys: [{ ...jwk, kid: 'auth-pg' }] });
const pinSecret = 'auth-pg-pin-secret'.repeat(3),
  encryptionKey = Buffer.alloc(32, 7);
const access = {
  secret: Buffer.alloc(32, 8),
  issuer: 'auth-pg-issuer',
  audience: 'auth-pg-access',
  ttlSeconds: 900,
};
const google = new GoogleIdTokenVerifier('web-client', keys),
  apple = new AppleIdTokenVerifier(['ios-client'], keys);
const testPasskeys: PasskeyRelyingParty = {
  registrationOptions: async ({ userId, userName, displayName, credentials }) => ({
    rp: { id: 'localhost', name: 'Trotxi Ops' },
    user: { id: Buffer.from(userId).toString('base64url'), name: userName, displayName },
    challenge: randomBytes(32).toString('base64url'),
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    timeout: 300_000,
    excludeCredentials: credentials.map((credential) => ({
      id: credential.id,
      type: 'public-key',
      transports: credential.transports,
    })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    attestation: 'none',
  }),
  verifyRegistration: async (response, challenge) => {
    if (response.response.clientDataJSON !== challenge) throw new Error('wrong challenge');
    return {
      id: response.id,
      publicKey: Buffer.alloc(64, 1),
      counter: 0,
      transports: response.response.transports,
      deviceType: 'multiDevice',
      backedUp: true,
    };
  },
  authenticationOptions: async (credentials) => ({
    challenge: randomBytes(32).toString('base64url'),
    timeout: 300_000,
    rpId: 'localhost',
    allowCredentials: credentials.map((credential) => ({
      id: credential.id,
      type: 'public-key',
      transports: credential.transports,
    })),
    userVerification: 'required',
  }),
  verifyAuthentication: async (response, challenge, credential) => {
    if (
      response.id !== credential.id ||
      response.response.clientDataJSON !== challenge ||
      response.response.signature === 'YmFk'
    )
      throw new Error('invalid assertion');
    return { newCounter: credential.counter + 1, deviceType: 'multiDevice', backedUp: true };
  },
};
async function identityToken(
  subject: string,
  provider = 'google',
  claims: Record<string, unknown> = {},
) {
  return new SignJWT({ email: 'same-email@example.invalid', email_verified: true, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'auth-pg' })
    .setSubject(subject)
    .setIssuer(provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com')
    .setAudience(provider === 'apple' ? 'ios-client' : 'web-client')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(pair.privateKey);
}
after(async () => {
  try {
    for (const name of owned) await admin.query(`DROP DATABASE "${name}"`);
    for (const role of roles) await admin.query(`DROP ROLE "${role}"`);
    if (process.env.EVIDENCE_DIR) {
      await mkdir(process.env.EVIDENCE_DIR, { recursive: true });
      await writeFile(
        resolve(process.env.EVIDENCE_DIR, 'auth-metadata.json'),
        JSON.stringify(
          {
            kind: 'replacement-auth-http-postgres-not-provider-sandbox',
            providerBoundary:
              'Real JOSE signature/audience/nonce verification with locally generated test JWKS. Apple code exchange test adapter; no external account or staging call.',
            bookingBoundary:
              'Explicit throwing test coordinator. Real booking adapter remains required before startup.',
            migrations: migrations.map(({ name, sha256 }) => ({ name, sha256 })),
            evidence,
            cleanedDatabases: owned,
            cleanedRoles: roles,
          },
          null,
          2,
        ) + '\n',
      );
    }
  } finally {
    await admin.end();
  }
});
test('PHONE-01: verified phone creates a separate commuter, never adopts Google profile or funding', async (t) => {
  const sent: string[] = [];
  const { owner, request, sign } = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, code) => {
        sent.push(code);
        return 'test-receipt';
      },
    },
  );
  const googleAccount = await sign('phone-profile-google');
  await owner.query('UPDATE app.users SET phone=$1 WHERE id=$2', [
    '+233241234567',
    googleAccount.account.id,
  ]);
  const requested = await request('POST', '/v1/auth/phone/request', { phone: '0241234567' });
  assert.equal(requested.statusCode, 200, requested.body);
  const { challengeId } = requested.json().data;
  const code = sent[0]!;
  const stored = (
    await owner.query('SELECT * FROM app.phone_otp_challenges WHERE id=$1', [challengeId])
  ).rows[0];
  assert.ok(!JSON.stringify(stored).includes('241234567'));
  assert.notEqual(stored.code_hash, code);
  const verified = await request('POST', '/v1/auth/phone/verify', { challengeId, code });
  assert.equal(verified.statusCode, 200, verified.body);
  const account = verified.json().data.account;
  assert.notEqual(account.id, googleAccount.account.id);
  assert.equal(account.role, 'commuter');
  assert.equal(account.phone, '+233241234567');
  assert.equal(
    (
      await owner.query('SELECT count(*)::int AS n FROM app.memberships WHERE user_id=$1', [
        account.id,
      ])
    ).rows[0].n,
    0,
  );
  const replay = await request('POST', '/v1/auth/phone/verify', { challengeId, code });
  assert.equal(replay.statusCode, 401, replay.body);
  const scrubbed = (
    await owner.query('SELECT * FROM app.phone_otp_challenges WHERE id=$1', [challengeId])
  ).rows[0];
  assert.equal(scrubbed.code_hash, null);
  assert.equal(scrubbed.phone_ciphertext, null);
  assert.equal(
    (await request('POST', '/v1/auth/phone/request', { phone: '+233241234567' })).statusCode,
    429,
  );
});

test('PHONE-PASSWORD-01: phone proof completes named signup, contact proof enables recovery', async (t) => {
  const signupPassword = 'vN4e7q';
  let code = '';
  const f = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const requested = data(
    await f.request('POST', '/v1/auth/phone/request', { phone: '0241234567' }),
  );
  const temporary = data(
    await f.request('POST', '/v1/auth/phone/verify', {
      challengeId: requested.challengeId,
      code,
    }),
  );
  assert.equal(temporary.account.phoneRegistrationPending, true);
  assert.equal(
    (await f.request('GET', '/v1/me', undefined, temporary.accessToken)).statusCode,
    200,
  );
  const beforeRegistration = await f.request(
    'GET',
    '/v1/me/verification',
    undefined,
    temporary.accessToken,
  );
  assert.equal(beforeRegistration.json().error.code, 'registration_required');
  const registration = {
    firstName: 'Ama',
    otherNames: 'Akua',
    lastName: 'Mensah',
    email: 'ama@outlook.com',
    password: signupPassword,
  };
  assert.equal(
    (await f.request('POST', '/v1/me/phone-registration', registration, temporary.accessToken))
      .statusCode,
    400,
  );
  data(
    await f.request(
      'POST',
      '/v1/me/phone-registration',
      {
        ...registration,
        acceptedTerms: true,
        termsVersion: '2026-11-22',
      },
      temporary.accessToken,
    ),
    204,
  );
  assert.equal(
    (await f.request('GET', '/v1/me', undefined, temporary.accessToken)).statusCode,
    401,
  );
  assert.equal(
    (
      await f.request('POST', '/v1/auth/phone/password', {
        phone: '0241234567',
        password: 'wrong password',
      })
    ).statusCode,
    401,
  );
  const signed = data(
    await f.request('POST', '/v1/auth/phone/password', {
      phone: '0241234567',
      password: signupPassword,
    }),
  );
  assert.equal(signed.account.displayName, 'Ama Akua Mensah');
  assert.equal(signed.account.phoneRegistrationPending, false);
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT terms_version,channel FROM app.terms_acceptances WHERE user_id=$1',
        [signed.account.id],
      )
    ).rows,
    [{ terms_version: '2026-11-22', channel: 'commuter_phone_signup' }],
  );
  const fixture = await f.owner.connect();
  try {
    await fixture.query('BEGIN');
    await fixture.query('SET LOCAL session_replication_role=replica');
    await fixture.query(
      "UPDATE app.phone_otp_challenges SET created_at=created_at-interval '61 seconds',expires_at=expires_at-interval '61 seconds'",
    );
    await fixture.query('COMMIT');
  } finally {
    fixture.release();
  }
  const secondCode = data(
    await f.request('POST', '/v1/auth/phone/request', {
      phone: '0241234567',
    }),
  );
  const otpSignIn = await f.request('POST', '/v1/auth/phone/verify', {
    challengeId: secondCode.challengeId,
    code,
  });
  assert.equal(otpSignIn.statusCode, 409);
  assert.equal(otpSignIn.json().error.code, 'password_required');
  const contact = data(
    await f.request('GET', '/v1/me/email-access', undefined, signed.accessToken),
  );
  assert.equal(contact.emailVerified, false);
  assert.equal(contact.passwordEnabled, true);
  const token = await emailToken(f);
  assert.equal(
    (
      await f.request('POST', '/v1/auth/email/complete', {
        token,
        password: 'not a reset password',
      })
    ).statusCode,
    400,
  );
  data(await f.request('POST', '/v1/auth/email/verify', { token }), 204);
  assert.equal(
    data(await f.request('GET', '/v1/me/email-access', undefined, signed.accessToken))
      .emailVerified,
    true,
  );
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=created_at-interval '2 minutes'",
  );
  data(await f.request('POST', '/v1/auth/email/reset', { email: 'ama@outlook.com' }));
  const resetToken = await emailToken(f);
  data(
    await f.request('POST', '/v1/auth/email/complete', {
      token: resetToken,
      password: 'New correct horse trotxi battery1!',
    }),
    204,
  );
  assert.equal(
    (
      await f.request('POST', '/v1/auth/phone/password', {
        phone: '0241234567',
        password: signupPassword,
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await f.request('POST', '/v1/auth/phone/password', {
        phone: '0241234567',
        password: 'New correct horse trotxi battery1!',
      })
    ).statusCode,
    200,
  );
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    signed.account.id,
  ]);
  const replacementChallenge = data(
    await f.request('POST', '/v1/auth/phone/request', { phone: '0247654321' }),
  );
  const replacement = data(
    await f.request('POST', '/v1/auth/phone/verify', {
      challengeId: replacementChallenge.challengeId,
      code,
    }),
  );
  data(
    await f.request(
      'POST',
      '/v1/me/phone-registration',
      {
        firstName: 'New',
        lastName: 'Rider',
        email: 'ama@outlook.com',
        password: signupPassword,
        acceptedTerms: true,
        termsVersion: '2026-11-22',
      },
      replacement.accessToken,
    ),
    204,
  );
  const emails = (
    await f.owner.query('SELECT user_id,email FROM app.email_credentials ORDER BY user_id')
  ).rows;
  assert.equal(emails.find((row) => row.user_id === signed.account.id)?.email, null);
  assert.equal(
    emails.find((row) => row.user_id === replacement.account.id)?.email,
    'ama@outlook.com',
  );
});

async function phoneSignup(t: TestContext) {
  let code = '';
  const f = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const phone = '0241234567';
  const { challengeId } = data(await f.request('POST', '/v1/auth/phone/request', { phone }));
  const temporary = data(await f.request('POST', '/v1/auth/phone/verify', { challengeId, code }));
  data(
    await f.request(
      'POST',
      '/v1/me/phone-registration',
      { ...emailRegistration, password: emailPassword },
      temporary.accessToken,
    ),
    204,
  );
  const signIn = async () =>
    data(
      await f.request('POST', '/v1/auth/phone/password', {
        phone,
        password: emailPassword,
      }),
    );
  const signed = await signIn();
  const edit = (email: string) =>
    f.request('POST', '/v1/me/email-access/link', { email }, signed.accessToken);
  const status = async () =>
    data(await f.request('GET', '/v1/me/email-access', undefined, signed.accessToken));
  const resend = async () =>
    data(await f.request('POST', '/v1/me/email-access/verify', undefined, signed.accessToken))
      .message;
  const age = () =>
    f.owner.query(
      "UPDATE app.email_auth_challenges SET created_at=created_at-interval '2 minutes'",
    );
  return { f, signed, signIn, edit, status, resend, age };
}

test('phone contact correction invalidates the typo even during the resend cooldown', async (t) => {
  const { f, edit, status, signIn, age, resend } = await phoneSignup(t);
  const old = await emailToken(f);
  const corrected = 'corrected@example.com';
  assert.match(data(await edit('Corrected@example.com')).message, /wait a minute/i);
  assert.deepEqual(await status(), {
    email: corrected,
    emailVerified: false,
    passwordEnabled: true,
  });
  assert.equal((await f.request('POST', '/v1/auth/email/verify', { token: old })).statusCode, 400);
  assert.equal((await signIn()).account.email ?? null, null);
  data(await f.request('POST', '/v1/auth/email/reset', { email: corrected }));
  await f.emailDelivered();
  assert.equal(f.sentEmails.length, 1);
  await age();
  assert.match(await resend(), /inbox/i);
  const token = await emailToken(f);
  assert.equal(f.sentEmails.length, 2);
  data(await f.request('POST', '/v1/auth/email/verify', { token }), 204);
  assert.equal((await signIn()).account.email, corrected);
  assert.equal((await edit('again@example.com')).json().error.code, 'email_already_linked');
  assert.match(await resend(), /already verified/i);
});

test('a recent phone signup can correct its address without setting another password', async (t) => {
  const { f, edit, age, status } = await phoneSignup(t);
  const old = await emailToken(f);
  await age();
  await f.owner.query("INSERT INTO app.users(role,email) VALUES ('commuter','taken@example.com')");
  assert.equal((await edit('taken@example.com')).json().error.code, 'email_unavailable');
  assert.equal((await status()).email, emailRegistration.email);
  assert.match(data(await edit('corrected@example.com')).message, /inbox/i);
  const token = await emailToken(f);
  assert.equal(f.sentEmails.length, 2);
  assert.equal((await f.request('POST', '/v1/auth/email/verify', { token: old })).statusCode, 400);
  data(await f.request('POST', '/v1/auth/email/verify', { token }), 204);
  assert.equal((await status()).emailVerified, true);
});

test('contact resends explain both limits and stale sessions cannot correct an email', async (t) => {
  const { f, edit, age, status, resend, signed } = await phoneSignup(t);
  await f.emailDelivered();
  assert.match(await resend(), /wait a minute/i);
  for (let i = 0; i < 4; i++) {
    await age();
    assert.match(await resend(), /inbox/i);
  }
  await age();
  assert.match(await resend(), /hour/i);
  await f.emailDelivered();
  assert.equal(f.sentEmails.length, 5);
  await f.owner.query(
    "UPDATE app.auth_sessions SET created_at=clock_timestamp()-interval '16 minutes' WHERE user_id=$1",
    [signed.account.id],
  );
  assert.equal((await edit('corrected@example.com')).json().error.code, 'recent_signin_required');
  assert.equal((await status()).email, emailRegistration.email);
});

test('PHONE-RESET-01: a phone code sets a new password without a verified email', async (t) => {
  let code = '';
  const f = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const phone = '0241234567';
  const ask = async (number = phone) => {
    // The send limits are covered elsewhere. Age out the one-minute gap here.
    const c = await f.owner.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role=replica');
      await c.query(
        "UPDATE app.phone_otp_challenges SET created_at=created_at-interval '61 seconds',expires_at=expires_at-interval '61 seconds'",
      );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
    return data(await f.request('POST', '/v1/auth/phone/request', { phone: number })).challengeId;
  };
  const reset = (challengeId: string, password: string, guess = code) =>
    f.request('POST', '/v1/auth/phone/reset', { challengeId, code: guess, password });
  const signIn = (password: string) =>
    f.request('POST', '/v1/auth/phone/password', { phone, password });

  // An unknown number proves itself, creates nothing and learns nothing more.
  const unknown = await reset(await ask(), 'first password');
  assert.equal(unknown.statusCode, 409);
  assert.equal(unknown.json().error.code, 'phone_password_not_set');
  assert.equal(
    (await f.owner.query("SELECT count(*)::int n FROM app.auth_identities WHERE provider='phone'"))
      .rows[0].n,
    0,
  );

  // A half-finished signup has no password to reset.
  const temporary = data(
    await f.request('POST', '/v1/auth/phone/verify', { challengeId: await ask(), code }),
  );
  assert.equal((await reset(await ask(), 'second password')).statusCode, 409);
  data(
    await f.request(
      'POST',
      '/v1/me/phone-registration',
      {
        firstName: 'Ama',
        lastName: 'Mensah',
        email: 'ama@outlook.com',
        password: 'old password',
        acceptedTerms: true,
        termsVersion: '2026-11-22',
      },
      temporary.accessToken,
    ),
    204,
  );
  const before = data(await signIn('old password'));
  assert.equal(
    data(await f.request('GET', '/v1/me/email-access', undefined, before.accessToken))
      .emailVerified,
    false,
  );

  const challengeId = await ask();
  const wrong = code === '000000' ? '000001' : '000000';
  const refused = await reset(challengeId, 'new password', wrong);
  assert.equal(refused.statusCode, 401);
  assert.equal(refused.json().error.code, 'invalid_otp');
  assert.equal(
    (
      await f.owner.query('SELECT attempts FROM app.phone_otp_challenges WHERE id=$1', [
        challengeId,
      ])
    ).rows[0].attempts,
    1,
    'a wrong guess must survive the refusal',
  );
  assert.equal((await signIn('old password')).statusCode, 200);

  data(await reset(challengeId, 'new password'), 204);
  assert.equal((await reset(challengeId, 'another password')).statusCode, 401);
  assert.equal(
    (await f.request('GET', '/v1/me', undefined, before.accessToken)).statusCode,
    401,
    'every earlier session is signed out',
  );
  assert.equal((await signIn('old password')).statusCode, 401);
  const after = data(await signIn('new password'));
  assert.equal(after.account.id, before.account.id);
  assert.equal(
    (
      await f.owner.query(
        "SELECT count(*)::int n FROM app.email_outbox WHERE kind='commuter_password_changed'",
      )
    ).rows[0].n,
    0,
    'an address nobody verified gets no account news',
  );

  // A verified address hears about the next change.
  await f.owner.query(
    'UPDATE app.email_credentials SET verified_at=clock_timestamp() WHERE user_id=$1',
    [after.account.id],
  );
  data(await reset(await ask(), 'third password'), 204);
  assert.equal(
    (
      await f.owner.query(
        "SELECT count(*)::int n FROM app.email_outbox WHERE kind='commuter_password_changed'",
      )
    ).rows[0].n,
    1,
  );
  const short = await reset(randomUUID(), 'tiny');
  assert.equal(short.statusCode, 400);
});

test('PHONE-02: five incorrect guesses commit and exhaust the challenge', async (t) => {
  let code = '';
  const { owner, request } = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const requested = await request('POST', '/v1/auth/phone/request', { phone: '0241234567' });
  assert.equal(requested.statusCode, 200, requested.body);
  const { challengeId } = requested.json().data;
  const wrong = code === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) {
    assert.equal(
      (await request('POST', '/v1/auth/phone/verify', { challengeId, code: wrong })).statusCode,
      401,
    );
  }
  assert.equal(
    (await owner.query('SELECT attempts FROM app.phone_otp_challenges WHERE id=$1', [challengeId]))
      .rows[0].attempts,
    5,
  );
  assert.equal(
    (await request('POST', '/v1/auth/phone/verify', { challengeId, code })).statusCode,
    401,
  );
  assert.equal(
    (await owner.query("SELECT count(*)::int AS n FROM app.auth_identities WHERE provider='phone'"))
      .rows[0].n,
    0,
  );
});

test('PHONE-03: expired, uncertain-send and wrong-client challenges cannot sign in', async (t) => {
  let code = '',
    reject = false;
  const { owner, request } = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        if (reject) throw new Error('uncertain provider response');
        return 'test-receipt';
      },
    },
  );
  assert.equal(
    (
      await request('POST', '/v1/auth/phone/request', { phone: '0241234567' }, undefined, {
        'x-trotxi-client': 'ops',
      })
    ).statusCode,
    403,
  );
  const requested = await request('POST', '/v1/auth/phone/request', { phone: '0241234567' });
  const { challengeId } = requested.json().data;
  // Owner-only test clock fixture. The runtime cannot alter an OTP's lifetime.
  const fixture = await owner.connect();
  try {
    await fixture.query('BEGIN');
    await fixture.query('SET LOCAL session_replication_role=replica');
    await fixture.query(
      "UPDATE app.phone_otp_challenges SET created_at=statement_timestamp()-interval '6 minutes', expires_at=statement_timestamp()-interval '1 minute' WHERE id=$1",
      [challengeId],
    );
    await fixture.query('COMMIT');
  } finally {
    fixture.release();
  }
  assert.equal(
    (await request('POST', '/v1/auth/phone/verify', { challengeId, code })).statusCode,
    401,
  );
  reject = true;
  const failed = await request('POST', '/v1/auth/phone/request', { phone: '0541234567' });
  assert.equal(failed.statusCode, 503, failed.body);
  const row = (await owner.query("SELECT * FROM app.phone_otp_challenges WHERE state='failed'"))
    .rows[0];
  assert.equal(row.code_hash, null);
  assert.equal(row.phone_ciphertext, null);
  assert.equal(
    (await request('POST', '/v1/auth/phone/verify', { challengeId: row.id, code })).statusCode,
    401,
  );
});

test('PHONE-05: rolling source budget is shared, atomic and cannot trust a caller forwarding header', async (t) => {
  let sends = 0;
  const f = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async () => {
        sends++;
        return 'provider-receipt';
      },
    },
  );
  const first = await f.request('POST', '/v1/auth/phone/request', { phone: '0241000001' });
  assert.equal(first.statusCode, 200, first.body);
  const row = (await f.owner.query('SELECT * FROM app.phone_otp_challenges')).rows[0];
  assert.ok(!JSON.stringify(row).includes('127.0.0.1'));
  // Forty-nine charged attempts on this source. The last two requests really
  // contend through the HTTP/service path, not through a fake budget callback.
  await f.owner.query(
    `INSERT INTO app.phone_otp_challenges(id,phone_hash,source_hash,created_at,expires_at,state)
    SELECT gen_random_uuid(),repeat(md5(n::text),2),$1,statement_timestamp(),statement_timestamp()+interval '5 minutes','failed'
    FROM generate_series(1,48) n`,
    [row.source_hash],
  );
  const results = await Promise.all(
    ['0241000002', '0241000003'].map((phone) =>
      f.request('POST', '/v1/auth/phone/request', { phone }),
    ),
  );
  assert.deepEqual(results.map((res) => res.statusCode).sort(), [200, 429]);
  assert.equal(
    results.find((res) => res.statusCode === 429)!.json().error.code,
    'phone_source_limited',
  );
  assert.equal(sends, 2);
  const forged = await f.request(
    'POST',
    '/v1/auth/phone/request',
    { phone: '0241000004' },
    undefined,
    { 'x-forwarded-for': '192.0.2.99' },
  );
  assert.equal(forged.statusCode, 429);
  const other = await f.request(
    'POST',
    '/v1/auth/phone/request',
    { phone: '0241000005' },
    undefined,
    {},
    '192.0.2.10',
  );
  assert.equal(other.statusCode, 200, other.body);
  assert.equal(sends, 3);
  await assert.rejects(
    f.owner.query("UPDATE app.phone_otp_challenges SET source_hash=repeat('a',64)"),
    /phone_otp_immutable/,
  );
});

test('PHONE-06: landlines spend no SMS budget; explicit rejection has a safe, distinct error', async (t) => {
  let sends = 0;
  const f = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async () => {
        sends++;
        throw new SmsSendError('rejected');
      },
    },
  );
  const landline = await f.request('POST', '/v1/auth/phone/request', { phone: '0301234567' });
  assert.equal(landline.statusCode, 400);
  assert.equal(landline.json().error.code, 'invalid_phone');
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.phone_otp_challenges')).rows[0].n,
    0,
  );
  assert.equal(sends, 0);
  const rejected = await f.request('POST', '/v1/auth/phone/request', { phone: '0241000006' });
  assert.equal(rejected.statusCode, 503, rejected.body);
  assert.equal(rejected.json().error.code, 'sms_delivery_rejected');
  assert.equal(sends, 1);
  const row = (await f.owner.query('SELECT * FROM app.phone_otp_challenges')).rows[0];
  assert.equal(row.state, 'failed');
  assert.equal(row.code_hash, null);
  assert.equal(row.phone_ciphertext, null);
});

test('PHONE-04: concurrent verification consumes once; later OTP reopens the same phone account', async (t) => {
  let code = '';
  const { owner, runtime, request } = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const first = await request('POST', '/v1/auth/phone/request', { phone: '0241234567' });
  assert.equal(first.statusCode, 200, first.body);
  const { challengeId } = first.json().data;
  const race = await Promise.all(
    [1, 2].map(() => request('POST', '/v1/auth/phone/verify', { challengeId, code })),
  );
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [200, 401]);
  const accountId = race.find((r) => r.statusCode === 200)!.json().data.account.id;
  await assert.rejects(
    runtime.query('UPDATE app.phone_otp_challenges SET attempts=0 WHERE id=$1', [challengeId]),
    /phone_otp_immutable/,
  );
  await assert.rejects(
    runtime.query(
      "UPDATE app.phone_otp_challenges SET created_at=created_at-interval '1 day' WHERE id=$1",
      [challengeId],
    ),
    /phone_otp_immutable/,
  );
  await assert.rejects(
    runtime.query('DELETE FROM app.phone_otp_challenges WHERE id=$1', [challengeId]),
    /phone_otp_window_live/,
  );
  const fixture = await owner.connect();
  try {
    await fixture.query('BEGIN');
    await fixture.query('SET LOCAL session_replication_role=replica');
    await fixture.query(
      "UPDATE app.phone_otp_challenges SET created_at=created_at-interval '61 seconds',expires_at=expires_at-interval '61 seconds' WHERE id=$1",
      [challengeId],
    );
    await fixture.query('COMMIT');
  } finally {
    fixture.release();
  }
  const second = await request('POST', '/v1/auth/phone/request', { phone: '+233241234567' });
  assert.equal(second.statusCode, 200, second.body);
  const again = await request('POST', '/v1/auth/phone/verify', {
    challengeId: second.json().data.challengeId,
    code,
  });
  assert.equal(again.statusCode, 200, again.body);
  assert.equal(again.json().data.account.id, accountId);
  assert.equal(
    (await owner.query("SELECT count(*)::int AS n FROM app.auth_identities WHERE provider='phone'"))
      .rows[0].n,
    1,
  );
});

test('KYC-01: Google commuter upgrades the same account by OTP without creating a phone sign-in identity', async (t) => {
  let code = '';
  const { owner, request, sign } = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const rider = await sign('kyc-google-upgrade');
  await owner.query(
    "UPDATE app.users SET first_name='Test',last_name='Rider',display_name='Test Rider' WHERE id=$1",
    [rider.account.id],
  );
  const before = await request('GET', '/v1/me/verification', undefined, rider.accessToken);
  assert.equal(before.statusCode, 200, before.body);
  assert.equal(before.json().data.standbyEligible, false);
  const started = await request(
    'POST',
    '/v1/me/phone-verification/start',
    { phone: '0241234567' },
    rider.accessToken,
  );
  assert.equal(started.statusCode, 200, started.body);
  const confirmed = await request(
    'POST',
    '/v1/me/phone-verification/confirm',
    { challengeId: started.json().data.challengeId, code },
    rider.accessToken,
  );
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  assert.equal(confirmed.json().data.status, 'verified');
  const after = await request('GET', '/v1/me/verification', undefined, rider.accessToken);
  assert.equal(after.json().data.phone.status, 'verified');
  assert.equal(after.json().data.standbyEligible, true);
  assert.equal(
    (await owner.query("SELECT count(*)::int AS n FROM app.auth_identities WHERE provider='phone'"))
      .rows[0].n,
    0,
  );
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 1);
  const replay = await request(
    'POST',
    '/v1/me/phone-verification/confirm',
    { challengeId: started.json().data.challengeId, code },
    rider.accessToken,
  );
  assert.equal(replay.statusCode, 401, replay.body);
});

test('KYC-02: account-bound code cannot be redeemed by another signed-in rider', async (t) => {
  let code = '';
  const { request, sign } = await setup(
    t,
    1000,
    {},
    {
      sendOtp: async (_phone, otp) => {
        code = otp;
        return 'test-receipt';
      },
    },
  );
  const first = await sign('kyc-first');
  const second = await sign('kyc-second');
  const started = await request(
    'POST',
    '/v1/me/phone-verification/start',
    { phone: '0241234567' },
    first.accessToken,
  );
  assert.equal(started.statusCode, 200, started.body);
  const challengeId = started.json().data.challengeId;
  const wrongOwner = await request(
    'POST',
    '/v1/me/phone-verification/confirm',
    { challengeId, code },
    second.accessToken,
  );
  assert.equal(wrongOwner.statusCode, 401, wrongOwner.body);
  const rightOwner = await request(
    'POST',
    '/v1/me/phone-verification/confirm',
    { challengeId, code },
    first.accessToken,
  );
  assert.equal(rightOwner.statusCode, 200, rightOwner.body);
});

test('KYC-03: verified new rider joins standby, Ops offers, and rider can withdraw', async (t) => {
  const { owner, runtime, request, sign } = await setup(t);
  const rider = await sign('standby-rider');
  assert.equal(
    (await request('GET', '/v1/me/verification', undefined, rider.accessToken)).statusCode,
    200,
  );
  const riderId = rider.account.id as string;
  await owner.query(
    "UPDATE app.users SET first_name='Test',last_name='Rider',display_name='Test Rider' WHERE id=$1",
    [riderId],
  );
  const adminId = randomUUID();
  await owner.query(
    "INSERT INTO app.users(id,role,display_name) VALUES ($1,'admin','Pilot admin')",
    [adminId],
  );
  const standby = new StandbyService({
    pool: runtime,
    authorizeSession: async () => {},
    purchases: {} as Purchases,
    cursorSecret: Buffer.alloc(32, 6),
  });
  const riderActor = { userId: riderId, sessionId: randomUUID() };
  const adminActor = { userId: adminId, sessionId: randomUUID() };
  await assert.rejects(
    standby.join(riderActor, {}),
    (error: any) => error?.code === 'phone_verification_required',
  );
  await owner.query(
    `INSERT INTO app.commuter_phone_verifications(user_id,phone_hash,last_four,verified_at,method)
     VALUES ($1,$2,'4567',clock_timestamp(),'account_upgrade')`,
    [riderId, 'a'.repeat(64)],
  );
  const one = async (sql: string, params: unknown[] = []) =>
    (await owner.query(sql + ' RETURNING id', params)).rows[0].id as string;
  const route = await one("INSERT INTO app.routes(name) VALUES ('Standby corridor')");
  const stop = await one(
    "INSERT INTO app.stops(name,latitude,longitude) VALUES ('Pilot stop',5.6,-0.2)",
  );
  const legs: Record<string, string>[] = [];
  for (const direction of ['outbound', 'return']) {
    const pattern = await one('INSERT INTO app.route_patterns(route_id,direction) VALUES ($1,$2)', [
      route,
      direction,
    ]);
    const version = await one(
      'INSERT INTO app.route_pattern_versions(pattern_id,revision) VALUES ($1,1)',
      [pattern],
    );
    const pickup = await one(
      "INSERT INTO app.route_pattern_stops(pattern_version_id,stop_id,ordinal,name,latitude,longitude) VALUES ($1,$2,0,'Start',5.6,-0.2)",
      [version, stop],
    );
    const dropoff = await one(
      "INSERT INTO app.route_pattern_stops(pattern_version_id,stop_id,ordinal,name,latitude,longitude) VALUES ($1,$2,1,'End',5.6,-0.2)",
      [version, stop],
    );
    const geometry = await one(
      "INSERT INTO app.route_geometries(pattern_version_id,source,line) VALUES ($1,'configured',ST_GeomFromText('LINESTRING(-0.2 5.6,-0.21 5.6)',4326))",
      [version],
    );
    await owner.query('INSERT INTO app.geometry_stop_distances VALUES ($1,$2,$3,0)', [
      geometry,
      version,
      pickup,
    ]);
    await owner.query('INSERT INTO app.geometry_stop_distances VALUES ($1,$2,$3,1000)', [
      geometry,
      version,
      dropoff,
    ]);
    await owner.query("UPDATE app.route_geometries SET state='published' WHERE id=$1", [geometry]);
    await owner.query(
      "UPDATE app.route_pattern_versions SET state='published',geometry_id=$2,effective_from='2026-01-01' WHERE id=$1",
      [version, geometry],
    );
    const departure = await one('INSERT INTO app.service_departures(pattern_id) VALUES ($1)', [
      pattern,
    ]);
    const schedule = await one(
      `INSERT INTO app.service_schedules(pattern_version_id,service_window,local_departure,weekdays,effective_from,departure_id,pattern_id)
       VALUES ($1,'morning','06:30',ARRAY[1,2,3,4,5]::smallint[],'2026-01-01',$2,$3)`,
      [version, departure, pattern],
    );
    legs.push({
      direction,
      scheduleId: schedule,
      patternVersionId: version,
      pickupOccurrenceId: pickup,
      dropoffOccurrenceId: dropoff,
    });
  }
  const selection = { plan: 'monthly', routeId: route, legs, useCredit: false };
  const standbyRequest = { selection, travelDays: [1, 2, 3, 4, 5] };
  const joined = await standby.join(riderActor, standbyRequest);
  assert.equal(joined.status, 201);
  const appId = (joined.body as any).data.id as string;
  assert.equal((await standby.join(riderActor, standbyRequest)).status, 200);
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  for (const leg of legs)
    await owner.query(
      `INSERT INTO app.route_fares(route_id,pattern_version_id,pickup_occurrence_id,dropoff_occurrence_id,
     amount_pesewas,effective_from,created_by,command_id) VALUES ($1,$2,$3,$4,600,'2026-01-01',$5,gen_random_uuid())`,
      [route, leg.patternVersionId, leg.pickupOccurrenceId, leg.dropoffOccurrenceId, adminId],
    );
  const offerInput = {
    expiresAt,
    coverageStart: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    coverageEnd: new Date(Date.now() + 16 * 86400000).toISOString().slice(0, 10),
    price: { amountMinor: 12000, currency: 'GHS' },
    credits: ['outbound', 'return'].map((direction) => ({
      direction,
      creditPerUnusedRide: { amountMinor: 50, currency: 'GHS' },
    })),
    reason: 'Seat open on the pilot route',
  };
  const offerKey = randomUUID();
  const offered = await standby.offer(adminActor, appId, offerInput, offerKey);
  assert.equal((offered.body as any).data.offer.state, 'offered');
  assert.deepEqual(await standby.offer(adminActor, appId, offerInput, offerKey), offered);
  await assert.rejects(
    standby.offer(
      adminActor,
      appId,
      { ...offerInput, expiresAt: new Date(Date.now() + 2 * 86400000).toISOString() },
      offerKey,
    ),
    (error: any) => error?.code === 'idempotency_conflict',
  );
  await assert.rejects(
    standby.offer(adminActor, appId, offerInput, randomUUID()),
    (error: any) => error?.code === 'standby_not_pending',
  );
  const notice = await owner.query(
    'SELECT kind,target_type,target_id FROM app.rider_notifications WHERE user_id=$1',
    [riderId],
  );
  assert.deepEqual(
    notice.rows.map((r) => r.kind),
    ['standby_offered'],
  );
  assert.equal(notice.rows[0].target_id, appId);
  const firstPage = (await standby.list(adminActor, true, { limit: '1' })).body as any;
  assert.equal(firstPage.data.length, 1);
  const otherRider = randomUUID();
  await owner.query(
    "INSERT INTO app.users(id,role,display_name) VALUES ($1,'commuter','Other rider')",
    [otherRider],
  );
  await owner.query(
    'INSERT INTO app.standby_applications(user_id,route_id,selection) VALUES ($1,$2,$3::jsonb)',
    [otherRider, route, JSON.stringify(selection)],
  );
  const pageOne = (await standby.list(adminActor, true, { limit: '1' })).body as any;
  assert.equal(pageOne.data.length, 1);
  assert.ok(pageOne.page.nextCursor);
  const pageTwo = (
    await standby.list(adminActor, true, { limit: '1', cursor: pageOne.page.nextCursor })
  ).body as any;
  assert.equal(pageTwo.data.length, 1);
  assert.notEqual(pageTwo.data[0].id, pageOne.data[0].id);
  assert.equal(pageTwo.page.nextCursor, null);
  assert.deepEqual(pageOne.routeDemand, [
    { routeId: route, routeName: 'Standby corridor', requests: 2 },
  ]);
  assert.deepEqual(pageTwo.routeDemand, pageOne.routeDemand);
  await owner.query(
    "UPDATE app.standby_applications SET travel_days=ARRAY[1,3]::smallint[], selection=jsonb_set(selection,'{plan}','\"biweekly\"') WHERE user_id=$1",
    [otherRider],
  );
  const pending = (
    await standby.list(adminActor, true, {
      routeId: route,
      state: 'submitted',
      plan: 'biweekly',
      day: '3',
      q: 'other',
    })
  ).body as any;
  assert.equal(pending.data.length, 1);
  assert.equal(pending.data[0].riderId, otherRider);
  assert.equal(pending.routeDemand[0].requests, 1);
  const none = (await standby.list(adminActor, true, { day: '7' })).body as any;
  assert.deepEqual(none.data, []);
  assert.deepEqual(none.routeDemand, []);
  const literal = (await standby.list(adminActor, true, { q: '%' })).body as any;
  assert.deepEqual(literal.data, []);
  for (const filter of [
    { routeId: 'bad' },
    { state: 'bogus' },
    { plan: 'annual' },
    { day: '8' },
    { day: '1.5' },
  ])
    await assert.rejects(
      standby.list(adminActor, true, filter),
      (e: any) => e?.code === 'invalid_query',
    );
  for (const filter of [
    { routeId: route },
    { state: 'submitted' },
    { plan: 'biweekly' },
    { day: '1' },
    { q: 'Other' },
  ])
    await assert.rejects(
      standby.list(adminActor, true, { cursor: pageOne.page.nextCursor, ...filter }),
      (e: any) => e?.code === 'invalid_cursor',
    );
  await assert.rejects(
    standby.list(riderActor, false, { state: 'submitted' }),
    (e: any) => e?.code === 'invalid_query',
  );
  assert.equal(
    (await standby.list(riderActor)).body &&
      'routeDemand' in ((await standby.list(riderActor)).body as object),
    false,
  );
  // Two routes may share a name. Demand uses IDs and is not scoped to the
  // currently selected route, nor to the one-row page above.
  const anotherRoute = await one("INSERT INTO app.routes(name) VALUES ('Standby corridor')");
  const anotherRider = await one(
    "INSERT INTO app.users(role,display_name) VALUES ('commuter','Third rider')",
  );
  await owner.query(
    'INSERT INTO app.standby_applications(user_id,route_id,selection,travel_days) VALUES ($1,$2,$3::jsonb,ARRAY[1]::smallint[])',
    [anotherRider, anotherRoute, JSON.stringify({ ...selection, routeId: anotherRoute })],
  );
  const scoped = (await standby.list(adminActor, true, { routeId: route, limit: '1' })).body as any;
  assert.equal(scoped.data[0].selection.routeId, route);
  assert.equal(scoped.routeDemand.length, 2);
  assert.equal(scoped.routeDemand[0].routeId, route);
  assert.equal(scoped.routeDemand[0].requests, 2);
  assert.equal(scoped.routeDemand[1].routeId, anotherRoute);
  await assert.rejects(
    standby.list(riderActor, false, { cursor: pageOne.page.nextCursor }),
    (error: any) => error?.code === 'invalid_cursor',
  );
  await assert.rejects(
    standby.list(adminActor, true, { limit: '101' }),
    (error: any) => error?.code === 'invalid_query',
  );
  let signalPurchase!: () => void;
  let releasePurchase!: () => void;
  const purchaseStarted = new Promise<void>((resolve) => (signalPurchase = resolve));
  const purchaseRelease = new Promise<void>((resolve) => (releasePurchase = resolve));
  const racing = new StandbyService({
    pool: runtime,
    authorizeSession: async () => {},
    cursorSecret: Buffer.alloc(32, 6),
    purchases: {
      create: async () => {
        signalPurchase();
        await purchaseRelease;
        throw new TransportError(409, 'fare_unavailable', 'No current fare.');
      },
    } as unknown as Purchases,
  });
  const firstAcceptance = racing.accept(riderActor, appId, randomUUID());
  await purchaseStarted;
  await assert.rejects(
    racing.accept(riderActor, appId, randomUUID()),
    (error: any) => error?.code === 'offer_unavailable',
  );
  releasePurchase();
  await assert.rejects(firstAcceptance, (error: any) => error?.code === 'fare_unavailable');
  const refusing = new StandbyService({
    pool: runtime,
    authorizeSession: async () => {},
    cursorSecret: Buffer.alloc(32, 6),
    purchases: {
      create: async () => {
        throw new TransportError(409, 'fare_unavailable', 'No current fare.');
      },
    } as unknown as Purchases,
  });
  await assert.rejects(
    refusing.accept(riderActor, appId, randomUUID()),
    (error: any) => error?.code === 'fare_unavailable',
  );
  const reset = (await standby.list(riderActor)).body as any;
  assert.equal(reset.data[0].offer.state, 'offered');
  const withdrawn = await standby.withdraw(riderActor, appId);
  assert.equal((withdrawn.body as any).data.state, 'withdrawn');
  assert.deepEqual(await standby.offer(adminActor, appId, offerInput, offerKey), offered);
});

async function setup(
  t: TestContext,
  authBudget = 1000,
  providers: Partial<Pick<AuthOptions, 'google' | 'apple'>> = {},
  sms?: OtpSender,
  erasureJournal?: ErasureJournal,
) {
  const n = ++serial,
    name = `trotxi_harness_${run}_auth_${n}`,
    role = `trotxi_runtime_auth_${run}_${n}`;
  await templates.clone(name);
  owned.push(name);
  const db = new URL(url);
  db.pathname = `/${name}`;
  const owner = new pg.Pool({ connectionString: db.href, max: 5 });
  t.after(() => owner.end());
  await admin.query(`CREATE ROLE "${role}" LOGIN PASSWORD 'runtime-test-only'`);
  roles.push(role);
  await grantRuntime(owner, role);
  db.username = role;
  db.password = 'runtime-test-only';
  const applicationName = `auth-${run}-${n}`;
  const runtime = new pg.Pool({
    connectionString: db.href,
    max: 10,
    application_name: applicationName,
  });
  t.after(() => runtime.end());
  const sentEmails: string[] = [];
  const identity = {
    opsOrigin: 'https://ops.example.invalid',
    opsEmail: new TransactionalEmail({
      pool: runtime,
      encryptionKey: Buffer.alloc(32, 21),
      staging: true,
      sender: {
        send: async (message) => {
          sentEmails.push(message.text);
          return randomUUID();
        },
      },
    }),
    access,
    pinSecret,
    refreshTtlDays: 30,
    shiftTtlHours: 12,
    google,
    apple,
    providerEncryptionKey: encryptionKey,
    phoneIdentityKey: encryptionKey,
    passkeys: testPasskeys,
    appleTokens: {
      exchangeCode: async (code: string) => ({
        refreshToken: code === 'used' ? null : 'apple-private-refresh',
      }),
      revoke: async () => {},
    },
    ...providers,
    ...(sms ? { phoneOtp: new PhoneOtp(runtime, sms, encryptionKey) } : {}),
  };
  const emailDeliveries: Promise<void>[] = [];
  const commuterEmail = {
    queueEmailAccess: identity.opsEmail.queueEmailAccess,
    queuePasswordChanged: identity.opsEmail.queuePasswordChanged,
    sendQueued: (id: string) => {
      const promise = identity.opsEmail.sendQueued(id);
      emailDeliveries.push(promise);
      return promise;
    },
  };
  const service = new AuthService({
    ...identity,
    commuterEmail,
    pool: runtime,
    cursorSecret: Buffer.alloc(32, 6),
  });
  const app = await createReplacementApp({
    credentialReplayKey: Buffer.alloc(32, 9),
    pool: runtime,
    cursorSecret: Buffer.alloc(32, 6),
    identity: { ...identity, commuterEmail },
    compose: ({ authorizeSession }) => ({
      account: new AccountService({
        pool: runtime,
        authorizeSession,
        deviceKey: Buffer.alloc(32, 25),
        erasureJournal,
      }),
    }),
    minimumBuilds: { ops: 2, driver: { ios: 2, android: 2 }, commuter: { ios: 2, android: 2 } },
    requestsPerMinute: 1000,
    requestsPerIpPerMinute: 3000,
    authRequestsPerMinute: authBudget,
    coordinateReservations: async () => {
      throw new TransportError(503, 'test_booking_unavailable', 'Explicit test booking adapter.');
    },
  });
  t.after(() => app.close());
  evidence.push(t.name);
  async function request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: unknown,
    token?: string,
    headers: Record<string, string> = {},
    remoteAddress = '127.0.0.1',
  ) {
    return app.inject({
      method,
      url: path,
      remoteAddress,
      ...(body !== undefined ? { payload: body as object } : {}),
      headers: {
        'x-trotxi-client': path === '/v1/auth/driver' ? 'driver' : 'commuter',
        'x-trotxi-platform': 'ios',
        'x-trotxi-build': '2',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });
  }
  async function sign(subject = 'rider', provider = 'google', extra: Record<string, unknown> = {}) {
    const res = await request('POST', `/v1/auth/${provider}`, {
      idToken: await identityToken(subject, provider),
      ...extra,
      ...termsAcceptance,
    });
    assert.equal(res.statusCode, 200, res.body);
    return res.json().data;
  }
  async function seedDriver() {
    const userId = randomUUID(),
      driverId = randomUUID();
    await owner.query("INSERT INTO app.users(id,role,display_name) VALUES ($1,'driver','Driver')", [
      userId,
    ]);
    await owner.query("INSERT INTO app.drivers(id,user_id,name) VALUES ($1,$2,'Driver')", [
      driverId,
      userId,
    ]);
    await owner.query(
      "INSERT INTO app.driver_credentials(driver_id,driver_code,pin_hash) VALUES ($1,'DR-B7K9',$2)",
      [driverId, hashDriverPin('938755', pinSecret)],
    );
    return { userId, driverId };
  }
  async function lockUser(userId: string) {
    const client = await owner.connect();
    await client.query('BEGIN');
    await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [userId]);
    return client;
  }
  async function waitForWaiters(count: number) {
    const end = Date.now() + 2500;
    while (Date.now() < end) {
      const row = (
        await owner.query(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
          [applicationName],
        )
      ).rows[0];
      if (row.count >= count) return;
      await delay(10);
    }
    assert.fail(`Did not observe ${count} real lock waiters`);
  }
  return {
    owner,
    runtime,
    service,
    app,
    request,
    sign,
    seedDriver,
    lockUser,
    waitForWaiters,
    role,
    sentEmails,
    emailDelivered: () => Promise.all(emailDeliveries),
  };
}
const data = (response: { statusCode: number; body: string; json(): any }, status = 200) => {
  assert.equal(response.statusCode, status, response.body);
  return status === 204 ? undefined : response.json().data;
};
const termsAcceptance = { acceptedTerms: true, termsVersion: '2026-11-22' } as const;

test('AUTH-01 / ID-01–02: concurrent first social sign-ins share identity, no orphan user, no email linking', async (t) => {
  const f = await setup(t),
    blocker = await f.owner.connect();
  assert.equal(
    (
      await f.request('POST', '/v1/auth/google', {
        idToken: await identityToken('terms-required'),
      })
    ).statusCode,
    400,
  );
  await blocker.query('BEGIN');
  await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    JSON.stringify(['auth-identity', 'google', 'same']),
  ]);
  const a = f.sign('same'),
    b = f.sign('same');
  try {
    await f.waitForWaiters(2);
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }
  const [one, two] = await Promise.all([a, b]);
  assert.equal(one.account.id, two.account.id);
  assert.deepEqual(
    (
      await f.owner.query(`SELECT (SELECT count(*)::int FROM app.users) AS users,
    (SELECT count(*)::int FROM app.auth_identities) AS identities,(SELECT count(*)::int FROM app.auth_sessions) AS sessions`)
    ).rows[0],
    { users: 1, identities: 1, sessions: 2 },
  );
  const otherProvider = await f.sign('same', 'apple');
  assert.notEqual(otherProvider.account.id, one.account.id);
  const otherSubject = await f.sign('different');
  assert.notEqual(otherSubject.account.id, one.account.id);
  assert.equal((await f.owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 3);
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT channel,count(*)::int AS count FROM app.terms_acceptances GROUP BY channel ORDER BY channel',
      )
    ).rows,
    [
      { channel: 'commuter_apple_signup', count: 1 },
      { channel: 'commuter_google_signup', count: 2 },
    ],
  );
});
test('AUTH-02: first-sign-in failure rolls back identity, user and session together', async (t) => {
  const f = await setup(t);
  await f.owner
    .query(`CREATE FUNCTION app.auth_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected_issue_failure'; END $$;
    CREATE TRIGGER auth_fault BEFORE INSERT ON app.refresh_credentials FOR EACH ROW EXECUTE FUNCTION app.auth_fault()`);
  const token = await identityToken('fault');
  data(await f.request('POST', '/v1/auth/google', { idToken: token, ...termsAcceptance }), 500);
  assert.deepEqual(
    (
      await f.owner.query(`SELECT (SELECT count(*)::int FROM app.users) AS users,
    (SELECT count(*)::int FROM app.auth_identities) AS identities,(SELECT count(*)::int FROM app.auth_sessions) AS sessions`)
    ).rows[0],
    { users: 0, identities: 0, sessions: 0 },
  );
  await f.owner.query('DROP TRIGGER auth_fault ON app.refresh_credentials');
  data(await f.request('POST', '/v1/auth/google', { idToken: token, ...termsAcceptance }));
});
test('AUTH-03 / ID-03: real concurrent refresh consumes once, commits reuse revocation, lost response cannot silently replay', async (t) => {
  const f = await setup(t),
    first = await f.sign(),
    otherDevice = await f.sign();
  const blocker = await f.lockUser(first.account.id);
  const a = f.request('POST', '/v1/auth/refresh', { refreshToken: first.refreshToken }),
    b = f.request('POST', '/v1/auth/refresh', { refreshToken: first.refreshToken });
  try {
    await f.waitForWaiters(2);
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }
  const replies = await Promise.all([a, b]);
  assert.deepEqual(replies.map((r) => r.statusCode).sort(), [200, 401]);
  const issued = data(replies.find((r) => r.statusCode === 200)!);
  assert.deepEqual(
    (
      await f.owner
        .query(`SELECT (SELECT count(*)::int FROM app.auth_sessions WHERE revoked_at IS NULL) AS active,
    (SELECT count(*)::int FROM app.refresh_credentials) AS credentials,
    (SELECT count(*)::int FROM app.refresh_credentials WHERE consumed_at IS NOT NULL) AS consumed`)
    ).rows[0],
    { active: 0, credentials: 3, consumed: 1 },
  );
  for (const token of [issued.refreshToken, otherDevice.refreshToken])
    data(await f.request('POST', '/v1/auth/refresh', { refreshToken: token }), 401);
  data(await f.request('GET', '/v1/me', undefined, issued.accessToken), 401);
});
test('AUTH-04: injected refresh insert failure rolls back consume; same old credential retries successfully', async (t) => {
  const f = await setup(t),
    first = await f.sign();
  await f.owner
    .query(`CREATE FUNCTION app.auth_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'secret-must-not-leak'; END $$;
    CREATE TRIGGER auth_fault BEFORE INSERT ON app.refresh_credentials FOR EACH ROW EXECUTE FUNCTION app.auth_fault()`);
  const failed = await f.request('POST', '/v1/auth/refresh', { refreshToken: first.refreshToken });
  data(failed, 500);
  assert.equal(failed.body.includes('secret-must-not-leak'), false);
  assert.deepEqual(
    (
      await f.owner.query('SELECT consumed_at FROM app.refresh_credentials WHERE token_hash=$1', [
        hashToken(first.refreshToken),
      ])
    ).rows[0],
    { consumed_at: null },
  );
  await f.owner.query('DROP TRIGGER auth_fault ON app.refresh_credentials');
  const next = data(
    await f.request('POST', '/v1/auth/refresh', { refreshToken: first.refreshToken }),
  );
  assert.notEqual(next.refreshToken, first.refreshToken);
  assert.ok(Date.parse(next.refreshExpiresAt) >= Date.parse(first.refreshExpiresAt));
  data(await f.request('GET', '/v1/me', undefined, next.accessToken));
});
test('AUTH-05 / ID-04: logout is device-local, idempotent, and immediately revokes access', async (t) => {
  const f = await setup(t),
    a = await f.sign(),
    b = await f.sign();
  for (let n = 0; n < 2; n++)
    data(await f.request('POST', '/v1/auth/logout', { refreshToken: a.refreshToken }), 204);
  data(await f.request('POST', '/v1/auth/logout', { refreshToken: 'unknown' }), 204);
  data(await f.request('GET', '/v1/me', undefined, a.accessToken), 401);
  data(await f.request('POST', '/v1/auth/refresh', { refreshToken: a.refreshToken }), 401);
  data(await f.request('GET', '/v1/me', undefined, b.accessToken));
  const next = data(await f.request('POST', '/v1/auth/refresh', { refreshToken: b.refreshToken }));
  const otherDevice = await f.sign();
  data(await f.request('POST', '/v1/auth/logout', { refreshToken: b.refreshToken }), 204);
  data(await f.request('GET', '/v1/me', undefined, next.accessToken), 401);
  data(await f.request('POST', '/v1/auth/refresh', { refreshToken: next.refreshToken }), 401);
  data(await f.request('GET', '/v1/me', undefined, otherDevice.accessToken));
});
test('AUTH-06 / ID-05: sessions use self-bound opaque pagination, safe revocation and secret-free responses', async (t) => {
  const f = await setup(t),
    a = await f.sign(),
    b = await f.sign(),
    foreign = await f.sign('foreign');
  const first = await f.request('GET', '/v1/me/sessions?limit=1', undefined, a.accessToken),
    firstRows = data(first);
  assert.equal(firstRows.length, 1);
  assert.equal(firstRows[0].current, true);
  assert.deepEqual(Object.keys(firstRows[0]).sort(), ['createdAt', 'current', 'expiresAt', 'id']);
  const cursor = first.json().page.nextCursor;
  assert.ok(cursor);
  const second = data(
    await f.request('GET', `/v1/me/sessions?limit=1&cursor=${cursor}`, undefined, a.accessToken),
  );
  assert.equal(second[0].current, false);
  assert.notEqual(firstRows[0].id, second[0].id);
  data(
    await f.request('GET', `/v1/me/sessions?cursor=${cursor}`, undefined, foreign.accessToken),
    400,
  );
  const foreignId = (await f.service.tokens.verify(`Bearer ${foreign.accessToken}`))!.sessionId;
  data(
    await f.request('DELETE', `/v1/me/sessions/${foreignId}`, undefined, a.accessToken, {
      'idempotency-key': 'other',
    }),
    204,
  );
  data(await f.request('GET', '/v1/me', undefined, foreign.accessToken));
  for (let n = 0; n < 2; n++)
    data(
      await f.request('DELETE', `/v1/me/sessions/${second[0].id}`, undefined, a.accessToken, {
        'idempotency-key': 'revoke',
      }),
      204,
    );
  data(await f.request('GET', '/v1/me', undefined, b.accessToken), 401);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.auth_commands')).rows[0].n,
    2,
  );
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.equal(first.body.includes('token'), false);
});
test('AUTH-07 / ID-06: five actual concurrent wrong-PIN attempts persist lockout; unknown code has the same first rejection', async (t) => {
  const f = await setup(t),
    { userId, driverId } = await f.seedDriver();
  const unknown = await f.request('POST', '/v1/auth/driver', {
    code: 'ZZZZ',
    pin: '938754',
    ownDevice: true,
  });
  data(unknown, 401);
  const blocker = await f.lockUser(userId);
  const requests = Array.from({ length: 5 }, () =>
    f.request('POST', '/v1/auth/driver', { code: 'b7k9', pin: '938754', ownDevice: true }),
  );
  try {
    await f.waitForWaiters(5);
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }
  const replies = await Promise.all(requests);
  assert.deepEqual(replies.map((r) => r.statusCode).sort(), [401, 401, 401, 401, 423]);
  assert.equal(replies.find((r) => r.statusCode === 423)!.headers['retry-after'], '900');
  assert.equal(
    replies.find((r) => r.statusCode === 401)!.json().error.code,
    unknown.json().error.code,
  );
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT failed_attempts,locked_until>clock_timestamp() AS locked FROM app.driver_credentials WHERE driver_id=$1',
        [driverId],
      )
    ).rows[0],
    { failed_attempts: 5, locked: true },
  );
  data(
    await f.request('POST', '/v1/auth/driver', { code: 'B7K9', pin: '938755', ownDevice: true }),
    423,
  );
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.auth_sessions')).rows[0].n,
    0,
  );
});
test('AUTH-08 / ID-07–08: shared-device TTL survives rotation, expired lock recovers, suspension kills session authorization', async (t) => {
  const f = await setup(t),
    { driverId } = await f.seedDriver();
  await f.owner.query(
    "UPDATE app.driver_credentials SET failed_attempts=5,locked_until=clock_timestamp()-interval '1 minute' WHERE driver_id=$1",
    [driverId],
  );
  const input = { code: 'dr-b7k9', pin: '938755', ownDevice: false };
  const short = data(await f.request('POST', '/v1/auth/driver', input));
  assert.equal(short.account.role, 'driver');
  assert.equal(short.driver.id, driverId);
  // Seeded with a private PIN: nothing operations issued is outstanding.
  assert.equal(short.mustChangePin, false);
  assert.equal(short.temporaryPinExpiresAt, null);
  assert.ok(Date.parse(short.refreshExpiresAt) - Date.now() < 12 * 3600000 + 1000);
  const next = data(
    await f.request('POST', '/v1/auth/refresh', { refreshToken: short.refreshToken }),
  );
  assert.equal(next.refreshExpiresAt, short.refreshExpiresAt);
  const long = data(await f.request('POST', '/v1/auth/driver', { ...input, ownDevice: true }));
  assert.ok(Date.parse(long.refreshExpiresAt) - Date.now() > 29 * 86400000);
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT failed_attempts,locked_until FROM app.driver_credentials WHERE driver_id=$1',
        [driverId],
      )
    ).rows[0],
    { failed_attempts: 0, locked_until: null },
  );
  await f.owner.query("UPDATE app.driver_credentials SET status='suspended' WHERE driver_id=$1", [
    driverId,
  ]);
  data(await f.request('POST', '/v1/auth/driver', input), 403);
  data(await f.request('POST', '/v1/auth/refresh', { refreshToken: next.refreshToken }), 401);
  data(await f.request('GET', '/v1/me', undefined, next.accessToken), 401);
  data(
    await f.request('GET', '/v1/driver/trips', undefined, next.accessToken, {
      'x-trotxi-client': 'driver',
    }),
    401,
  );
});
test('AUTH-09: real JWT transport integration reads DB roles and revoked/erased facts, never header claims', async (t) => {
  const f = await setup(t),
    a = await f.sign();
  // ops forbids platform; use app directly to omit rather than spoof metadata.
  const ops = () =>
    f.app.inject({
      method: 'GET',
      url: '/v1/ops/routes',
      headers: {
        authorization: `Bearer ${a.accessToken}`,
        'x-trotxi-client': 'ops',
        'x-trotxi-build': '2',
        'x-role': 'admin',
      },
    });
  data(await ops(), 403);
  await f.owner.query("UPDATE app.users SET role='admin' WHERE id=$1", [a.account.id]);
  // Promotion alone does not open ops: the new admin still has to pass the
  // authenticator check, and is asked for a code rather than signed out.
  assert.equal((await ops()).json().error.code, 'passkey_required');
  await f.owner.query(
    'UPDATE app.auth_sessions SET admin_verified_at=clock_timestamp() WHERE user_id=$1',
    [a.account.id],
  );
  data(await ops()); // JWT still says commuter; current DB role decides.
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    a.account.id,
  ]);
  data(await ops(), 401);
  data(await f.request('GET', '/v1/me', undefined, a.accessToken), 401);
  data(await f.request('POST', '/v1/auth/google', { idToken: await identityToken('rider') }), 401);
  assert.equal((await f.owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 1);
});
test('AUTH-10: Apple first name and encrypted revocation token are preserved, retries do not overwrite corrected name', async (t) => {
  const f = await setup(t),
    first = await f.sign('apple-user', 'apple', {
      displayName: 'First Name',
      authorizationCode: 'fresh',
    });
  assert.equal(first.account.displayName, 'First Name');
  const row = (
    await f.owner.query(
      'SELECT provider_token_ciphertext FROM app.auth_identities WHERE user_id=$1',
      [first.account.id],
    )
  ).rows[0];
  assert.equal(row.provider_token_ciphertext.includes('apple-private-refresh'), false);
  assert.equal(
    providerTokenBox(encryptionKey).open(row.provider_token_ciphertext, 'apple-user'),
    'apple-private-refresh',
  );
  await f.owner.query("UPDATE app.users SET display_name='Corrected' WHERE id=$1", [
    first.account.id,
  ]);
  assert.equal(
    (await f.sign('apple-user', 'apple', { displayName: 'Overwrite', authorizationCode: 'used' }))
      .account.displayName,
    'Corrected',
  );
  assert.equal(
    (
      await f.owner.query(
        'SELECT provider_token_ciphertext FROM app.auth_identities WHERE user_id=$1',
        [first.account.id],
      )
    ).rows[0].provider_token_ciphertext,
    row.provider_token_ciphertext,
  );
});
test('AUTH-11: HTTP rejects unsupported builds, invalid provider input, extra fields and brute force', async (t) => {
  const f = await setup(t, 3),
    idToken = await identityToken('limit');
  data(
    await f.request('POST', '/v1/auth/google', { idToken }, undefined, { 'x-trotxi-build': '1' }),
    426,
  );
  data(await f.request('POST', '/v1/auth/google', { idToken, role: 'admin' }), 400);
  data(await f.request('POST', '/v1/auth/google', { idToken: 'invalid' }), 401);
  const limited = await f.request('POST', '/v1/auth/google', { idToken });
  data(limited, 429);
  assert.ok(limited.headers['retry-after']);
});
test('AUTH-12: narrow runtime cannot reach owner or mutate completed revocation receipts', async (t) => {
  const f = await setup(t),
    a = await f.sign();
  assert.equal(
    (await f.owner.query("SELECT pg_has_role($1,current_user,'USAGE') AS owner_rights", [f.role]))
      .rows[0].owner_rights,
    false,
  );
  assert.equal(
    (
      await f.owner.query(
        "SELECT has_table_privilege($1,'app.auth_commands','UPDATE') AS update_allowed",
        [f.role],
      )
    ).rows[0].update_allowed,
    false,
  );
  const target = randomUUID();
  data(
    await f.request('DELETE', `/v1/me/sessions/${target}`, undefined, a.accessToken, {
      'idempotency-key': 'safe',
    }),
    204,
  );
  await assert.rejects(f.runtime.query('UPDATE app.auth_commands SET key_hash=key_hash'), {
    code: '42501',
  });
  await assert.rejects(f.runtime.query('DELETE FROM app.auth_sessions'), { code: '42501' });
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.transport_commands')).rows[0].n,
    0,
  );
  for (const table of ['auth_sessions', 'refresh_credentials', 'auth_commands']) {
    const stored = JSON.stringify((await f.owner.query(`SELECT * FROM app.${table}`)).rows);
    assert.equal(stored.includes(a.accessToken), false);
    assert.equal(stored.includes(a.refreshToken), false);
  }
});

test('AUTH-13: provider network/key-fetch failure is 503, not credential rejection or an orphan account', async (t) => {
  const unavailable = new GoogleIdTokenVerifier('web-client', async () => {
    throw new TypeError('provider network unavailable');
  });
  const f = await setup(t, 1000, { google: unavailable, apple: undefined });
  data(
    await f.request('POST', '/v1/auth/google', { idToken: await identityToken('network') }),
    503,
  );
  data(
    await f.request('POST', '/v1/auth/apple', {
      idToken: await identityToken('disabled', 'apple'),
    }),
    503,
  );
  assert.equal((await f.owner.query('SELECT count(*)::int AS n FROM app.users')).rows[0].n, 0);
});
test('AUTH-14: refresh lock timeout is transient, preserves credentials, and succeeds after the blocker clears', async (t) => {
  const f = await setup(t),
    a = await f.sign(),
    blocker = await f.lockUser(a.account.id);
  try {
    data(await f.request('POST', '/v1/auth/refresh', { refreshToken: a.refreshToken }), 503);
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }
  assert.deepEqual(
    (
      await f.owner.query('SELECT consumed_at FROM app.refresh_credentials WHERE token_hash=$1', [
        hashToken(a.refreshToken),
      ])
    ).rows[0],
    { consumed_at: null },
  );
  data(await f.request('POST', '/v1/auth/refresh', { refreshToken: a.refreshToken }));
});
test('AUTH-15: expiry and query boundaries fail closed; old expired generations cannot revoke a newer session', async (t) => {
  const f = await setup(t),
    a = await f.sign();
  for (const path of [
    '/v1/me?userId=other',
    '/v1/me/sessions?limit=201',
    '/v1/me/sessions?limit=0',
    '/v1/me/sessions?limit=1.5',
    '/v1/me/sessions?cursor=bad',
  ])
    data(await f.request('GET', path, undefined, a.accessToken), 400);
  data(await f.request('GET', '/v1/me/sessions?limit=200', undefined, a.accessToken));
  const next = data(await f.request('POST', '/v1/auth/refresh', { refreshToken: a.refreshToken }));
  await f.owner.query(
    "UPDATE app.refresh_credentials SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day' WHERE token_hash=$1",
    [hashToken(a.refreshToken)],
  );
  data(await f.request('POST', '/v1/auth/refresh', { refreshToken: a.refreshToken }), 401);
  data(await f.request('GET', '/v1/me', undefined, next.accessToken));
  const actor = (await f.service.tokens.verify(`Bearer ${next.accessToken}`))!;
  await f.owner.query(
    "UPDATE app.auth_sessions SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day' WHERE id=$1",
    [actor.sessionId],
  );
  data(await f.request('GET', '/v1/me', undefined, next.accessToken), 401);
  data(await f.request('POST', '/v1/auth/refresh', { refreshToken: next.refreshToken }), 401);
});
test('AUTH-16: revocation waits for an authorized transaction; every subsequent transport read rejects it', async (t) => {
  const f = await setup(t),
    a = await f.sign(),
    actor = (await f.service.tokens.verify(`Bearer ${a.accessToken}`))!;
  const client = await f.runtime.connect();
  await client.query('BEGIN');
  assert.deepEqual(await f.service.authorizeActor(client, actor), {
    role: 'commuter',
    driverId: null,
  });
  const logout = f.request('POST', '/v1/auth/logout', { refreshToken: a.refreshToken });
  try {
    await f.waitForWaiters(1);
  } finally {
    await client.query('COMMIT');
    client.release();
  }
  data(await logout, 204);
  data(await f.request('GET', '/v1/me', undefined, a.accessToken), 401);
});
test('AUTH-17: session-revocation failures leave no receipt; unauthorized replay is never cached success', async (t) => {
  const f = await setup(t),
    a = await f.sign(),
    b = await f.sign();
  const actor = (await f.service.tokens.verify(`Bearer ${a.accessToken}`))!,
    target = (await f.service.tokens.verify(`Bearer ${b.accessToken}`))!;
  const path = `/v1/me/sessions/${target.sessionId}`,
    headers = { 'idempotency-key': 'same-key' };
  await f.owner
    .query(`CREATE FUNCTION app.auth_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'receipt failed'; END $$;
    CREATE TRIGGER auth_fault BEFORE INSERT ON app.auth_commands FOR EACH ROW EXECUTE FUNCTION app.auth_fault()`);
  data(await f.request('DELETE', path, undefined, a.accessToken, headers), 500);
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.auth_commands')).rows[0].n,
    0,
  );
  data(await f.request('GET', '/v1/me', undefined, b.accessToken));
  await f.owner.query('DROP TRIGGER auth_fault ON app.auth_commands');
  data(await f.request('DELETE', path, undefined, a.accessToken, headers), 204);
  const expiredTarget = randomUUID();
  await f.owner.query(
    `INSERT INTO app.auth_commands(actor_user_id,target_session_id,key_hash,created_at,replay_expires_at)
    VALUES ($1,$2,$3,clock_timestamp()-interval '8 days',clock_timestamp()-interval '1 day')`,
    [a.account.id, expiredTarget, hashToken('expired')],
  );
  const expired = await f.request(
    'DELETE',
    `/v1/me/sessions/${expiredTarget}`,
    undefined,
    a.accessToken,
    { 'idempotency-key': 'expired' },
  );
  data(expired, 409);
  assert.equal(expired.json().error.code, 'idempotency_expired');
  data(
    await f.request('DELETE', `/v1/me/sessions/${actor.sessionId}`, undefined, a.accessToken, {
      'idempotency-key': 'self',
    }),
    204,
  );
  data(await f.request('DELETE', path, undefined, a.accessToken, headers), 401);
});

/**
 * Passkey elevation end to end. The browser ceremony is a deterministic test
 * adapter; session, challenge, credential, authorization and replay handling
 * all run through the real HTTP and PostgreSQL paths.
 */
test('OPS-TEAM: invitation ownership, passkey activation, superadmin boundaries and account deletion', async (t) => {
  const store = new MemoryErasureStore();
  const journal = new ErasureJournal(store, randomUUID(), randomBytes(32));
  const f = await setup(t, 1000, {}, undefined, journal);
  await new ErasureRecovery(f.owner, journal, Buffer.alloc(32, 25)).initialize();
  const owner = await operator(f, 'team-owner');
  await register(f, owner.token);
  const database = (await f.owner.query('SELECT current_database() AS name')).rows[0].name;
  await assert.rejects(bootstrapSuperadmin(f.runtime, owner.id, database));
  await assert.rejects(bootstrapSuperadmin(f.owner, owner.id, 'wrong_database'));
  await bootstrapSuperadmin(f.owner, owner.id, database);
  await assert.rejects(bootstrapSuperadmin(f.owner, owner.id, database), /already completed/);
  await assert.rejects(
    f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [owner.id]),
    /last_superadmin/,
  );
  const selfChange = await ops(
    f,
    'POST',
    `/v1/ops/team/members/${owner.id.toUpperCase()}/access`,
    owner.token,
    { action: 'delete' },
  );
  assert.equal(selfChange.json().error.code, 'self_access_change');
  const selfErasure = await f.request('DELETE', '/v1/me', undefined, owner.token, {
    'idempotency-key': randomUUID(),
  });
  assert.equal(selfErasure.json().error.code, 'last_superadmin');
  assert.equal(
    (await journal.require()).value.entries.length,
    0,
    'refusal must not journal deletion',
  );
  const outsider = await operator(f, 'team-regular');
  await register(f, outsider.token);
  assert.equal((await ops(f, 'GET', '/v1/ops/team', outsider.token)).statusCode, 403);
  const unexplained = await ops(
    f,
    'POST',
    `/v1/ops/team/members/${outsider.id}/access`,
    owner.token,
    { action: 'make_superadmin', reason: '  ' },
  );
  assert.equal(unexplained.statusCode, 400);
  assert.equal(unexplained.json().error.code, 'reason_required');
  data(
    await ops(f, 'POST', `/v1/ops/team/members/${outsider.id}/access`, owner.token, {
      action: 'make_superadmin',
      reason: 'Covers dispatch on weekends',
    }),
  );
  assert.equal(
    (
      await f.owner.query(
        "SELECT reason FROM app.ops_team_events WHERE target_id=$1 AND action='make_superadmin'",
        [outsider.id],
      )
    ).rows[0].reason,
    'Covers dispatch on weekends',
  );
  assert.equal(
    (await f.owner.query('SELECT is_superadmin FROM app.users WHERE id=$1', [outsider.id])).rows[0]
      .is_superadmin,
    true,
  );
  assert.equal(
    (await ops(f, 'GET', '/v1/ops/team', outsider.token)).statusCode,
    401,
    'promotion also revokes old sessions',
  );
  data(
    await ops(f, 'POST', `/v1/ops/team/members/${outsider.id}/access`, owner.token, {
      action: 'make_admin',
    }),
  );
  assert.equal(
    (await f.owner.query('SELECT is_superadmin FROM app.users WHERE id=$1', [outsider.id])).rows[0]
      .is_superadmin,
    false,
  );
  const invite = (email: string, key = randomUUID()) =>
    ops(
      f,
      'POST',
      '/v1/ops/team/invitations',
      owner.token,
      { email, name: 'Invited operator' },
      key,
    );
  // Team changes need a passkey check from the last few minutes, not the
  // eight-hour elevation. The console prompts on the same code as elevation.
  await f.owner.query(
    "UPDATE app.auth_sessions SET admin_verified_at=clock_timestamp()-interval '10 minutes' WHERE user_id=$1",
    [owner.id],
  );
  assert.equal((await ops(f, 'GET', '/v1/ops/team', owner.token)).statusCode, 200);
  const stale = await invite('stale@example.invalid');
  assert.equal(stale.statusCode, 403);
  assert.equal(stale.json().error.code, 'passkey_required');
  assert.equal(
    (await ops(f, 'POST', `/v1/ops/users/${outsider.id}/passkeys/reset`, owner.token)).json().error
      .code,
    'passkey_required',
  );
  assert.equal(
    (await f.owner.query("SELECT 1 FROM app.ops_invitations WHERE email='stale@example.invalid'"))
      .rowCount,
    0,
  );
  await f.owner.query(
    'UPDATE app.auth_sessions SET admin_verified_at=clock_timestamp() WHERE user_id=$1',
    [owner.id],
  );
  // A rider's address is never turned into an operator account.
  data(
    await f.request('POST', '/v1/auth/google', {
      idToken: await identityToken('existing-rider', 'google', { email: 'rider@example.invalid' }),
      ...termsAcceptance,
    }),
  );
  const riderInvite = await invite('Rider@Example.invalid');
  assert.equal(riderInvite.statusCode, 409);
  assert.equal(riderInvite.json().error.code, 'operator_account_conflict');
  const key = randomUUID();
  const created = await invite('invited@example.invalid', key);
  const id = data(created).id;
  assert.equal(data(await invite('invited@example.invalid', key)).id, id);
  assert.equal(f.sentEmails.length, 1, 'command replay must not queue another email');
  assert.equal((await invite('different@example.invalid', key)).statusCode, 409);
  const oldToken = f.sentEmails.at(-1)!.match(/#invite=([A-Za-z0-9_-]+)/)![1]!;
  const signOps = (subject: string, email: string, invitationToken?: string) =>
    identityToken(subject, 'google', { email }).then((idToken) =>
      ops(f, 'POST', '/v1/auth/ops/google', '', {
        idToken,
        ...(invitationToken ? { invitationToken } : {}),
      }),
    );
  const count = Number((await f.owner.query('SELECT count(*) FROM app.users')).rows[0].count);
  assert.equal((await signOps('uninvited', 'other@example.invalid')).statusCode, 403);
  assert.equal((await signOps('uninvited', 'other@example.invalid', oldToken)).statusCode, 403);
  assert.equal(
    Number((await f.owner.query('SELECT count(*) FROM app.users')).rows[0].count),
    count,
    'refused Ops sign-in must not create commuter accounts',
  );
  data(await ops(f, 'POST', `/v1/ops/team/invitations/${id}/resend`, owner.token));
  const token = f.sentEmails.at(-1)!.match(/#invite=([A-Za-z0-9_-]+)/)![1]!;
  assert.notEqual(token, oldToken);
  assert.equal((await signOps('invited-sub', 'invited@example.invalid', oldToken)).statusCode, 403);
  const signed = data(await signOps('invited-sub', 'invited@example.invalid', token));
  assert.equal(signed.account.role, 'admin');
  assert.equal(signed.account.isSuperadmin, false);
  assert.equal((await ops(f, 'GET', '/v1/ops/riders', signed.accessToken)).statusCode, 403);
  assert.equal(
    (
      await f.owner.query('SELECT ops_invite_pending FROM app.users WHERE id=$1', [
        signed.account.id,
      ])
    ).rows[0].ops_invite_pending,
    true,
  );
  await register(f, signed.accessToken);
  assert.deepEqual(
    (await f.owner.query('SELECT email,name,token_hash FROM app.ops_invitations WHERE id=$1', [id]))
      .rows[0],
    { email: null, name: null, token_hash: null },
  );
  assert.equal((await ops(f, 'GET', '/v1/ops/riders', signed.accessToken)).statusCode, 200);
  assert.equal((await ops(f, 'GET', '/v1/ops/team', signed.accessToken)).statusCode, 403);
  assert.equal(
    (await ops(f, 'POST', `/v1/ops/users/${owner.id}/passkeys/reset`, signed.accessToken))
      .statusCode,
    403,
  );
  assert.equal(
    (await signOps('invited-sub', 'invited@example.invalid', token)).statusCode,
    403,
    'consumed invitation does not replay access',
  );
  assert.equal(
    (await signOps('invited-sub', 'invited@example.invalid')).statusCode,
    200,
    'ordinary login needs no invitation after activation',
  );
  assert.equal((await ops(f, 'GET', '/v1/ops/team?limit=200', owner.token)).statusCode, 200);
  assert.equal((await ops(f, 'GET', '/v1/ops/team?limit=201', owner.token)).statusCode, 400);
  const everyone = (await ops(f, 'GET', '/v1/ops/team?limit=200', owner.token)).json().data;
  assert.equal(everyone[0].id, signed.account.id, 'newest entry first, as the contract declares');
  const page1 = await ops(f, 'GET', '/v1/ops/team?limit=1', owner.token);
  assert.equal(page1.json().data.length, 1);
  assert.equal(page1.json().data[0].id, everyone[0].id);
  const next = page1.json().page.nextCursor;
  assert.ok(next);
  const page2 = await ops(
    f,
    'GET',
    `/v1/ops/team?limit=1&cursor=${encodeURIComponent(next)}`,
    owner.token,
  );
  assert.equal(page2.json().data[0].id, everyone[1].id);
  const deleteKey = randomUUID();
  const remove = (token = owner.token, key = deleteKey) =>
    ops(
      f,
      'POST',
      `/v1/ops/team/members/${signed.account.id}/access`,
      token,
      { action: 'delete' },
      key,
    );
  assert.equal((await remove(signed.accessToken)).statusCode, 403);
  const commuter = await f.sign('not-an-operator');
  assert.equal(
    (
      await ops(f, 'POST', `/v1/ops/team/members/${commuter.account.id}/access`, owner.token, {
        action: 'delete',
      })
    ).statusCode,
    404,
  );
  await f.owner.query("UPDATE app.erasure_recovery_control SET mode='fenced'");
  assert.equal((await remove()).json().error.code, 'account_recovery_fenced');
  await f.owner.query("UPDATE app.erasure_recovery_control SET mode='active'");
  store.refuse = true;
  assert.equal((await remove()).json().error.code, 'erasure_journal_unavailable');
  store.refuse = false;
  assert.equal((await journal.require()).value.entries.length, 0);
  assert.equal(
    (await f.owner.query('SELECT deleted_at FROM app.users WHERE id=$1', [signed.account.id]))
      .rows[0].deleted_at,
    null,
  );
  data(await remove());
  data(await remove()); // Same command replays after the target is erased.
  assert.equal((await remove(owner.token, randomUUID())).statusCode, 404);
  const erased = (
    await f.owner.query(
      'SELECT role,deleted_at,display_name,email,phone,is_superadmin FROM app.users WHERE id=$1',
      [signed.account.id],
    )
  ).rows[0];
  assert.ok(erased.deleted_at);
  assert.equal(erased.role, 'admin', 'erasure must not convert the account into a commuter');
  assert.equal(erased.display_name, null);
  assert.equal(erased.email, null);
  assert.equal(erased.phone, null);
  assert.equal(erased.is_superadmin, false);
  assert.equal(
    (
      await f.owner.query(
        'SELECT 1 FROM app.admin_passkeys WHERE user_id=$1 AND revoked_at IS NULL',
        [signed.account.id],
      )
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await f.owner.query(
        "SELECT 1 FROM app.auth_identities WHERE user_id=$1 AND subject NOT LIKE 'erased:%'",
        [signed.account.id],
      )
    ).rowCount,
    0,
  );
  const deletion = (
    await f.owner.query('SELECT session_id FROM app.account_erasures WHERE user_id=$1', [
      signed.account.id,
    ])
  ).rows[0];
  const entries = (await journal.require()).value.entries;
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.userId, signed.account.id);
  assert.equal(entries[0]!.sessionId, deletion.session_id);
  assert.equal(
    (
      await f.owner.query('SELECT user_id FROM app.auth_sessions WHERE id=$1', [
        deletion.session_id,
      ])
    ).rows[0].user_id,
    owner.id,
    'deletion records the requesting superadmin session',
  );
  assert.equal((await ops(f, 'GET', '/v1/ops/riders', signed.accessToken)).statusCode, 401);
  assert.equal((await signOps('invited-sub', 'invited@example.invalid')).statusCode, 403);
  assert.ok(
    (
      await f.owner.query(
        "SELECT 1 FROM app.ops_team_events WHERE action='delete' AND target_id=$1",
        [signed.account.id],
      )
    ).rowCount,
  );
});

test('OPS-RIDER-ERASURE: verified support closure uses the journal, passkey and attributed audit', async (t) => {
  const journal = new ErasureJournal(new MemoryErasureStore(), randomUUID(), randomBytes(32));
  const f = await setup(t, 1000, {}, undefined, journal);
  await new ErasureRecovery(f.owner, journal, Buffer.alloc(32, 25)).initialize();
  const owner = await operator(f, 'rider-erasure-owner');
  await register(f, owner.token);
  const database = (await f.owner.query('SELECT current_database() AS name')).rows[0].name;
  await bootstrapSuperadmin(f.owner, owner.id, database);
  const other = await operator(f, 'rider-erasure-other');
  await register(f, other.token);
  const rider = await f.sign('rider-erasure-subject');
  await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
    rider.account.id,
    'closure@example.invalid',
  ]);
  const path = `/v1/ops/riders/${rider.account.id}/erase`;
  const body = {
    reason: 'Verified deletion request CASE-42',
    confirmAccountId: rider.account.id,
  };
  assert.equal((await ops(f, 'POST', path, other.token, body)).statusCode, 403);
  const mismatch = await ops(f, 'POST', path, owner.token, {
    ...body,
    confirmAccountId: owner.id,
  });
  assert.equal(mismatch.json().error.code, 'confirmation_required');
  await f.owner.query(
    "UPDATE app.auth_sessions SET admin_verified_at=clock_timestamp()-interval '10 minutes' WHERE user_id=$1",
    [owner.id],
  );
  assert.equal(
    (await ops(f, 'POST', path, owner.token, body)).json().error.code,
    'passkey_required',
  );
  await f.owner.query(
    'UPDATE app.auth_sessions SET admin_verified_at=clock_timestamp() WHERE user_id=$1',
    [owner.id],
  );
  const key = randomUUID();
  assert.equal(data(await ops(f, 'POST', path, owner.token, body, key)).id, rider.account.id);
  assert.equal(data(await ops(f, 'POST', path, owner.token, body, key)).id, rider.account.id);
  assert.equal((await ops(f, 'POST', path, owner.token, body)).statusCode, 404);
  const closed = (
    await f.owner.query('SELECT role,deleted_at,email FROM app.users WHERE id=$1', [
      rider.account.id,
    ])
  ).rows[0];
  assert.equal(closed.role, 'commuter');
  assert.ok(closed.deleted_at);
  assert.equal(closed.email, null);
  assert.equal((await f.request('GET', '/v1/me', undefined, rider.accessToken)).statusCode, 401);
  assert.equal(
    (
      await f.owner.query(
        "SELECT reason FROM app.ops_team_events WHERE target_id=$1 AND action='eraseCommuter'",
        [rider.account.id],
      )
    ).rows[0].reason,
    body.reason,
  );
  assert.equal((await journal.require()).value.entries[0]?.userId, rider.account.id);
  assert.equal(
    (
      await f.owner.query('SELECT count(*)::int AS n FROM app.account_erasures WHERE user_id=$1', [
        rider.account.id,
      ])
    ).rows[0].n,
    1,
  );
});

test('OPS-TEAM: expired or cancelled setup cannot activate, and invitation secret is hashed', async (t) => {
  const f = await setup(t),
    owner = await operator(f, 'team-expiry-owner');
  await register(f, owner.token);
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [owner.id]);
  const existingCommuter = await f.sign('setup-rider');
  const invite = data(
    await ops(f, 'POST', '/v1/ops/team/invitations', owner.token, {
      email: 'setup@example.invalid',
      name: 'Setup',
    }),
  );
  const token = f.sentEmails.at(-1)!.match(/#invite=([A-Za-z0-9_-]+)/)![1]!;
  const row = (await f.owner.query('SELECT * FROM app.ops_invitations WHERE id=$1', [invite.id]))
    .rows[0];
  assert.notEqual(row.token_hash, token);
  const sign = (subject = 'setup-sub') =>
    identityToken(subject, 'google', { email: 'setup@example.invalid' }).then((idToken) =>
      ops(f, 'POST', '/v1/auth/ops/google', '', { idToken, invitationToken: token }),
    );
  // A Google identity that already has a rider account cannot claim, even
  // with the right link and address: cancelling would delete their rides.
  const conflict = await sign('setup-rider');
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.json().error.code, 'operator_account_conflict');
  assert.equal(
    (
      await f.owner.query('SELECT role,ops_invite_pending FROM app.users WHERE id=$1', [
        existingCommuter.account.id,
      ])
    ).rows[0].role,
    'commuter',
  );
  data(await f.request('GET', '/v1/me', undefined, existingCommuter.accessToken));
  const signed = data(await sign());
  assert.notEqual(signed.account.id, existingCommuter.account.id);
  assert.equal(signed.account.email, 'setup@example.invalid');
  const started = data(
    await ops(f, 'POST', '/v1/auth/passkeys/registration/options', signed.accessToken),
  );
  data(await ops(f, 'POST', `/v1/ops/team/invitations/${invite.id}/cancel`, owner.token));
  const refused = await ops(
    f,
    'POST',
    '/v1/auth/passkeys/registration/verification',
    signed.accessToken,
    registrationResponse(started.challenge),
  );
  assert.equal(refused.statusCode, 401);
  assert.equal((await sign()).statusCode, 403);
  assert.ok(
    (await f.owner.query('SELECT deleted_at FROM app.users WHERE id=$1', [signed.account.id]))
      .rows[0].deleted_at,
    'cancelling claimed setup deletes the account rather than downgrading it',
  );
  assert.equal(
    (
      await f.owner.query('SELECT deleted_at FROM app.users WHERE id=$1', [
        existingCommuter.account.id,
      ])
    ).rows[0].deleted_at,
    null,
    'the rider account is untouched',
  );
  const invitation = data(
    await ops(f, 'POST', '/v1/ops/team/invitations', owner.token, {
      email: 'expired@example.invalid',
      name: 'Expiry',
    }),
  );
  const expiredToken = f.sentEmails.at(-1)!.match(/#invite=([A-Za-z0-9_-]+)/)![1]!;
  const expiredIdentity = await identityToken('expiry-sub', 'google', {
    email: 'expired@example.invalid',
  });
  const pending = data(
    await ops(f, 'POST', '/v1/auth/ops/google', '', {
      idToken: expiredIdentity,
      invitationToken: expiredToken,
    }),
  );
  await f.owner.query(
    "UPDATE app.ops_invitations SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
    [invitation.id],
  );
  const expired = await ops(f, 'POST', '/v1/auth/ops/google', '', {
    idToken: await identityToken('expiry-sub', 'google', { email: 'expired@example.invalid' }),
    invitationToken: expiredToken,
  });
  assert.equal(expired.statusCode, 403);
  assert.equal(
    (await ops(f, 'POST', '/v1/auth/passkeys/registration/options', pending.accessToken)).json()
      .error.code,
    'invitation_expired',
  );
});

async function operator(f: Awaited<ReturnType<typeof setup>>, subject: string) {
  const signed = await f.sign(subject);
  await f.owner.query("UPDATE app.users SET role='admin' WHERE id=$1", [signed.account.id]);
  return { id: signed.account.id as string, token: signed.accessToken as string };
}
/** As the Ops website calls: its own client, and no mobile platform header. */
function ops(
  f: Awaited<ReturnType<typeof setup>>,
  method: 'GET' | 'POST',
  path: string,
  token: string,
  body?: unknown,
  key = randomUUID(),
) {
  return f.app.inject({
    method,
    url: path,
    ...((method === 'POST' ? withReason(path, body) : body) !== undefined
      ? { payload: (method === 'POST' ? withReason(path, body) : body) as object }
      : {}),
    headers: {
      authorization: `Bearer ${token}`,
      'x-trotxi-client': 'ops',
      'x-trotxi-build': '2',
      'idempotency-key': key,
    },
  });
}
function registrationResponse(challenge: string, id = randomBytes(24).toString('base64url')) {
  return {
    id,
    rawId: id,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: challenge,
      attestationObject: 'YXR0ZXN0YXRpb24',
      transports: ['internal', 'hybrid'],
    },
  };
}
function authenticationResponse(challenge: string, id: string, signature = 'c2lnbmF0dXJl') {
  return {
    id,
    rawId: id,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: challenge,
      authenticatorData: Buffer.from('test-authenticator-data').toString('base64url'),
      signature,
      userHandle: null,
    },
  };
}
async function register(f: Awaited<ReturnType<typeof setup>>, token: string, id?: string) {
  const started = await ops(f, 'POST', '/v1/auth/passkeys/registration/options', token);
  assert.equal(started.statusCode, 200, started.body);
  const options = started.json().data;
  const response = registrationResponse(options.challenge, id);
  const completed = await ops(
    f,
    'POST',
    '/v1/auth/passkeys/registration/verification',
    token,
    response,
  );
  assert.equal(completed.statusCode, 204, completed.body);
  return response.id as string;
}

test('PASSKEY-01 an admin needs a user-verified passkey before any Ops action', async (t) => {
  const f = await setup(t);
  const admin = await operator(f, 'ops-passkey-1');
  const refused = await ops(f, 'GET', '/v1/ops/riders', admin.token);
  assert.equal(refused.statusCode, 403, refused.body);
  assert.equal(refused.json().error.code, 'passkey_required');

  const before = (await ops(f, 'GET', '/v1/auth/passkeys', admin.token)).json().data;
  assert.deepEqual(before, {
    registered: false,
    passkeyCount: 0,
    registrationPending: false,
    verified: false,
  });

  const started = await ops(f, 'POST', '/v1/auth/passkeys/registration/options', admin.token);
  assert.equal(started.statusCode, 200, started.body);
  const options = started.json().data;
  assert.equal(options.rp.id, 'localhost');
  assert.equal(options.authenticatorSelection.userVerification, 'required');
  assert.equal(options.authenticatorSelection.residentKey, 'required');

  const wrong = await ops(
    f,
    'POST',
    '/v1/auth/passkeys/registration/verification',
    admin.token,
    registrationResponse(randomBytes(32).toString('base64url')),
  );
  assert.equal(wrong.statusCode, 400);
  assert.equal(wrong.json().error.code, 'passkey_verification_failed');

  const credential = registrationResponse(options.challenge);
  assert.equal(
    (await ops(f, 'POST', '/v1/auth/passkeys/registration/verification', admin.token, credential))
      .statusCode,
    204,
  );
  assert.equal((await ops(f, 'GET', '/v1/ops/riders', admin.token)).statusCode, 200);
  assert.deepEqual((await ops(f, 'GET', '/v1/auth/passkeys', admin.token)).json().data, {
    registered: true,
    passkeyCount: 1,
    registrationPending: false,
    verified: true,
  });

  const columns = (
    await f.owner.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema='app' AND table_name='admin_passkeys' ORDER BY column_name`,
    )
  ).rows.map((row) => row.column_name);
  assert.equal(
    columns.some((name) => /secret|recovery|private/i.test(name)),
    false,
  );
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT action FROM app.admin_passkey_events WHERE user_id=$1 ORDER BY occurred_at',
        [admin.id],
      )
    ).rows.map((row) => row.action),
    ['registration_started', 'registered'],
  );
});

test('PASSKEY-02 elevation is per session and a completed assertion cannot replay', async (t) => {
  const f = await setup(t);
  const admin = await operator(f, 'ops-passkey-2');
  const credentialId = await register(f, admin.token);

  const second = await f.sign('ops-passkey-2');
  assert.equal((await ops(f, 'GET', '/v1/ops/riders', second.accessToken)).statusCode, 403);
  const options = (
    await ops(f, 'POST', '/v1/auth/passkeys/authentication/options', second.accessToken)
  ).json().data;
  const assertion = authenticationResponse(options.challenge, credentialId);
  assert.equal(
    (
      await ops(
        f,
        'POST',
        '/v1/auth/passkeys/authentication/verification',
        second.accessToken,
        assertion,
      )
    ).statusCode,
    204,
  );
  assert.equal((await ops(f, 'GET', '/v1/ops/riders', second.accessToken)).statusCode, 200);
  const replay = await ops(
    f,
    'POST',
    '/v1/auth/passkeys/authentication/verification',
    second.accessToken,
    assertion,
  );
  assert.equal(replay.statusCode, 409);
  assert.equal(replay.json().error.code, 'passkey_challenge_missing');
  assert.equal(
    (
      await f.owner.query(
        'SELECT signature_counter FROM app.admin_passkeys WHERE user_id=$1 AND credential_id=$2',
        [admin.id, credentialId],
      )
    ).rows[0].signature_counter,
    '1',
  );
});

test('PASSKEY-03 additional enrollment requires a recent existing-key assertion at start and finish', async (t) => {
  const f = await setup(t);
  const admin = await operator(f, 'ops-passkey-3');
  const credentialId = await register(f, admin.token);
  const start = () => ops(f, 'POST', '/v1/auth/passkeys/registration/options', admin.token);
  const finish = (challenge: string) =>
    ops(
      f,
      'POST',
      '/v1/auth/passkeys/registration/verification',
      admin.token,
      registrationResponse(challenge),
    );
  const verifyExisting = async () => {
    const options = data(
      await ops(f, 'POST', '/v1/auth/passkeys/authentication/options', admin.token),
    );
    data(
      await ops(
        f,
        'POST',
        '/v1/auth/passkeys/authentication/verification',
        admin.token,
        authenticationResponse(options.challenge, credentialId),
      ),
      204,
    );
  };
  // First-key registration elevates Ops access, but is not an assertion.
  assert.equal((await start()).json().error.code, 'passkey_required');
  await verifyExisting();
  const { challenge } = data(await start());
  await f.owner.query(
    `UPDATE app.auth_sessions SET admin_passkey_authenticated_at=clock_timestamp()-interval '6 minutes',
      admin_verified_at=clock_timestamp()-interval '6 minutes' WHERE user_id=$1`,
    [admin.id],
  );
  const stale = await start();
  assert.equal(stale.statusCode, 403);
  assert.equal(stale.json().error.code, 'passkey_required');
  const staleFinish = await finish(challenge);
  assert.equal(staleFinish.statusCode, 403);
  assert.equal(staleFinish.json().error.code, 'passkey_required');
  await verifyExisting();
  const before = (
    await f.owner.query(
      'SELECT admin_verified_at,admin_passkey_authenticated_at FROM app.auth_sessions WHERE user_id=$1',
      [admin.id],
    )
  ).rows[0];
  data(await finish(challenge), 204);
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT admin_verified_at,admin_passkey_authenticated_at FROM app.auth_sessions WHERE user_id=$1',
        [admin.id],
      )
    ).rows[0],
    before,
  );

  const fresh = await f.sign('ops-passkey-3');
  const refused = await ops(f, 'POST', '/v1/auth/passkeys/registration/options', fresh.accessToken);
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.json().error.code, 'passkey_required');
  assert.equal(
    (await ops(f, 'GET', '/v1/auth/passkeys', fresh.accessToken)).json().data.passkeyCount,
    2,
  );
});

test('PASSKEY-04 only another elevated superadmin can reset passkeys', async (t) => {
  const f = await setup(t);
  const lost = await operator(f, 'ops-passkey-4a');
  await register(f, lost.token);
  const helper = await operator(f, 'ops-passkey-4b');
  await register(f, helper.token);
  const regular = await ops(f, 'POST', `/v1/ops/users/${lost.id}/passkeys/reset`, helper.token);
  assert.equal(regular.statusCode, 403);
  assert.equal(regular.json().error.code, 'superadmin_required');
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [helper.id]);

  const self = await ops(f, 'POST', `/v1/ops/users/${helper.id}/passkeys/reset`, helper.token);
  assert.equal(self.statusCode, 403);
  assert.equal(self.json().error.code, 'self_reset_forbidden');

  const unverified = await f.sign('ops-passkey-4b');
  assert.equal(
    (await ops(f, 'POST', `/v1/ops/users/${lost.id}/passkeys/reset`, unverified.accessToken))
      .statusCode,
    403,
  );

  const reset = await ops(f, 'POST', `/v1/ops/users/${lost.id}/passkeys/reset`, helper.token);
  assert.equal(reset.statusCode, 204, reset.body);
  assert.equal((await ops(f, 'GET', '/v1/auth/passkeys', lost.token)).statusCode, 401);

  const back = await f.sign('ops-passkey-4a');
  assert.equal(
    (await ops(f, 'GET', '/v1/auth/passkeys', back.accessToken)).json().data.registered,
    false,
  );
  assert.equal(
    (await ops(f, 'POST', '/v1/auth/passkeys/registration/options', back.accessToken)).statusCode,
    200,
  );
  assert.deepEqual(
    (
      await f.owner.query(
        "SELECT actor_user_id FROM app.admin_passkey_events WHERE user_id=$1 AND action='reset'",
        [lost.id],
      )
    ).rows,
    [{ actor_user_id: helper.id }],
  );
});

test('PASSKEY-05 challenges are session-bound, purpose-bound, expiring and replaceable', async (t) => {
  const f = await setup(t);
  const admin = await operator(f, 'ops-passkey-5');
  const first = (await ops(f, 'POST', '/v1/auth/passkeys/registration/options', admin.token)).json()
    .data;
  const second = (
    await ops(f, 'POST', '/v1/auth/passkeys/registration/options', admin.token)
  ).json().data;
  assert.notEqual(first.challenge, second.challenge);
  assert.equal(
    (
      await ops(
        f,
        'POST',
        '/v1/auth/passkeys/registration/verification',
        admin.token,
        registrationResponse(first.challenge),
      )
    ).statusCode,
    400,
  );

  await f.owner.query(
    `UPDATE app.admin_passkey_challenges
     SET created_at=clock_timestamp()-interval '6 minutes',
         expires_at=clock_timestamp()-interval '2 minutes'
     WHERE user_id=$1`,
    [admin.id],
  );
  const expired = await ops(
    f,
    'POST',
    '/v1/auth/passkeys/registration/verification',
    admin.token,
    registrationResponse(second.challenge),
  );
  assert.equal(expired.statusCode, 409);
  assert.equal(expired.json().error.code, 'passkey_challenge_missing');
});

test('PASSKEY-06 riders never meet the administrator passkey flow', async (t) => {
  const f = await setup(t);
  const rider = await f.sign('rider-passkey');
  const refused = await f.request('GET', '/v1/auth/passkeys', undefined, rider.accessToken);
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.json().error.code, 'forbidden');
  assert.equal((await f.request('GET', '/v1/me', undefined, rider.accessToken)).statusCode, 200);
});

/** Ops actions that must say why; tests that do not test the reason supply one. */
function withReason(url: string, payload: unknown): unknown {
  if (!/^\/v1\/ops\/(team\/|users\/[^/]+\/passkeys\/reset)/.test(url)) return payload;
  if (payload === undefined) return { reason: 'Test reason' };
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && !('reason' in payload))
    return { ...payload, reason: 'Test reason' };
  return payload;
}

const emailPassword = 'Correct horse trotxi battery1!';
const emailRegistration = {
  email: 'ama@outlook.com',
  firstName: 'Ama',
  otherNames: 'Akua',
  lastName: 'Mensah',
  acceptedTerms: true,
  termsVersion: '2026-11-22',
};
async function emailToken(f: Awaited<ReturnType<typeof setup>>) {
  await f.emailDelivered();
  const message = f.sentEmails.at(-1)!;
  return (
    message.match(/token=([A-Za-z0-9_-]{43})/)?.[1] ??
    message.match(/Verification code: ([A-Za-z0-9_-]{43})/)?.[1] ??
    assert.fail('No verification token in fake mail')
  );
}
async function registeredEmail(f: Awaited<ReturnType<typeof setup>>) {
  data(await f.request('POST', '/v1/auth/email/signup', emailRegistration));
  data(
    await f.request('POST', '/v1/auth/email/complete', {
      token: await emailToken(f),
      password: emailPassword,
    }),
    204,
  );
  return data(
    await f.request('POST', '/v1/auth/email/login', {
      email: emailRegistration.email,
      password: emailPassword,
    }),
  );
}
test('EMAIL-11 rotating source IPs and concurrent replicas share atomic account admission', async (t) => {
  const f = await setup(t);
  data(await f.request('POST', '/v1/auth/email/signup', emailRegistration));
  data(
    await f.request('POST', '/v1/auth/email/complete', {
      token: await emailToken(f),
      password: emailPassword,
    }),
    204,
  );
  // Track returned counts as well as outcomes so crossing a real clock-minute
  // boundary cannot make this integration test intermittently fail.
  let admitted = 0;
  const pool = {
    query: async (sql: string, args: unknown[]) => {
      const result = await f.runtime.query(sql, args);
      if (
        sql.includes('INSERT INTO app.admission_counters') &&
        String(args[0]).startsWith('email-password-account:') &&
        result.rows[0].count <= 30
      )
        admitted++;
      return result;
    },
  } as unknown as pg.Pool;
  const replicas = [0, 1].map(
    () =>
      new EmailAuth({
        pool,
        secret: Buffer.alloc(32, 6),
        authorize: async () => {},
        issue: async () => {},
      }),
  );
  for (const email of [emailRegistration.email, 'unknown@example.test']) {
    admitted = 0;
    const results = await Promise.allSettled(
      Array.from({ length: 48 }, (_, i) =>
        replicas[i % 2]!.handle(
          'signInEmail',
          undefined,
          { email: i % 2 ? email.toUpperCase() : email, password: 'incorrect' },
          `198.51.100.${i}`,
        ),
      ),
    );
    const codes = results.map((result) => {
      assert.equal(result.status, 'rejected');
      return (result as PromiseRejectedResult).reason.code;
    });
    // The password hasher independently caps concurrent work at two requests.
    // Admitted attempts can therefore report auth_busy, but must still spend
    // the shared account budget before reaching that bounded hashing stage.
    assert.equal(
      codes.filter((code) => code === 'invalid_credentials' || code === 'auth_busy').length,
      admitted,
    );
    assert.ok(codes.includes('invalid_credentials'));
    assert.equal(codes.filter((code) => code === 'rate_limited').length, 48 - admitted);
    assert.ok(admitted >= 30);
  }
  const subjects = (await f.owner.query('SELECT subject FROM app.admission_counters')).rows;
  assert.equal(subjects.filter((r) => r.subject.startsWith('email-password-account:')).length, 2);
  assert.ok(subjects.every((r) => !r.subject.includes('@') && !r.subject.includes('198.51')));
});

test('EMAIL-01 any email domain, full names, proof before password, no automatic phone verification', async (t) => {
  const f = await setup(t);
  assert.equal(
    (
      await f.request('POST', '/v1/auth/email/signup', {
        email: 'before-terms@example.com',
        firstName: 'Before',
        lastName: 'Terms',
      })
    ).statusCode,
    400,
  );
  data(
    await f.request('POST', '/v1/auth/email/signup', {
      ...emailRegistration,
      email: 'AMA@outlook.com',
    }),
  );
  const token = await emailToken(f);
  assert.equal(f.sentEmails.length, 1);
  assert.equal(
    (
      await f.request('POST', '/v1/auth/email/login', {
        email: emailRegistration.email,
        password: emailPassword,
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (await f.owner.query('SELECT count(*)::int AS n FROM app.auth_sessions')).rows[0].n,
    0,
  );
  const stored = (await f.owner.query('SELECT * FROM app.email_auth_challenges')).rows[0];
  assert.equal(stored.token_hash, hashToken(token));
  assert.equal(stored.signup_first_name, emailRegistration.firstName);
  assert.deepEqual(
    (
      await f.owner.query(
        `SELECT a.terms_version,a.channel FROM app.terms_acceptances a
         JOIN app.email_credentials e ON e.user_id=a.user_id WHERE e.email=$1`,
        [emailRegistration.email],
      )
    ).rows,
    [{ terms_version: '2026-11-22', channel: 'commuter_email_signup' }],
  );
  data(await f.request('POST', '/v1/auth/email/complete', { token, password: emailPassword }), 204);
  assert.equal(
    (await f.owner.query('SELECT signup_first_name FROM app.email_auth_challenges')).rows[0]
      .signup_first_name,
    null,
  );
  assert.equal(
    (await f.request('POST', '/v1/auth/email/complete', { token, password: emailPassword }))
      .statusCode,
    400,
  );
  const session = data(
    await f.request('POST', '/v1/auth/email/login', {
      email: emailRegistration.email,
      password: emailPassword,
    }),
  );
  assert.equal(session.account.displayName, 'Ama Akua Mensah');
  assert.equal(session.account.firstName, 'Ama');
  assert.equal(session.account.lastName, 'Mensah');
  assert.equal(session.account.otherNames, 'Akua');
  const verification = data(
    await f.request('GET', '/v1/me/verification', undefined, session.accessToken),
  );
  assert.equal(verification.standbyEligible, false);
  assert.deepEqual(verification.missing, ['phone']);
  const cr = (await f.owner.query('SELECT * FROM app.email_credentials')).rows[0];
  assert.ok(cr.password_hash.startsWith('argon2id-v1$'));
  assert.ok(!cr.password_hash.includes(emailPassword));
});
test('email signup activates the names bound to the redeemed link', async (t) => {
  const f = await setup(t);
  data(
    await f.request('POST', '/v1/auth/email/signup', {
      ...emailRegistration,
      firstName: 'Unverified',
      lastName: 'Caller',
    }),
  );
  const first = await emailToken(f);
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=created_at-interval '2 minutes'",
  );
  data(await f.request('POST', '/v1/auth/email/signup', emailRegistration));
  const owner = await emailToken(f);
  assert.notEqual(owner, first);
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=created_at-interval '2 minutes'",
  );
  data(
    await f.request('POST', '/v1/auth/email/signup', {
      ...emailRegistration,
      firstName: 'Later',
      lastName: 'Caller',
    }),
  );
  assert.notEqual(await emailToken(f), owner);
  assert.equal((await f.owner.query('SELECT first_name FROM app.users')).rows[0].first_name, null);
  data(
    await f.request('POST', '/v1/auth/email/complete', { token: owner, password: emailPassword }),
    204,
  );
  const signed = data(
    await f.request('POST', '/v1/auth/email/login', {
      email: emailRegistration.email,
      password: emailPassword,
    }),
  );
  assert.equal(signed.account.displayName, 'Ama Akua Mensah');
  assert.equal(
    (
      await f.owner.query(
        'SELECT count(*)::int AS n FROM app.email_auth_challenges WHERE signup_first_name IS NOT NULL',
      )
    ).rows[0].n,
    0,
  );
});
test('EMAIL-02 password reset is one-use, rejects old password, revokes every old session', async (t) => {
  const f = await setup(t),
    session = await registeredEmail(f);
  // Contact email is not an authentication identity. An independently issued
  // Ops invitation can produce a second contact row without owning this login.
  await f.owner.query("INSERT INTO app.users(role,email) VALUES('admin',$1)", [
    emailRegistration.email,
  ]);
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=created_at-interval '2 minutes'",
  );
  const unknown = data(
    await f.request('POST', '/v1/auth/email/reset', { email: 'unknown@example.com' }),
  );
  const known = data(
    await f.request('POST', '/v1/auth/email/reset', { email: emailRegistration.email }),
  );
  assert.deepEqual(known, unknown);
  const token = await emailToken(f),
    password = 'Another long password phrase1!';
  const results = await Promise.all(
    [1, 2].map(() => f.request('POST', '/v1/auth/email/complete', { token, password })),
  );
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [204, 400]);
  assert.equal((await f.request('GET', '/v1/me', undefined, session.accessToken)).statusCode, 401);
  assert.equal(
    (
      await f.request('POST', '/v1/auth/email/login', {
        email: emailRegistration.email,
        password: emailPassword,
      })
    ).statusCode,
    401,
  );
  const fresh = data(
    await f.request('POST', '/v1/auth/email/login', { email: emailRegistration.email, password }),
  );
  assert.equal(fresh.account.id, session.account.id);
});
test('EMAIL-03 email linking requires the initiating account and session', async (t) => {
  const f = await setup(t),
    first = await f.sign('email-link'),
    other = await f.sign('email-other');
  data(
    await f.request(
      'POST',
      '/v1/me/email-access/link',
      { email: 'linked@yahoo.com' },
      first.accessToken,
    ),
  );
  const token = await emailToken(f);
  assert.equal(
    (await f.request('POST', '/v1/auth/email/complete', { token, password: emailPassword }))
      .statusCode,
    400,
  );
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/email-access/complete',
        { token, password: emailPassword },
        other.accessToken,
      )
    ).statusCode,
    400,
  );
  data(
    await f.request(
      'POST',
      '/v1/me/email-access/complete',
      { token, password: emailPassword },
      first.accessToken,
    ),
    204,
  );
  const email = data(
    await f.request('POST', '/v1/auth/email/login', {
      email: 'linked@yahoo.com',
      password: emailPassword,
    }),
  );
  assert.equal(email.account.id, first.account.id);
  assert.equal((await f.request('GET', '/v1/me', undefined, first.accessToken)).statusCode, 401);
});
test('EMAIL-04 expiry and erasure invalidate email links and erase names and credentials', async (t) => {
  const f = await setup(t);
  data(await f.request('POST', '/v1/auth/email/signup', emailRegistration));
  const token = await emailToken(f);
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=clock_timestamp()-interval '31 minutes',expires_at=clock_timestamp()-interval '1 minute'",
  );
  assert.equal(
    (await f.request('POST', '/v1/auth/email/complete', { token, password: emailPassword }))
      .statusCode,
    400,
  );
  data(await f.request('POST', '/v1/auth/email/signup', emailRegistration));
  const newer = await emailToken(f);
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp()');
  assert.equal(
    (await f.request('POST', '/v1/auth/email/complete', { token: newer, password: emailPassword }))
      .statusCode,
    400,
  );
  const cr = (await f.owner.query('SELECT email,password_hash FROM app.email_credentials')).rows[0];
  assert.deepEqual(cr, { email: null, password_hash: null });
  const user = (await f.owner.query('SELECT first_name,last_name,other_names FROM app.users'))
    .rows[0];
  assert.deepEqual(user, { first_name: null, last_name: null, other_names: null });
});
test('EMAIL-05 change password checks current proof and recent sign-in, then revokes access', async (t) => {
  const f = await setup(t),
    session = await registeredEmail(f);
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/password',
        { currentPassword: 'wrong', password: 'A different long password1!' },
        session.accessToken,
      )
    ).statusCode,
    401,
  );
  data(
    await f.request(
      'POST',
      '/v1/me/password',
      { currentPassword: emailPassword, password: 'A different long password1!' },
      session.accessToken,
    ),
    204,
  );
  assert.equal((await f.request('GET', '/v1/me', undefined, session.accessToken)).statusCode, 401);
  const signed = data(
    await f.request('POST', '/v1/auth/email/login', {
      email: emailRegistration.email,
      password: 'A different long password1!',
    }),
  );
  await f.owner.query(
    "UPDATE app.auth_sessions SET created_at=created_at-interval '20 minutes' WHERE user_id=$1",
    [signed.account.id],
  );
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/password',
        { currentPassword: 'A different long password1!', password: emailPassword },
        signed.accessToken,
      )
    ).json().error.code,
    'recent_signin_required',
  );
});

test('EMAIL-06 tentative links cannot reserve a mailbox against its owner signing up', async (t) => {
  const f = await setup(t),
    attacker = await f.sign('pending-attacker');
  data(
    await f.request(
      'POST',
      '/v1/me/email-access/link',
      { email: emailRegistration.email },
      attacker.accessToken,
    ),
  );
  const pendingToken = await emailToken(f);
  const owner = await registeredEmail(f);
  assert.notEqual(owner.account.id, attacker.account.id);
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/email-access/complete',
        { token: pendingToken, password: emailPassword },
        attacker.accessToken,
      )
    ).statusCode,
    409,
  );
  assert.equal((await f.request('GET', '/v1/me', undefined, owner.accessToken)).statusCode, 200);
});

test('EMAIL-07 verified Google enrollment can proceed despite an unverified email claim', async (t) => {
  const email = 'owner@gmail.com';
  const f = await setup(t, 1000, {
    google: {
      verify: async (token) => ({
        provider: 'google',
        providerId: token,
        email: token === 'owner' ? email : 'attacker@example.com',
        displayName: 'Test rider',
      }),
    },
  });
  const attacker = data(
    await f.request('POST', '/v1/auth/google', { idToken: 'attacker', ...termsAcceptance }),
  );
  data(await f.request('POST', '/v1/me/email-access/link', { email }, attacker.accessToken));
  const pendingToken = await emailToken(f);
  data(await f.request('POST', '/v1/auth/email/signup', { ...emailRegistration, email }));
  const signupToken = await emailToken(f);
  const owner = data(
    await f.request('POST', '/v1/auth/google', { idToken: 'owner', ...termsAcceptance }),
  );
  assert.notEqual(owner.account.id, attacker.account.id);
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/email-access/complete',
        { token: pendingToken, password: emailPassword },
        attacker.accessToken,
      )
    ).statusCode,
    409,
  );
  assert.equal(
    (
      await f.request('POST', '/v1/auth/email/complete', {
        token: signupToken,
        password: emailPassword,
      })
    ).statusCode,
    409,
  );
});

test('EMAIL-09 reissued signup and same-address linking codes survive pending retention', async (t) => {
  const f = await setup(t),
    rider = await f.sign('resend-retention');
  const signup = () => f.request('POST', '/v1/auth/email/signup', emailRegistration);
  const link = () =>
    f.request(
      'POST',
      '/v1/me/email-access/link',
      { email: 'renewed-link@example.com' },
      rider.accessToken,
    );
  data(await signup());
  data(await link());
  await f.emailDelivered();
  await f.owner.query(
    "UPDATE app.email_credentials SET created_at=clock_timestamp()-interval '2 days'",
  );
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day'",
  );
  data(await signup());
  const signupToken = await emailToken(f);
  data(await link());
  const linkToken = await emailToken(f);
  const ages = async () =>
    (await f.owner.query('SELECT user_id,created_at FROM app.email_credentials ORDER BY user_id'))
      .rows;
  const issued = await ages();
  data(await signup());
  data(await link());
  assert.deepEqual(await ages(), issued, 'suppressed resends must not prolong retention');
  assert.deepEqual(await purgeExpiredEmailAccess(f.runtime), { expired: 2, pending: 0 });
  data(
    await f.request('POST', '/v1/auth/email/complete', {
      token: signupToken,
      password: emailPassword,
    }),
    204,
  );
  data(
    await f.request(
      'POST',
      '/v1/me/email-access/complete',
      { token: linkToken, password: emailPassword },
      rider.accessToken,
    ),
    204,
  );
});

test('EMAIL-10 recent sign-in is checked at linking start, not shortened during the code lifetime', async (t) => {
  const f = await setup(t),
    rider = await f.sign('link-lifetime');
  const age = (minutes: number) =>
    f.owner.query(
      "UPDATE app.auth_sessions SET created_at=clock_timestamp()-($2::text||' minutes')::interval WHERE user_id=$1",
      [rider.account.id, minutes],
    );
  const request = () =>
    f.request(
      'POST',
      '/v1/me/email-access/link',
      { email: 'lifetime@example.com' },
      rider.accessToken,
    );
  await age(16);
  assert.equal((await request()).json().error.code, 'recent_signin_required');
  await age(14);
  data(await request());
  const token = await emailToken(f);
  const second = await f.sign('link-lifetime');
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/email-access/complete',
        { token, password: emailPassword },
        second.accessToken,
      )
    ).statusCode,
    400,
  );
  await age(16);
  data(
    await f.request(
      'POST',
      '/v1/me/email-access/complete',
      { token, password: emailPassword },
      rider.accessToken,
    ),
    204,
  );
});

test('EMAIL-08 retention removes abandoned signup PII without deleting a linked-method owner', async (t) => {
  const f = await setup(t),
    rider = await f.sign('pending-cleanup');
  data(
    await f.request(
      'POST',
      '/v1/me/email-access/link',
      { email: 'pending-link@example.com' },
      rider.accessToken,
    ),
  );
  await f.emailDelivered();
  data(await f.request('POST', '/v1/auth/email/signup', emailRegistration));
  await f.emailDelivered();
  await f.owner.query(
    "UPDATE app.email_credentials SET created_at=clock_timestamp()-interval '2 days'",
  );
  await f.owner.query(
    "UPDATE app.email_auth_challenges SET created_at=clock_timestamp()-interval '2 days',expires_at=clock_timestamp()-interval '1 day'",
  );
  const result = await purgeExpiredEmailAccess(f.runtime);
  assert.equal(result.pending, 2);
  assert.equal(result.expired, 2);
  assert.equal((await f.request('GET', '/v1/me', undefined, rider.accessToken)).statusCode, 200);
  const signup = (await f.owner.query('SELECT * FROM app.users WHERE id<>$1', [rider.account.id]))
    .rows[0];
  assert.ok(signup.deleted_at);
  assert.equal(signup.display_name, null);
  assert.equal(signup.first_name, null);
  assert.equal(
    (
      await f.owner.query(
        'SELECT count(*)::int AS n FROM app.email_credentials WHERE email IS NOT NULL',
      )
    ).rows[0].n,
    0,
  );
});
test('TERMS-01: drivers accept their own terms and everyone re-accepts a newly published version', async (t) => {
  const f = await setup(t),
    { userId } = await f.seedDriver();
  const rider = await f.sign('terms-rider');
  // Sign-up recorded the rider version, so nothing is asked of a new rider.
  assert.deepEqual(data(await f.request('GET', '/v1/me/terms', undefined, rider.accessToken)), {
    audience: 'commuter',
    currentVersion: currentCommuterTermsVersion,
    acceptedVersion: currentCommuterTermsVersion,
    acceptanceRequired: false,
  });

  // Installed builds can still register with their known version. It must not
  // be misreported as acceptance of the revised text, or overwrite the old fact.
  const historicalRider = data(
    await f.request('POST', '/v1/auth/google', {
      idToken: await identityToken('terms-legacy-rider'),
      acceptedTerms: true,
      termsVersion: '2026-10-14',
    }),
  );
  assert.deepEqual(
    data(await f.request('GET', '/v1/me/terms', undefined, historicalRider.accessToken)),
    {
      audience: 'commuter',
      currentVersion: currentCommuterTermsVersion,
      acceptedVersion: '2026-10-14',
      acceptanceRequired: true,
    },
  );
  assert.equal(
    (
      await f.request(
        'POST',
        '/v1/me/terms',
        { acceptedTerms: true, termsVersion: '2026-10-14' },
        historicalRider.accessToken,
      )
    ).statusCode,
    409,
  );
  const reaccept = await f.request(
    'POST',
    '/v1/me/terms',
    { acceptedTerms: true, termsVersion: currentCommuterTermsVersion },
    historicalRider.accessToken,
  );
  assert.equal(data(reaccept).acceptanceRequired, false);
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT terms_version FROM app.terms_acceptances WHERE user_id=$1 ORDER BY terms_version',
        [historicalRider.account.id],
      )
    ).rows.map((row) => row.terms_version),
    ['2026-10-14', currentCommuterTermsVersion],
  );

  const driverHeaders = { 'x-trotxi-client': 'driver' };
  const driver = data(
    await f.request('POST', '/v1/auth/driver', { code: 'B7K9', pin: '938755', ownDevice: true }),
  );
  const status = () =>
    f.request('GET', '/v1/me/terms', undefined, driver.accessToken, driverHeaders);
  assert.deepEqual(data(await status()), {
    audience: 'driver',
    currentVersion: currentDriverTermsVersion,
    acceptedVersion: null,
    acceptanceRequired: true,
  });
  const accept = (body: unknown) =>
    f.request('POST', '/v1/me/terms', body, driver.accessToken, driverHeaders);
  // An app still showing an older text is sent to fetch the current one.
  const stale = await accept({ acceptedTerms: true, termsVersion: '2026-01-01' });
  assert.equal(stale.statusCode, 409, stale.body);
  assert.equal(stale.json().error.code, 'terms_version_outdated');
  assert.equal(
    (await accept({ acceptedTerms: false, termsVersion: currentDriverTermsVersion })).statusCode,
    400,
  );
  // The rider version is not the driver's to accept.
  assert.equal(
    (await accept({ acceptedTerms: true, termsVersion: currentCommuterTermsVersion })).statusCode,
    409,
  );
  for (let n = 0; n < 2; n++)
    assert.equal(
      data(await accept({ acceptedTerms: true, termsVersion: currentDriverTermsVersion }))
        .acceptanceRequired,
      false,
    );
  assert.deepEqual(
    (
      await f.owner.query(
        'SELECT audience,terms_version,channel FROM app.terms_acceptances WHERE user_id=$1',
        [userId],
      )
    ).rows,
    [{ audience: 'driver', terms_version: currentDriverTermsVersion, channel: 'driver_app' }],
  );

  // Publishing a new version: an acceptance of an older one no longer counts.
  await f.owner.query(
    "INSERT INTO app.terms_acceptances(user_id,audience,terms_version,channel) VALUES ($1,'commuter','2026-01-01','commuter_app')",
    [rider.account.id],
  );
  const fixture = await f.owner.connect();
  try {
    await fixture.query('BEGIN');
    await fixture.query('SET LOCAL session_replication_role=replica');
    await fixture.query(
      "DELETE FROM app.terms_acceptances WHERE user_id=$1 AND terms_version<>'2026-01-01'",
      [rider.account.id],
    );
    await fixture.query('COMMIT');
  } finally {
    fixture.release();
  }
  const outdated = data(await f.request('GET', '/v1/me/terms', undefined, rider.accessToken));
  assert.equal(outdated.acceptedVersion, '2026-01-01');
  assert.equal(outdated.acceptanceRequired, true);
  const renewed = data(
    await f.request(
      'POST',
      '/v1/me/terms',
      { acceptedTerms: true, termsVersion: currentCommuterTermsVersion },
      rider.accessToken,
    ),
  );
  assert.equal(renewed.acceptedVersion, currentCommuterTermsVersion);
  assert.equal(renewed.acceptanceRequired, false);
  // The previous release, still serving while this migration runs, inserts
  // without an audience and conflicts on (user_id,terms_version).
  for (let n = 0; n < 2; n++)
    await f.owner.query(
      `INSERT INTO app.terms_acceptances(user_id,terms_version,channel)
       VALUES ($1,'2026-03-01','commuter_email_signup') ON CONFLICT (user_id,terms_version) DO NOTHING`,
      [rider.account.id],
    );
  assert.equal(
    (
      await f.owner.query(
        "SELECT audience FROM app.terms_acceptances WHERE user_id=$1 AND terms_version='2026-03-01'",
        [rider.account.id],
      )
    ).rows[0].audience,
    'commuter',
  );
  // A driver acceptance can never be recorded under the rider audience.
  await assert.rejects(
    f.owner.query(
      "INSERT INTO app.terms_acceptances(user_id,audience,terms_version,channel) VALUES ($1,'commuter','2026-02-01','driver_app')",
      [userId],
    ),
    /terms_acceptances_channel_audience/,
  );
});

test('OPS-REPORT-DELIVERY-AUTH binds the verified Ops Google address and invalidates it on change', async (t) => {
  const f = await setup(t);
  const staff = await operator(f, 'report-login');
  const stamp = async () =>
    (await f.owner.query('SELECT report_email_verified_at FROM app.users WHERE id=$1', [staff.id]))
      .rows[0].report_email_verified_at;
  const sign = async (email: string, verified = true) =>
    ops(f, 'POST', '/v1/auth/ops/google', '', {
      idToken: await identityToken('report-login', 'google', { email, email_verified: verified }),
    });
  assert.equal(await stamp(), null);
  assert.equal((await sign('different@example.invalid')).statusCode, 200);
  assert.equal(await stamp(), null);
  assert.equal((await sign('same-email@example.invalid', false)).statusCode, 401);
  assert.equal(await stamp(), null);
  assert.equal((await sign('same-email@example.invalid')).statusCode, 200);
  assert.ok(await stamp());
  await f.owner.query('UPDATE app.users SET email=$2 WHERE id=$1', [
    staff.id,
    'changed@example.invalid',
  ]);
  assert.equal(await stamp(), null);
});

test('OPS-ACCESS-REVIEW-01/02 signed review grants only payment-summary export and retains renewal decisions', async (t) => {
  const f = await setup(t);
  const subject = await operator(f, 'review-requester'),
    supervisor = await operator(f, 'assigned-reviewer'),
    unrelated = await operator(f, 'extra-reviewer');
  const established = await register(f, supervisor.token);
  await register(f, subject.token);
  await register(f, unrelated.token);
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=ANY($1::uuid[])', [
    [supervisor.id, unrelated.id],
  ]);
  const reviews = '/v1/ops/audit/access-reviews',
    options = '/v1/ops/audit/access-options',
    file = '/v1/ops/payments/summary-export';
  const as = (actor: typeof subject, path: string) => ops(f, 'GET', path, actor.token);
  const send = (
    actor: typeof subject,
    path: string,
    body: Record<string, unknown>,
    k = randomUUID(),
  ) => ops(f, 'POST', path, actor.token, body, k);
  const first = await as(subject, options);
  assert.equal(first.statusCode, 200, first.body);
  const opts = first.json().data;
  assert.equal(opts.visiblePendingCount, 0);
  assert.equal(opts.currentAccess, 'none');
  assert.equal(opts.grantId, null);
  assert.deepEqual(
    new Set(opts.reviewers.map((u: { id: string }) => u.id)),
    new Set([supervisor.id, unrelated.id]),
  );
  const firstFile = await as(subject, file);
  assert.equal(firstFile.statusCode, 403, firstFile.body);
  assert.equal((await as(supervisor, file)).statusCode, 200);
  const tomorrow = new Date(Date.now() + 86400000).toISOString(),
    later = new Date(Date.now() + 86400000 * 2).toISOString();
  const input = {
    scope: 'export_payment_summaries',
    kind: 'request',
    reviewerId: supervisor.id,
    priorGrantId: null,
    expiresAt: tomorrow,
    reason: 'Review finance summaries',
  };
  assert.equal(
    (await send(subject, reviews, { ...input, reviewerId: subject.id })).statusCode,
    409,
  );
  const createKey = randomUUID();
  const create = await send(subject, reviews, input, createKey);
  assert.equal(create.statusCode, 201, create.body);
  const id = create.json().data.id;
  assert.equal((await send(subject, reviews, input, createKey)).json().data.id, id);
  assert.equal((await send(subject, reviews, input)).statusCode, 409);
  assert.equal((await as(supervisor, options)).json().data.visiblePendingCount, 1);
  assert.equal((await as(unrelated, reviews)).json().data.length, 0);
  assert.equal((await as(unrelated, reviews + '/' + id)).statusCode, 404);
  const decisionPath = reviews + '/' + id + '/decision';
  const approve = {
    decision: 'approve',
    reason: 'temporary_cover',
    note: 'Payment summaries only',
  };
  assert.equal((await send(unrelated, decisionPath, approve)).statusCode, 404);
  assert.equal((await send(subject, decisionPath, approve)).statusCode, 404);
  await f.owner.query(
    "UPDATE app.auth_sessions SET admin_passkey_authenticated_at=clock_timestamp()-interval '10 minutes' WHERE user_id=$1",
    [supervisor.id],
  );
  assert.equal((await send(supervisor, decisionPath, approve)).statusCode, 403);
  const challenge = (
    await ops(f, 'POST', '/v1/auth/passkeys/authentication/options', supervisor.token)
  ).json().data;
  const elevate = await ops(
    f,
    'POST',
    '/v1/auth/passkeys/authentication/verification',
    supervisor.token,
    authenticationResponse(challenge.challenge, established),
  );
  assert.equal(elevate.statusCode, 204, elevate.body);
  const decisionKey = randomUUID();
  const commands = await Promise.all([
    send(supervisor, decisionPath, approve, decisionKey),
    send(supervisor, decisionPath, approve, decisionKey),
  ]);
  assert.deepEqual(
    commands.map((r) => r.statusCode),
    [200, 200],
    commands.map((r) => r.body).join('\n'),
  );
  const granted = commands[0]!.json().data;
  assert.equal(granted.state, 'approved');
  assert.equal(granted.decision.by.id, supervisor.id);
  assert.equal(granted.decision.note, approve.note);
  const grantId = granted.decision.grantId;
  const current = (await as(subject, options)).json().data;
  assert.equal(current.grantId, grantId);
  assert.equal(current.expiresAt, tomorrow);
  assert.equal(current.visiblePendingCount, 0);
  assert.equal((await send(subject, reviews, input, createKey)).json().data.state, 'approved');
  const output = await as(subject, file + '?fromDate=2026-01-01&toDate=2026-01-01');
  assert.equal(output.statusCode, 200, output.body);
  assert.match(output.json().data.csv, /2026-01-01,2026-01-01,GHS,0,0,0\r\n$/);
  assert.equal((await as(subject, '/v1/ops/team')).statusCode, 403);
  const audit = await as(subject, '/v1/ops/audit-events?targetId=' + id);
  assert.equal(audit.statusCode, 200, audit.body);
  assert.deepEqual(
    new Set(audit.json().data.map((e: { action: string }) => e.action)),
    new Set(['requestAccess:request', 'decideAccess:approve']),
  );
  assert.equal((await as(unrelated, '/v1/ops/audit-events?targetId=' + id)).json().data.length, 0);
  const renewal = { ...input, kind: 'renewal', priorGrantId: grantId, expiresAt: later };
  const decline = {
    decision: 'decline',
    reason: 'insufficient_justification',
    note: 'Renewal not justified yet',
  };
  const pending = await send(subject, reviews, renewal);
  assert.equal(pending.statusCode, 201, pending.body);
  const renewable = pending.json().data;
  assert.equal(renewable.priorExpiresAt, tomorrow);
  const denial = await send(supervisor, reviews + '/' + renewable.id + '/decision', decline);
  assert.equal(denial.statusCode, 200, denial.body);
  assert.equal(denial.json().data.state, 'declined');
  assert.equal((await as(subject, options)).json().data.expiresAt, tomorrow);
  assert.equal((await as(subject, file)).statusCode, 200);
  const retry = await send(subject, reviews, renewal);
  assert.equal(retry.statusCode, 201, retry.body);
  const renewed = await send(supervisor, reviews + '/' + retry.json().data.id + '/decision', {
    decision: 'approve',
    reason: 'scheduled_renewal',
  });
  assert.equal(renewed.statusCode, 200, renewed.body);
  assert.equal(renewed.json().data.decision.grantId, grantId);
  assert.equal((await as(subject, options)).json().data.expiresAt, later);
  // Move the fixture's stored expiry to the past. Its actual export entry must honor that interval.
  await f.owner.query(
    "UPDATE app.ops_access_grants SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
    [grantId],
  );
  assert.equal((await as(subject, file)).statusCode, 403);
  assert.equal((await as(subject, options)).json().data.currentAccess, 'none');
  assert.equal((await send(subject, reviews, renewal)).statusCode, 409);
});

test('OPS-ACCESS-REVIEW-03/04 competing decisions retain one outcome and role changes revoke a scoped grant', async (t) => {
  const f = await setup(t);
  const requester = await operator(f, 'scope-requests'),
    reviewer = await operator(f, 'scope-decisions'),
    alternate = await operator(f, 'scope-other');
  await register(f, requester.token);
  const credentialId = await register(f, reviewer.token);
  await register(f, alternate.token);
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=ANY($1::uuid[])', [
    [reviewer.id, alternate.id],
  ]);
  const auth = data(
    await ops(f, 'POST', '/v1/auth/passkeys/authentication/options', reviewer.token),
  );
  data(
    await ops(
      f,
      'POST',
      '/v1/auth/passkeys/authentication/verification',
      reviewer.token,
      authenticationResponse(auth.challenge, credentialId),
    ),
    204,
  );
  const path = '/v1/ops/audit/access-reviews',
    options = '/v1/ops/audit/access-options',
    file = '/v1/ops/payments/summary-export';
  const draft = {
    scope: 'export_payment_summaries',
    kind: 'request',
    reviewerId: reviewer.id,
    reason: 'Export monthly summaries',
    expiresAt: null,
    priorGrantId: null,
  };
  const submit = (body: unknown) => ops(f, 'POST', path, requester.token, body);
  const read = (url: string) => ops(f, 'GET', url, requester.token);
  assert.equal((await submit({ ...draft, scope: 'all_finance_permissions' })).statusCode, 400);
  const initial = data(await submit(draft), 201);
  const confirm = (id: string, decision: 'approve' | 'decline', key = randomUUID()) =>
    ops(
      f,
      'POST',
      path + '/' + id + '/decision',
      reviewer.token,
      { decision, reason: decision === 'approve' ? 'job_responsibility' : 'unnecessary_access' },
      key,
    );
  const initialDecision = await confirm(initial.id, 'approve');
  assert.equal(initialDecision.statusCode, 200, initialDecision.body);
  const grantId = initialDecision.json().data.decision.grantId;
  assert.equal(initialDecision.json().data.effectiveAccess, 'granted');
  assert.equal(initialDecision.json().data.effectiveExpiresAt, null);
  const renewal = { ...draft, kind: 'renewal', priorGrantId: grantId };
  const shorter = await submit({
    ...renewal,
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  });
  assert.equal(shorter.statusCode, 409, shorter.body);
  const request = data(await submit(renewal), 201);
  await f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [reviewer.id]);
  assert.equal((await confirm(request.id, 'approve')).statusCode, 403);
  assert.equal((await read(path + '/' + request.id)).json().data.state, 'pending');
  await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [reviewer.id]);
  const decisions = await Promise.all([
    confirm(request.id, 'approve'),
    confirm(request.id, 'decline'),
  ]);
  assert.deepEqual(
    decisions.map((r) => r.statusCode).sort(),
    [200, 409],
    decisions.map((r) => r.body).join('\n'),
  );
  assert.equal(
    (
      await f.owner.query(
        'SELECT count(*)::int AS n FROM app.ops_access_decisions WHERE review_id=$1',
        [request.id],
      )
    ).rows[0].n,
    1,
  );
  const retained = (await read(options)).json().data;
  assert.equal(retained.grantId, grantId);
  assert.equal(retained.expiresAt, null);
  await assert.rejects(
    f.owner.query("UPDATE app.ops_access_reviews SET request_reason='overwritten' WHERE id=$1", [
      request.id,
    ]),
    /access_request_immutable/,
  );
  await assert.rejects(
    f.owner.query("UPDATE app.ops_access_decisions SET note='overwritten' WHERE review_id=$1", [
      request.id,
    ]),
    /append.only|immutable/i,
  );
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [requester.id]);
  await f.owner.query("UPDATE app.users SET role='admin' WHERE id=$1", [requester.id]);
  assert.equal((await read(file)).statusCode, 403);
  const current = (await read(path + '/' + initial.id)).json().data;
  assert.equal(current.effectiveAccess, 'none');
  assert.equal(current.decision.grantId, grantId);
  assert.equal((await read(options)).json().data.currentAccess, 'none');
});
