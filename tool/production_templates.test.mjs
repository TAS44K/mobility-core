import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import YAML from 'yaml';

test('production Ops security headers retain the reviewed staging protections', async () => {
  const staging = YAML.parse(
    await readFile(new URL('../render.yaml', import.meta.url), 'utf8'),
  ).services.find((service) => service.name === 'trotxi-ops-staging');
  const production = JSON.parse(
    await readFile(new URL('../ops/production/ops.template.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(
    production.headers.map((header) => ({
      ...header,
      value: header.value.replace('__API_ORIGIN__', 'https://trotxi-api-staging.onrender.com'),
    })),
    staging.headers,
  );
});

test('manual release jobs check enforceable approvals before secrets or build reservations', async () => {
  for (const file of ['production-release.yml', 'mobile-store-release.yml']) {
    const workflow = YAML.parse(
      await readFile(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8'),
    );
    assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
    for (const job of Object.values(workflow.jobs)) {
      assert.match(job.if, /github.ref == 'refs\/heads\/main'/);
      const gate = job.steps.findIndex((step) =>
        step.run?.includes('tool/production_environment_check.py'),
      );
      assert.ok(gate >= 0, `${file}: missing environment protection check`);
      for (const [index, step] of job.steps.entries()) {
        if (
          Object.values(step.env ?? {}).some((value) => String(value).includes('secrets.')) ||
          step.run?.includes('reserve_mobile_build.py')
        )
          assert.ok(index > gate, `${file}: credentials/reservation precede approval guard`);
      }
    }
  }
});

test('mNotify setup covers Render egress changes before a live send', async () => {
  const text = await readFile(
    new URL('../docs/operations/mnotify-phone-sign-in.md', import.meta.url),
    'utf8',
  );
  const setup = text.split('## Enable delivery')[1].split('## API sequence')[0];
  assert.match(setup, /Connect\s*>\s*Outbound/i);
  assert.match(setup, /allowlist/i);
  assert.match(setup, /CIDR/i);
  assert.match(setup, /restart|redeploy/i);
  assert.match(setup, /403/);
});
