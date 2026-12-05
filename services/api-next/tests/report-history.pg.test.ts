import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { enqueueDueReportRuns } from '../src/transport/report-schedules.js';
import { supportFixture } from './helpers/support-case-fixture.js';

const history = '/v1/ops/reports/runs';
const schedules = '/v1/ops/reports/schedules';

test('OPS-REPORT-HISTORY-01 paginates owned runs across schedules and reads the selected immutable roster', async (t) => {
  const f = await supportFixture(t);
  const firstRead = await f.call('GET', history);
  assert.equal(firstRead.statusCode, 200, firstRead.body);
  assert.deepEqual(firstRead.json().data, []);

  async function create(name: string, owner: string, recipients: string[]) {
    const response = await f.call('POST', schedules, owner, {
      name,
      report: 'network_performance',
      format: 'csv',
      frequency: 'daily',
      localTime: '06:00',
      timezone: 'Africa/Accra',
      recipientIds: recipients,
    });
    assert.equal(response.statusCode, 201, response.body);
    return response.json().data.id as string;
  }
  const a = await create('Morning network report', 'owner', [f.people.lead!, f.people.staff!]);
  const b = await create('Evening network report', 'owner', [f.people.staff!]);
  const other = await create('Independent report', 'second', [f.people.staff!]);
  // Identical due times force the stable run ID tie-breaker on page boundaries.
  await f.owner.query(
    "UPDATE app.ops_report_schedules SET next_run_at='2025-11-25T06:00:00Z' WHERE id=ANY($1::uuid[])",
    [[a, b, other]],
  );
  assert.equal((await enqueueDueReportRuns(f.runtime, 10)).considered, 3);
  const first = await f.call('GET', history + '?limit=1');
  assert.equal(first.statusCode, 200, first.body);
  const page1 = first.json();
  assert.equal(page1.data.length, 1);
  assert.ok(page1.page.nextCursor);
  const cursor = encodeURIComponent(page1.page.nextCursor);
  const last = await f.call('GET', history + '?limit=1&cursor=' + cursor);
  assert.equal(last.statusCode, 200, last.body);
  const page2 = last.json();
  assert.equal(page2.page.nextCursor, null);
  const rows = [...page1.data, ...page2.data];
  assert.notEqual(rows[0].id, rows[1].id);
  assert.deepEqual(new Set(rows.map((r) => r.scheduleId)), new Set([a, b]));
  assert.equal(
    (await f.call('GET', history + '?limit=1&cursor=' + cursor, 'second')).statusCode,
    400,
  );
  const selected = rows.find((r) => r.scheduleId === a)!;
  assert.equal(selected.scheduleName, 'Morning network report');
  assert.equal(selected.recipientCount, 2);
  assert.equal(selected.deliveredCount, null);
  assert.equal(selected.fileAvailable, true);
  assert.ok(!Number.isNaN(Date.parse(selected.generatedAt)));
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [f.people.staff]);
  const detailUrl = history + '/' + selected.id;
  const result = await f.call('GET', detailUrl);
  assert.equal(result.statusCode, 200, result.body);
  const detail = result.json().data;
  const { recipients, ...summary } = detail;
  assert.deepEqual(summary, selected);
  assert.equal(recipients.length, 2);
  assert.deepEqual(
    recipients.find((r: { id: string }) => r.id === f.people.staff),
    {
      id: f.people.staff,
      name: 'Case colleague',
      currentEligibility: 'ineligible',
      deliveryStatus: 'unavailable',
      mailServerAcceptedAt: null,
      attempts: [],
      retryAvailable: false,
    },
  );
  assert.deepEqual(
    recipients.find((r: { id: string }) => r.id === f.people.lead),
    {
      id: f.people.lead,
      name: 'Review supervisor',
      currentEligibility: 'eligible',
      deliveryStatus: 'unavailable',
      mailServerAcceptedAt: null,
      attempts: [],
      retryAvailable: false,
    },
  );
  const reloaded = (await f.call('GET', detailUrl)).json().data;
  assert.deepEqual(reloaded, detail);
  await f.owner.query('UPDATE app.users SET deleted_at=clock_timestamp() WHERE id=$1', [
    f.people.staff,
  ]);
  const deletedRead = await f.call('GET', detailUrl);
  assert.equal(deletedRead.statusCode, 200, deletedRead.body);
  const hiddenName = deletedRead
    .json()
    .data.recipients.find((r: { id: string }) => r.id === f.people.staff);
  assert.deepEqual(hiddenName, {
    id: f.people.staff,
    name: null,
    currentEligibility: 'ineligible',
    deliveryStatus: 'unavailable',
      mailServerAcceptedAt: null,
    attempts: [],
    retryAvailable: false,
  });
  const file = await f.call('GET', detailUrl + '/file');
  assert.equal(file.statusCode, 200, file.body);
  assert.equal(file.json().data.runId, selected.id);
  assert.equal((await f.call('GET', detailUrl, 'second')).statusCode, 404);
  assert.equal((await f.call('GET', history + '/' + randomUUID())).statusCode, 404);
  assert.equal((await f.call('GET', history, 'rider')).statusCode, 403);
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [f.people.owner]);
  assert.equal((await f.call('GET', detailUrl)).statusCode, 403);
  assert.equal((await f.call('GET', history)).statusCode, 403);
});

test('OPS-REPORT-HISTORY-02 legacy run with a measured empty roster keeps unavailable file and delivery evidence', async (t) => {
  const f = await supportFixture(t);
  const made = await f.call('POST', schedules, 'owner', {
    name: 'Legacy',
    report: 'network_performance',
    format: 'csv',
    frequency: 'weekly',
    localTime: '06:00',
    timezone: 'Africa/Accra',
    recipientIds: [f.people.lead!],
  });
  assert.equal(made.statusCode, 201, made.body);
  const id = made.json().data.id;
  const saved = await f.owner.query(
    "INSERT INTO app.ops_report_runs(schedule_id,due_at,status) VALUES ($1,'2025-01-05T06:00:00Z','no_eligible_recipients') RETURNING id",
    [id],
  );
  const result = await f.call('GET', history + '/' + saved.rows[0].id);
  assert.equal(result.statusCode, 200, result.body);
  const detail = result.json().data;
  assert.equal(detail.id, saved.rows[0].id);
  assert.equal(detail.recipientCount, 0);
  assert.deepEqual(detail.recipients, []);
  assert.equal(detail.fileAvailable, false);
  assert.equal(detail.filePeriod, null);
  assert.equal(detail.generatedAt, null);
  assert.equal(detail.deliveredCount, null);
});
