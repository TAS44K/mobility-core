import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { schemas, operations, exampleCases } from '../contracts/target-contract.mjs';
import { operationScope } from '../contracts/operation-scope.mjs';

const spec = JSON.parse(
  await readFile(new URL('../contracts/target.openapi.json', import.meta.url), 'utf8'),
);
const inventory = JSON.parse(
  await readFile(new URL('../contracts/endpoint-inventory.json', import.meta.url), 'utf8'),
);
test('captured staging responses and request bodies satisfy the authoritative schemas', async () => {
  const captured = JSON.parse(
    await readFile(new URL('../../api/staging-examples.json', import.meta.url), 'utf8'),
  );
  assert.ok(captured.examples.length >= 10, 'Missing live documentation evidence');
  assert.match(captured.backendCommit, /^[0-9a-f]{40}$/);
  const published = JSON.parse(
    await readFile(new URL('../contracts/replacement.openapi.json', import.meta.url), 'utf8'),
  );
  for (const [index, example] of captured.examples.entries()) {
    const op = spec.paths[example.pathTemplate]?.[example.method.toLowerCase()];
    assert.equal(op?.operationId, example.operationId);
    const responseRef =
      op.responses[String(example.status)]?.content?.['application/json']?.schema?.$ref;
    assert.ok(responseRef, `${example.operationId}/${example.status} is undeclared`);
    schemas[responseRef.split('/').at(-1)].parse(example.body);
    const validateResponse = validate(responseRef.split('/').at(-1));
    assert.ok(validateResponse(example.body), JSON.stringify(validateResponse.errors));
    assert.deepEqual(
      published.paths[example.pathTemplate][example.method.toLowerCase()].responses[
        String(example.status)
      ].content['application/json'].examples[`staging_${index + 1}`].value,
      example.body,
    );
    if (example.requestBody != null) {
      const requestRef = op.requestBody.content['application/json'].schema.$ref;
      schemas[requestRef.split('/').at(-1)].parse(example.requestBody);
      const validateRequest = validate(requestRef.split('/').at(-1));
      assert.ok(validateRequest(example.requestBody), JSON.stringify(validateRequest.errors));
    }
  }
  const serialized = JSON.stringify(captured);
  assert.doesNotMatch(serialized, /sk_(test|live)_|Bearer\s|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./);
  assert.doesNotMatch(serialized, /@gmail\.com|@googlemail\.com/);
  const guide = await readFile(new URL('../../api/README.md', import.meta.url), 'utf8');
  // Captures remain executable fixtures, not a historical before/after walkthrough.
  assert.match(guide, /\]\(staging-examples\.json\)/);
});
test('schedule and trip contracts carry the exact pattern owner, including driver and ops views', () => {
  for (const name of ['Schedule', 'Trip', 'DriverTrip', 'OpsTrip']) {
    assert.ok(spec.components.schemas[name].required.includes('patternId'), name);
    assert.deepEqual(
      spec.components.schemas[name].properties.patternId,
      spec.components.schemas[name].properties.patternVersionId,
    );
  }
});
test('both apps use the canonical replacement client and codegen cannot pull legacy staging', async () => {
  const root = new URL('../../../', import.meta.url);
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  assert.equal(pkg.scripts.codegen, 'pnpm run codegen:replacement');
  assert.match(
    pkg.scripts['codegen:replacement'],
    /-i docs\/design\/contracts\/replacement\.openapi\.json/,
  );
  assert.match(
    pkg.scripts['codegen:replacement'],
    /-o apps\/api_client --additional-properties=pubName=trotxi_api_client,/,
  );
  assert.match(
    pkg.scripts['codegen:replacement'],
    /--global-property apiTests=false,modelTests=false/,
  );
  assert.doesNotMatch(pkg.scripts['codegen:replacement'], /https?:|_next/);
  for (const app of ['trotxi_driver', 'trotxi_commuter']) {
    const pubspec = await readFile(new URL(`apps/${app}/pubspec.yaml`, root), 'utf8');
    assert.match(pubspec, /trotxi_client:\s*\n\s*path: \.\.\/trotxi_client/);
    assert.doesNotMatch(pubspec, /api_client|_next/);
  }
  const shared = await readFile(new URL('apps/trotxi_client/pubspec.yaml', root), 'utf8');
  assert.match(shared, /trotxi_api_client:\s*\n\s*path: \.\.\/api_client/);
  assert.doesNotMatch(shared, /_next/);
});
test('purchase discovery documents all history, not the trip seven-day default', () => {
  for (const path of ['/v1/me/purchases', '/v1/ops/purchases']) {
    const parameters = spec.paths[path].get.parameters;
    const from = parameters.find((p) => p.name === 'fromDate').description;
    assert.match(from, /all purchase history/);
    assert.doesNotMatch(from, /maximum 31|last\/current 7/);
  }
  assert.match(
    spec.paths['/v1/trips'].get.parameters.find((p) => p.name === 'fromDate').description,
    /maximum 31/,
  );
});
// Resolve the validator already installed by Fastify, without changing dependencies.
const require = createRequire(import.meta.url);
const fastifyRequire = createRequire(
  require.resolve('../../../services/api-next/node_modules/fastify'),
);
const compilerRequire = createRequire(fastifyRequire.resolve('@fastify/ajv-compiler'));
const Ajv = compilerRequire('ajv');
const addFormats = compilerRequire('ajv-formats');
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addFormat('binary', true);
// OpenAPI 3.0 uses draft-4 boolean exclusive bounds; Ajv uses draft-7 numbers.
// Translate dialect syntax for validation, not the contract's numeric semantics.
function jsonSchema(value) {
  if (Array.isArray(value)) return value.map(jsonSchema);
  if (!value || typeof value !== 'object') return value;
  const result = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonSchema(v)]));
  for (const suffix of ['Minimum', 'Maximum'])
    if (typeof result['exclusive' + suffix] === 'boolean') {
      const inclusive = suffix.toLowerCase();
      if (result['exclusive' + suffix]) {
        result['exclusive' + suffix] = result[inclusive];
        delete result[inclusive];
      } else delete result['exclusive' + suffix];
    }
  return result;
}
ajv.addSchema({ $id: 'urn:trotxi:design', components: jsonSchema(spec.components) });
const validate = (name) => ajv.compile({ $ref: `urn:trotxi:design#/components/schemas/${name}` });

