import assert from 'node:assert/strict';
import test from 'node:test';
import { PublicReadCache } from '../src/transport/public-read-cache.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const limits = { entries: 2, bytes: 64, ttlMs: 30_000 };
const unexpected = async (): Promise<never> => assert.fail('unexpected second load');

test('one load serves simultaneous readers with independent results and a fixed expiry', async () => {
  let now = 0;
  const cache = new PublicReadCache<{ name: string }>('route_catalog', limits, () => now);
  const load = deferred<{ name: string }>();
  const first = cache.read('page', () => load.promise);
  const joined = cache.read('page', unexpected);
  load.resolve({ name: 'Depot' });
  (await first).name = 'Changed locally';
  assert.equal((await joined).name, 'Depot');
  now = 29_999;
  assert.equal((await cache.read('page', unexpected)).name, 'Depot');
  now++;
  assert.equal((await cache.read('page', async () => ({ name: 'Circle' }))).name, 'Circle');
});

test('invalidation wins over pending reads and late failures never delete a newer entry', async () => {
  for (const fails of [false, true]) {
    const cache = new PublicReadCache<string>('route_catalog', limits);
    const old = deferred<string>();
    const pending = cache.read('page', () => old.promise);
    cache.clear();
    assert.equal(await cache.read('page', async () => 'new'), 'new');
    if (fails) {
      old.reject(new Error('unavailable'));
      await assert.rejects(pending, /unavailable/);
    } else {
      old.resolve('old');
      assert.equal(await pending, 'old');
    }
    assert.equal(await cache.read('page', unexpected), 'new');
  }
});

test('failed loads retry on the next request and every reuse checks current visibility', async () => {
  const cache = new PublicReadCache<string>('geometry', limits);
  await assert.rejects(
    cache.read('line', async () => {
      throw new Error('draft');
    }),
    /draft/,
  );
  const load = deferred<string>();
  const first = cache.read('line', () => load.promise);
  const deny = async () => {
    throw new Error('archived');
  };
  const joined = cache.read('line', unexpected, deny);
  load.resolve('points');
  assert.equal(await first, 'points');
  await assert.rejects(joined, /archived/);
  await assert.rejects(cache.read('line', unexpected, deny), /archived/);
});

test('entry and serialized byte limits both evict least-recently-used items', async () => {
  for (const config of [
    { entries: 2, bytes: 64 },
    { entries: 4, bytes: 6 },
  ]) {
    const cache = new PublicReadCache<string>('geometry', { ...limits, ...config });
    const put = (key: string) => cache.read(key, async () => key);
    await put('a');
    await put('b');
    await cache.read('a', unexpected);
    await put('c');
    assert.equal(await cache.read('a', unexpected), 'a');
    assert.equal(await cache.read('b', async () => 'x'), 'x');
  }
});

test('oversize and already expired loads return their result but are never retained', async () => {
  let now = 0;
  const cache = new PublicReadCache<string>('geometry', limits, () => now);
  const large = 'é'.repeat(34);
  assert.equal(await cache.read('line', async () => large), large);
  assert.equal(
    await cache.read('line', async () => {
      now += limits.ttlMs;
      return 'old';
    }),
    'old',
  );
  assert.equal(await cache.read('line', async () => 'fresh'), 'fresh');
});
