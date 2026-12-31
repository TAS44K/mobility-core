import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import './trace.mjs';

const require = createRequire(new URL('../../services/api-next/package.json', import.meta.url));
test('trace counts isolated database calls and never prints concrete URLs', async (t) => {
  const app = require('fastify')();
  t.after(() => app.close());
  const { Client } = require('pg');
  const client = new Client();
  t.after(() => client.end());
  // Stop at the pg boundary, without opening a connection.
  client._queryable = false;
  const log = t.mock.method(console, 'log', () => {});
  app.get('/items/:id', async (request) => {
    for (let i = 0; i < Number(request.params.id); i++)
      await assert.rejects(client.query('select 1'));
    return { ok: true };
  });
  await Promise.all([1, 3].map((id) => app.inject('/items/' + id + '?test=private')));
  const rows = log.mock.calls
    .filter((c) => c.arguments[0] === 'PERF')
    .map((c) => JSON.parse(c.arguments[1]));
  assert.deepEqual(rows.map((r) => r.queries).sort(), [1, 3]);
  for (const row of rows) {
    assert.equal(row.route, '/items/:id');
    assert.equal(row.status, 200);
    assert.equal(row.bytes, 11);
  }
});

test('public baseline omits deployed infrastructure sizing', async () => {
  const guide = await readFile(new URL('./README.md', import.meta.url), 'utf8');
  const sizing = /\d+(?:\.\d+)?\s*(?:v?cpu|[mg]i?b)\b|pool (?:size|limit)(?: was| is|:|=)/i;
  assert.equal(sizing.test(guide), false);
});
