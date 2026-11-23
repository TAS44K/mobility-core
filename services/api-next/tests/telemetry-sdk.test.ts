import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test from 'node:test';

test('telemetry SDK exports traces, metrics and logs with the installed adapters', async () => {
  // Isolate the global providers from tests that install an in-memory provider.
  // A loopback collector verifies the real SDK/exporters without sending data out.
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '--eval',
      `
        import assert from 'node:assert/strict';
        import { createServer } from 'node:http';
        const received = new Set();
        const collector = createServer(async (req, res) => {
          for await (const chunk of req) {}
          received.add(req.url);
          res.writeHead(200, { 'content-type': 'application/x-protobuf' });
          res.end();
        });
        await new Promise(resolve => collector.listen(0, '127.0.0.1', resolve));
        process.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://127.0.0.1:' + collector.address().port;
        const { stopTelemetry } = await import('./src/observability/telemetry.ts');
        try {
          const { metrics, trace } = await import('@opentelemetry/api');
          metrics.getMeter('sdk-regression').createCounter('sdk_regression').add(1);
          trace.getTracer('sdk-regression').startSpan('sdk-regression').end();
          const { default: Fastify } = await import('fastify');
          const app = Fastify({ logger: { stream: { write() {} } } });
          try {
            app.get('/sdk-regression', () => ({ ok: true }));
            assert.equal((await app.inject('/sdk-regression')).statusCode, 200);
          } finally {
            await app.close();
          }
        } finally {
          await stopTelemetry();
          await new Promise(resolve => collector.close(resolve));
        }
        assert.deepEqual([...received].sort(), ['/v1/logs', '/v1/metrics', '/v1/traces']);
        console.log('telemetry export verified');
      `,
    ],
    {
      cwd: new URL('../', import.meta.url),
      env: { PATH: process.env.PATH, OTEL_SERVICE_NAME: 'sdk-regression' },
      timeout: 15_000,
    },
  );
  assert.match(stdout, /telemetry export verified/);
  assert.equal(stderr, '');
});
