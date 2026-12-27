import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkDeployment, input, passed } from '../scripts/verify-staging-offer.js';

const env = {
  GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: 'a'.repeat(40),
  STAGING_URL: 'https://trotxi-api-staging.onrender.com',
  VERIFY_PHASE: 'preflight',
};
test('Staging proof rejects the retired workflow inputs and ambiguous targets', () => {
  assert.equal(input(env).phase, 'preflight');
  for (const change of [
    { VERIFY_PHASE: 'setup' },
    { VERIFY_PHASE: 'audit-contract' },
    { VERIFY_PHASE: 'replay' },
    { VERIFY_PHASE: 'verify-payment' },
    { TEST_PURCHASE_ID: randomUUID() },
    { GITHUB_REF: 'refs/heads/another-branch' },
    { GITHUB_SHA: 'a'.repeat(7) },
    { STAGING_URL: env.STAGING_URL + '.example.invalid' },
    { VERIFY_PHASE: 'verify-payment-and-push', TEST_PURCHASE_ID: 'not a UUID' },
  ])
    assert.throws(() => input({ ...env, ...change }));
  const id = randomUUID();
  for (const phase of ['verify-payment', 'verify-payment-and-push']) {
    assert.equal(input({ ...env, VERIFY_PHASE: phase, TEST_PURCHASE_ID: id }).purchase, id);
  }
});
test('Staging proof requires the exact live revision and a ready API', async () => {
  const version = { service: 'trotxi-api-staging', commit: env.GITHUB_SHA };
  const fake =
    (body: unknown, status = 'ok'): typeof fetch =>
    async (url, init) => {
      assert.equal(init?.redirect, 'error');
      assert.ok([env.STAGING_URL + '/version', env.STAGING_URL + '/readyz'].includes(String(url)));
      return Response.json(String(url).endsWith('/version') ? body : { status });
    };
  await checkDeployment(env.GITHUB_SHA, fake(version));
  await assert.rejects(
    checkDeployment(env.GITHUB_SHA, fake({ ...version, commit: 'b'.repeat(40) })),
  );
  await assert.rejects(checkDeployment(env.GITHUB_SHA, fake({ ...version, service: 'other' })));
  await assert.rejects(checkDeployment(env.GITHUB_SHA, fake(version, 'unavailable')));
  await assert.rejects(
    checkDeployment(env.GITHUB_SHA, async () => new Response('', { status: 503 })),
  );
});
test('Staging proof distinguishes a paid offer, a webhook receipt and a push receipt', () => {
  const ok = { offer: true, webhook: true, coverage: true, push: true };
  for (const key of ['offer', 'webhook', 'coverage']) {
    assert.equal(passed({ ...ok, [key]: false }, false), false);
    assert.equal(passed({ ...ok, [key]: false }, true), false);
  }
  assert.equal(passed({ ...ok, push: false }, true), false);
  assert.equal(passed({ ...ok, push: false }, false), true);
});