test('worked HTTP examples use implemented routes, required headers and valid request bodies', async () => {
  const implemented = JSON.parse(
    await readFile(new URL('../contracts/replacement.openapi.json', import.meta.url), 'utf8'),
  );
  const guide = await readFile(new URL('../../api/worked-examples.md', import.meta.url), 'utf8');
  const blocks = [...guide.matchAll(/```http\n([\s\S]*?)\n```/g)];
  assert.ok(blocks.length > 0, 'Worked request examples must not disappear');
  const covered = new Set();
  for (const [, block] of blocks) {
    const [head, ...bodyParts] = block.split('\n\n');
    const [line, ...headerLines] = head.split('\n');
    const [method, target] = line.split(' ');
    const url = new URL(target, 'https://api.example.invalid');
    const segments = url.pathname.split('/');
    const route = Object.entries(implemented.paths).find(([path, methods]) => {
      const parts = path.split('/');
      return (
        methods[method.toLowerCase()] &&
        parts.length === segments.length &&
        parts.every((part, i) => part.startsWith('{') || part === segments[i])
      );
    });
    assert.ok(route, `Undeclared example: ${line}`);
    const [path, methods] = route;
    const operation = methods[method.toLowerCase()];
    covered.add(operation.operationId);
    const headers = Object.fromEntries(
      headerLines.map((header) => {
        const colon = header.indexOf(':');
        assert.ok(colon > 0, `Malformed header in ${line}`);
        return [header.slice(0, colon).toLowerCase(), header.slice(colon + 1).trim()];
      }),
    );
    assert.equal(headers.host, 'api.example.invalid', 'Examples must not target a real service');
    if (operation.security?.length) assert.match(headers.authorization ?? '', /^Bearer <[A-Z_]+>$/);
    const parameters = operation.parameters ?? [];
    for (const parameter of parameters) {
      const name = parameter.name;
      const value =
        parameter.in === 'header'
          ? headers[name.toLowerCase()]
          : parameter.in === 'query'
            ? url.searchParams.get(name)
            : segments[path.split('/').indexOf(`{${name}}`)];
      if (parameter.required) assert.ok(value != null && value !== '', `${line}: missing ${name}`);
      if (value != null) {
        const typed =
          parameter.schema.type === 'integer'
            ? Number(value)
            : parameter.schema.type === 'boolean'
              ? JSON.parse(value)
              : value;
        const check = ajv.compile(jsonSchema(parameter.schema));
        assert.ok(check(typed), `${line}: invalid ${name}: ${JSON.stringify(check.errors)}`);
      }
    }
    for (const name of url.searchParams.keys())
      assert.ok(
        parameters.some((p) => p.in === 'query' && p.name === name),
        `${line}: unknown ${name}`,
      );
    if (['commuter', 'driver'].includes(headers['x-trotxi-client']))
      assert.ok(['android', 'ios'].includes(headers['x-trotxi-platform']));
    else assert.equal(headers['x-trotxi-platform'], undefined);
    const rawBody = bodyParts.join('\n\n').trim();
    if (operation.requestBody?.required) assert.ok(rawBody, `${line}: missing body`);
    if (rawBody) {
      assert.equal(headers['content-type'], 'application/json');
      const ref = operation.requestBody?.content?.['application/json']?.schema?.$ref;
      assert.ok(ref, `${line}: unexpected body`);
      const name = ref.split('/').at(-1);
      const body = JSON.parse(rawBody);
      schemas[name].parse(body);
      const check = validate(name);
      assert.ok(check(body), `${line}: ${JSON.stringify(check.errors)}`);
    }
  }
  for (const operation of [
    'createRoute',
    'createPatternVersion',
    'createSchedule',
    'createFare',
    'verifyPhoneSignIn',
    'joinStandby',
    'offerStandby',
    'acceptStandbyOffer',
    'decideReservation',
    'issuePass',
    'boardRider',
    'recordPosition',
    'updateNotificationPreferences',
  ])
    assert.ok(covered.has(operation), `Missing core workflow example: ${operation}`);
});

