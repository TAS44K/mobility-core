import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';

async function apply(t, { flags = [], existing = null, readStatus = 200 } = {}) {
  const writes = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const reply = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'GET') writes.push({ path: req.url, body });
    if (req.url === '/api/datasources')
      return reply(200, [{ type: 'prometheus', uid: 'test-prom', name: 'test-prom' }]);
    if (req.url === '/api/folders/trotxi') return reply(200, {});
    if (req.url === '/api/dashboards/db') {
      // Staging already owns this title in the shared folder. Grafana rejects a
      // second dashboard with that title, even when overwrite is requested.
      if (
        body.dashboard.uid !== 'trotxi-api-health' &&
        body.dashboard.title === 'Trotxi API health'
      )
        return reply(412, { status: 'name-exists' });
      return reply(200, { url: `/d/${body.dashboard.uid}` });
    }
    if (req.method === 'GET') return reply(existing === null ? 404 : readStatus, existing);
    return reply(200, {});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const child = spawn(
    process.execPath,
    [new URL('./apply.mjs', import.meta.url).pathname, ...flags],
    {
      env: {
        ...process.env,
        GRAFANA_URL: `http://127.0.0.1:${server.address().port}`,
        GRAFANA_TOKEN: 'synthetic-test-credential',
        GRAFANA_PROMETHEUS_UID: 'test-prom',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  let errors = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (errors += chunk));
  const [code] = await once(child, 'close');
  return { code, writes, output, errors };
}

const production = ['--job', 'production/trotxi-api'];
const groupWrite = (result) => result.writes.find((write) => write.body?.rules)?.body;

test('new production alerts are paused and do not overwrite the staging dashboard', async (t) => {
  const result = await apply(t, { flags: production });
  assert.equal(result.code, 0, result.errors);
  const group = groupWrite(result);
  assert.equal(group.rules.length, 16);
  assert.ok(group.rules.every((rule) => rule.isPaused === true));
  assert.ok(group.rules.every((rule) => rule.labels.service === 'production/trotxi-api'));
  assert.ok(group.rules.every((rule) => !rule.data[0].model.expr.includes('$job')));
  const dashboard = result.writes.find((write) => write.body?.dashboard).body.dashboard;
  assert.equal(dashboard.uid, 'trotxi-api-health-production');
  assert.equal(dashboard.title, 'Trotxi API health (production)');
  const cached = dashboard.panels
    .flatMap((panel) => panel.targets ?? [])
    .map((target) => target.expr)
    .filter((expr) => expr.includes('trotxi_cache_events_total'));
  assert.equal(cached.length, 4);
  for (const expr of cached) {
    assert.ok(expr.includes('job="$job"') && expr.includes('instance=~"$instance"'));
    assert.ok(expr.includes('sum by (cache'));
  }
  assert.ok(
    cached.some((expr) => expr.includes('event=~"hit|miss|coalesced"') && expr.includes('> 0')),
  );
  assert.ok(cached.some((expr) => expr.includes('event=~"hit|coalesced"')));
  assert.ok(cached.some((expr) => expr.includes('evicted') && expr.includes('load_error')));
  assert.ok(group.rules.every((rule) => rule.annotations.dashboardUId === dashboard.uid));
  assert.equal(JSON.parse(result.output).pausedRules, 16);
});

test('ordinary updates preserve each existing pause and pause newly added alerts', async (t) => {
  const result = await apply(t, {
    flags: production,
    existing: {
      rules: [
        { uid: 'trotxi-production-silent', isPaused: false },
        { uid: 'trotxi-production-server-errors', isPaused: true },
      ],
    },
  });
  assert.equal(result.code, 0, result.errors);
  const rules = groupWrite(result).rules;
  assert.equal(rules.find((rule) => rule.uid.endsWith('-silent')).isPaused, false);
  assert.ok(rules.filter((rule) => !rule.uid.endsWith('-silent')).every((rule) => rule.isPaused));
});

test('pausing an environment overrides active rules', async (t) => {
  const result = await apply(t, {
    flags: [...production, '--paused'],
    existing: { rules: [{ uid: 'trotxi-production-silent', isPaused: false }] },
  });
  assert.equal(result.code, 0, result.errors);
  assert.ok(groupWrite(result).rules.every((rule) => rule.isPaused));
});

test('only explicit activation starts every rule and staging retains its dashboard link', async (t) => {
  const result = await apply(t, { flags: ['--job', 'staging/trotxi-api', '--activate'] });
  assert.equal(result.code, 0, result.errors);
  assert.ok(groupWrite(result).rules.every((rule) => !rule.isPaused));
  assert.equal(
    result.writes.find((write) => write.body?.dashboard).body.dashboard.uid,
    'trotxi-api-health',
  );
});

test('conflicting activation flags are rejected without writes', async (t) => {
  const result = await apply(t, { flags: [...production, '--paused', '--activate'] });
  assert.notEqual(result.code, 0);
  assert.equal(result.writes.length, 0);
});

test('failed state reads cannot silently activate or replace an alert group', async (t) => {
  const result = await apply(t, { flags: production, existing: {}, readStatus: 403 });
  assert.notEqual(result.code, 0);
  assert.match(
    result.errors,
    /GET \/api\/v1\/provisioning\/folder\/trotxi\/rule-groups\/trotxi-api-production → 403/,
  );
  assert.equal(groupWrite(result), undefined);
});
