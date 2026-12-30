// Opt-in test preload. Never instrument the production server or print SQL,
// URLs, request bodies, tokens or parameter values.
import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

if (!process.env.NODE_TEST_CONTEXT) throw new Error('Use this preload with node --test only.');
const { Client } = createRequire(new URL('../../services/api-next/package.json', import.meta.url))(
  'pg',
);
const context = new AsyncLocalStorage();
const query = Client.prototype.query;
Client.prototype.query = function (...args) {
  const sample = context.getStore();
  if (sample) sample.queries++;
  return query.apply(this, args);
};

channel('fastify.initialization').subscribe(({ fastify }) => {
  fastify.addHook('onRequest', (request, reply, next) => {
    const sample = { queries: 0 };
    const start = performance.now();
    reply.raw.once('finish', () => {
      const route = request.routeOptions.url;
      if (!route) return;
      const bytes = Number(reply.getHeader('content-length') ?? NaN);
      const ms = Math.round((performance.now() - start) * 100) / 100;
      console.log(
        'PERF',
        JSON.stringify({
          method: request.method,
          route,
          status: reply.statusCode,
          queries: sample.queries,
          bytes,
          ms,
        }),
      );
    });
    context.run(sample, next);
  });
});