test('commute event history declares pagination only, without its parent status filter', async () => {
  const runtime = JSON.parse(
    await readFile(
      new URL('../../../services/api-next/src/http/contract.json', import.meta.url),
      'utf8',
    ),
  );
  for (const source of [spec, runtime]) {
    const operation = source.paths['/v1/ops/commute-requests/{id}/events'].get;
    assert.deepEqual(
      operation.parameters.filter((p) => p.in === 'query').map((p) => p.name),
      ['cursor', 'limit'],
    );
    for (const path of ['/v1/me/commute-requests', '/v1/ops/commute-requests'])
      assert.ok(
        source.paths[path].get.parameters.some((p) => p.in === 'query' && p.name === 'status'),
      );
  }
});

test('every retained current operation maps to an explicitly defined replacement', () => {
  assert.equal(inventory.length, 103);
  for (const row of inventory) {
    if (row.target === 'Removed') continue;
    const [method, path] = row.target.split(' ');
    assert.ok(spec.paths[path]?.[method.toLowerCase()], row.current);
  }
});
test('all 122 predecessor-free operations have a requirement, scope decision and existing-endpoint assessment', () => {
  const predecessors = new Set(inventory.map((r) => r.target));
  const additions = operations.filter(
    (o) => !predecessors.has(`${o.method.toUpperCase()} ${o.path}`),
  );
  assert.equal(additions.length, 122);
  assert.equal(operationScope.length, 122);
  for (const o of additions) {
    const api = spec.paths[o.path][o.method];
    // post-cutover is work added after the replacement shipped, and is kept
    // distinct from cutover so the reviewed replacement surface stays
    // countable. Both are implemented; deferred is the one that is not.
    assert.ok(['cutover', 'post-cutover', 'deferred'].includes(api['x-delivery-stage']));
    assert.ok(api['x-requirement']);
    assert.ok(api['x-existing-endpoint-assessment']);
  }
  assert.equal(operationScope.filter((s) => s.delivery === 'deferred').length, 9);
});
test('operation IDs, method/path pairs and references are unique/resolved', () => {
  assert.equal(new Set(operations.map((o) => o.operationId)).size, operations.length);
  assert.equal(new Set(operations.map((o) => o.method + ' ' + o.path)).size, operations.length);
  for (const name of Object.keys(spec.components.schemas))
    assert.doesNotThrow(() => validate(name), name);
});
test('schedule service window is explicit, required and independent of departure time', () => {
  const input = {
    departure: { kind: 'new' },
    patternVersionId: 'version-1',
    serviceWindow: 'morning',
    localDeparture: '15:00',
    timeZone: 'Africa/Accra',
    weekdays: [1, 2, 3, 4, 5],
    effectiveFrom: '2026-09-15',
    effectiveTo: null,
  };
  assert.equal(schemas.ScheduleInput.safeParse(input).success, true);
  assert.equal(validate('ScheduleInput')(input), true);
  const { serviceWindow, ...missing } = input;
  assert.equal(schemas.ScheduleInput.safeParse(missing).success, false);
  assert.equal(validate('ScheduleInput')(missing), false);
  assert.equal(
    schemas.ScheduleInput.safeParse({ ...input, serviceWindow: 'outbound' }).success,
    false,
  );
});
test('schedule creation explicitly distinguishes a new departure from another revision', () => {
  const base = {
    patternVersionId: 'version-2',
    serviceWindow: 'evening',
    localDeparture: '23:30',
    timeZone: 'Africa/Accra',
    weekdays: [1, 2, 3, 4, 5],
    effectiveFrom: '2026-09-15',
    effectiveTo: null,
  };
  for (const departure of [{ kind: 'new' }, { kind: 'existing', departureId: 'departure-1' }]) {
    assert.equal(schemas.ScheduleInput.safeParse({ ...base, departure }).success, true);
    assert.equal(validate('ScheduleInput')({ ...base, departure }), true);
  }
  for (const input of [
    base,
    { ...base, departure: { kind: 'existing' } },
    { ...base, departure: { kind: 'new', departureId: 'ignored' } },
  ]) {
    assert.equal(schemas.ScheduleInput.safeParse(input).success, false);
    assert.equal(validate('ScheduleInput')(input), false);
  }
});
test('trip business date is explicit and immutable through reschedule; Ops can explicitly provision additional bus runs', () => {
  const input = {
    scheduleId: 'revision-1',
    serviceDate: '2026-09-15',
    scheduledAt: '2026-09-16T00:15:00Z',
  };
  assert.equal(schemas.TripInput.parse(input).runNumber, 1);
  assert.equal(validate('TripInput')(input), true);
  assert.equal(validate('TripInput')({ ...input, runNumber: 2 }), true);
  for (const invalid of [
    { ...input, serviceDate: undefined },
    { ...input, serviceDate: '2026-02-30' },
    { ...input, runNumber: 101 },
  ]) {
    assert.equal(schemas.TripInput.safeParse(invalid).success, false);
    assert.equal(validate('TripInput')(invalid), false);
  }
  const edit = { scheduledAt: '2026-09-16T00:15:00Z' };
  assert.equal(schemas.TripEdit.safeParse(edit).success, true);
  assert.equal(validate('TripEdit')(edit), true);
  for (const extra of [
    { serviceDate: '2026-09-16' },
    { departureId: 'another' },
    { runNumber: 2 },
  ]) {
    assert.equal(schemas.TripEdit.safeParse({ ...edit, ...extra }).success, false);
    assert.equal(validate('TripEdit')({ ...edit, ...extra }), false);
  }
});
test('all examples pass both authoritative Zod and emitted OpenAPI schemas', () => {
  for (const sample of exampleCases) {
    schemas[sample.schema].parse(sample.value);
    const check = validate(sample.schema);
    assert.ok(check(sample.value), `${sample.name}: ${JSON.stringify(check.errors)}`);
  }
});
test('ops trip responses have assignment references; driver responses expose edit tokens but not ops-only IDs', () => {
  assert.ok(schemas.DriverTrip.shape.editToken);
  for (const field of ['scheduleId', 'assignedDriverId', 'vehicleId']) {
    assert.equal(schemas.DriverTrip.shape[field], undefined);
    assert.ok(schemas.OpsTrip.shape[field]);
  }
  for (const op of operations.filter((o) =>
    ['listOpsTrips', 'createTrip', 'assignTrip', 'rescheduleTrip', 'cancelTrip'].includes(
      o.operationId,
    ),
  ))
    assert.equal(op.response, 'OpsTrip');
});
test('nullable named objects remain nullable in generated OpenAPI', () => {
  const sample = exampleCases.find((e) => e.name === 'never-subscribed');
  assert.ok(validate(sample.schema)(sample.value));
  assert.equal(validate('MembershipResponse')({ data: null }), false);
});
test('prose JSON examples match the same executable response schemas', async () => {
  const markdown = await readFile(
    new URL('../../api/response-examples.md', import.meta.url),
    'utf8',
  );
  const examples = [...markdown.matchAll(/```json\n([\s\S]*?)\n```/g)];
  assert.equal(examples.length, 3, 'error, membership and live-trip examples must remain covered');
  for (const match of examples) {
    const value = JSON.parse(match[1]);
    const name = value.error
      ? 'ErrorResponse'
      : value.data?.membership
        ? 'MembershipResponse'
        : 'LiveTripResponse';
    assert.equal(schemas[name].safeParse(value).success, true, name);
    assert.ok(validate(name)(value), name);
  }
});
test('rider membership cannot carry ops-only identity or provider fields', () => {
  const sample = structuredClone(exampleCases[0].value);
  sample.data.providerReference = 'private';
  assert.equal(schemas.MembershipResponse.safeParse(sample).success, false);
  assert.equal(validate('MembershipResponse')(sample), false);
});
test('weekly, biweekly and monthly requests are supported; annual is historical only', () => {
  const input = {
    plan: 'monthly',
    routeId: 'route',
    legs: [
      {
        direction: 'outbound',
        scheduleId: 'a',
        patternVersionId: 'b',
        pickupOccurrenceId: 'c',
        dropoffOccurrenceId: 'd',
      },
      {
        direction: 'return',
        scheduleId: 'e',
        patternVersionId: 'f',
        pickupOccurrenceId: 'g',
        dropoffOccurrenceId: 'h',
      },
    ],
    useCredit: true,
  };
  assert.equal(schemas.PurchaseInput.safeParse(input).success, true);
  for (const plan of ['weekly', 'biweekly', 'monthly']) {
    assert.equal(schemas.PurchaseInput.safeParse({ ...input, plan }).success, true);
    assert.equal(validate('PurchaseInput')({ ...input, plan }), true);
  }
  assert.equal(schemas.PurchaseInput.safeParse({ ...input, plan: 'annual' }).success, false);
  assert.equal(validate('PurchaseInput')({ ...input, plan: 'annual' }), false);
  assert.equal(schemas.PurchaseSelection.safeParse({ ...input, plan: 'annual' }).success, true);
  assert.equal(schemas.PurchaseInput.safeParse({ ...input, plan: 'quarterly' }).success, false);
  assert.equal(schemas.PurchaseInput.safeParse({ ...input, amount: 1 }).success, false);
});
test('boarding proof is a bounded discriminated union, not optional fields', () => {
  assert.equal(
    schemas.BoardingInput.safeParse({ kind: 'photo', reservationId: 'r' }).success,
    true,
  );
  assert.equal(
    schemas.BoardingInput.safeParse({ kind: 'code', code: 'AB23', reservationId: 'r' }).success,
    false,
  );
  assert.equal(schemas.BoardingInput.safeParse({ kind: 'qr' }).success, false);
});
test('GPS requires stable fix identity and has no client receipt timestamp', () => {
  const fix = {
    clientFixId: '00000000-0000-4000-8000-000000000001',
    capturedAt: '2026-09-14T12:00:00Z',
    latitude: 5.6,
    longitude: -0.2,
  };
  assert.equal(schemas.PositionInput.safeParse(fix).success, true);
  assert.equal(
    schemas.PositionInput.safeParse({ ...fix, receivedAt: fix.capturedAt }).success,
    false,
  );
  assert.equal(schemas.PositionInput.safeParse({ ...fix, latitude: 100 }).success, false);
});
test('private and ops operations declare authentication; worker access is maintenance-only', () => {
  for (const o of operations) {
    const api = spec.paths[o.path][o.method];
    if (o.access !== 'public' && o.access !== 'provider_signature')
      assert.ok(api.security.length > 0, o.path);
    if (api.security.some((s) => s.workerAuth))
      assert.ok(o.path.startsWith('/v1/ops/maintenance/'));
  }
  assert.deepEqual(spec.paths['/v1/trips/{id}/live'].get.security, [{ bearerAuth: [] }]);
});
test('bootstrap is public; build policy distinguishes app and platform', () => {
  assert.deepEqual(spec.paths['/bootstrap'].get.security, []);
  assert.equal(spec.paths['/flags'], undefined);
  assert.equal(spec.paths['/v1/config'], undefined);
  assert.ok(spec.paths['/v1/ops/min-versions/{app}/{platform}']);
});
test('editable ops commands declare If-Match and replay-safe mutation headers', () => {
  for (const o of operations.filter((o) => o.etag)) {
    const p = spec.paths[o.path][o.method];
    assert.ok(p.parameters.some((x) => x.name === 'If-Match' && x.required));
    assert.ok(p.responses['412']);
    assert.ok(p.responses['428']);
  }
});
test('domain cross-field rules are explicitly not claimed as schema-only proof', () => {
  // A response-schema test must not be reported as proof of access/state logic.
  assert.ok(
    operations.every(
      (o) => spec.paths[o.path][o.method]['x-implementation-status'] === 'design_only',
    ),
  );
});

test('catalog drafts require bounded configured geometry; editable lists expose resource tokens', () => {
  const point = { latitude: 5.6, longitude: -0.2 };
  const input = {
    stops: [
      { stopId: 'one', name: 'Depot', location: point },
      { stopId: 'one', name: 'Second visit', location: point },
    ],
    geometry: {
      points: [point, { ...point, longitude: -0.21 }, point],
      stopDistancesMeters: [0, 2200],
    },
  };
  assert.equal(schemas.PatternVersionInput.safeParse(input).success, true);
  assert.equal(validate('PatternVersionInput')(input), true);
  for (const bad of [
    { ...input, geometry: undefined },
    { ...input, geometry: { ...input.geometry, points: [point] } },
    { ...input, geometry: { ...input.geometry, stopDistancesMeters: [0, -1] } },
    { ...input, geometry: { ...input.geometry, points: Array(10001).fill(point) } },
  ]) {
    assert.equal(schemas.PatternVersionInput.safeParse(bad).success, false);
    // Ajv sees JSON, where undefined properties are absent.
    assert.equal(validate('PatternVersionInput')(JSON.parse(JSON.stringify(bad))), false);
  }
  for (const name of ['Route', 'Stop', 'PatternVersion', 'Driver']) {
    assert.ok(schemas[name].shape.editToken);
    assert.ok(spec.components.schemas[name].required.includes('editToken'));
  }
  for (const field of ['effectiveFrom', 'effectiveTo', 'revision'])
    assert.ok(schemas.PatternVersion.shape[field]);
});

test('runtime subset implements only selected cutover operations and contains no deferred detail GET', async () => {
  const runtime = JSON.parse(
    await readFile(
      new URL('../../../services/api-next/src/http/contract.json', import.meta.url),
      'utf8',
    ),
  );
  let count = 0;
  for (const [path, methods] of Object.entries(runtime.paths))
    for (const [method, operation] of Object.entries(methods)) {
      count++;
      // Documentation examples are captured evidence, not a second contract.
      // Remove only captured examples; original design examples and every
      // schema/header/status stay pinned.
      const withoutCapturedExamples = structuredClone(operation);
      const removeCaptured = (media) => {
        if (!media?.examples) return;
        for (const name of Object.keys(media.examples))
          if (/^staging_\d+$/.test(name)) delete media.examples[name];
        if (Object.keys(media.examples).length === 0) delete media.examples;
      };
      for (const response of Object.values(withoutCapturedExamples.responses))
        removeCaptured(response.content?.['application/json']);
      removeCaptured(withoutCapturedExamples.requestBody?.content?.['application/json']);
      assert.deepEqual(withoutCapturedExamples, spec.paths[path][method]);
      assert.notEqual(operation['x-delivery-stage'], 'deferred');
    }
  assert.equal(count, 208);
  assert.equal(
    runtime.paths['/v1/ops/network/service-day'].get.operationId,
    'getOpsRouteServiceDay',
  );
  assert.equal(runtime.paths['/v1/me/reservations/{id}'].get.operationId, 'getReservation');
  assert.equal(runtime.paths['/v1/ops/routes/{id}'].get, undefined);
  assert.equal(runtime.paths['/v1/ops/stops/{id}'].get, undefined);
  assert.equal(runtime.paths['/v1/ops/drivers/{id}'].get, undefined);
  // Single-resource vehicle reads stay deferred: the ops list carries the row
  // version, so a detail GET adds surface without answering a requirement.
  assert.equal(runtime.paths['/v1/ops/vehicles/{id}'].get, undefined);
  assert.equal(schemas.CredentialIssue.safeParse({}).success, true);
  assert.equal(schemas.CredentialIssue.safeParse({ code: 'DR-B7K9' }).success, true);
  assert.ok(runtime.paths['/v1/auth/driver/pin'].post.responses['423']);
});

test('installed and updated commuter apps can sign up without claiming a different terms version', () => {
  const bodies = {
    GoogleSignIn: { idToken: 'fixture-token' },
    AppleSignIn: { idToken: 'fixture-token' },
    EmailSignup: { email: 'terms@example.invalid', firstName: 'Ama', lastName: 'Mensah' },
    PhoneRegistration: {
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'terms@example.invalid',
      password: 'NewTermsFixture839!Colour',
    },
  };
  for (const [name, body] of Object.entries(bodies)) {
    for (const termsVersion of ['2026-10-14', '2026-11-22']) {
      const input = { ...body, acceptedTerms: true, termsVersion };
      assert.equal(schemas[name].parse(input).termsVersion, termsVersion, name);
    }
    assert.equal(
      schemas[name].safeParse({ ...body, acceptedTerms: true, termsVersion: '2026-01-01' }).success,
      false,
      name,
    );
    assert.equal(
      schemas[name].safeParse({ ...body, acceptedTerms: false, termsVersion: '2026-11-22' })
        .success,
      false,
      name,
    );
  }
});
