import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { enqueueDueReportRuns } from '../src/transport/report-schedules.js';
import { supportFixture } from './helpers/support-case-fixture.js';

const schedules = '/v1/ops/reports/schedules';
const recipients = '/v1/ops/reports/schedule-recipients';
const draft = (recipientIds: string[]) => ({
  name: 'Weekly network review',
  report: 'network_performance',
  format: 'csv',
  frequency: 'weekly',
  localTime: '06:00',
  timezone: 'Africa/Accra',
  recipientIds,
});
const read = (response: { statusCode: number; body: string; json(): any }, status = 200) => {
  assert.equal(response.statusCode, status, response.body);
  return response.json().data;
};

test('OPS-REPORT-SCHED-01 creator, directory, retry and exact protected receipt', async (t) => {
  const f = await supportFixture(t);
  assert.deepEqual(read(await f.call('GET', schedules)), []);
  const pending = (
    await f.owner.query(
      "INSERT INTO app.users(role,ops_invite_pending) VALUES ('admin',true) RETURNING id",
    )
  ).rows[0].id;
  const names = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await f.call('GET', recipients + '?limit=1' + (cursor ? '&cursor=' + cursor : ''));
    const [row] = read(page);
    assert.ok(!names.has(row.id));
    names.add(row.id);
    cursor = page.json().page.nextCursor;
  } while (cursor);
  assert.ok(names.has(f.people.staff!) && names.has(f.people.owner!));
  assert.ok(!names.has(pending) && !names.has(f.people.rider!));
  read(await f.call('POST', schedules, 'owner', draft([pending])), 409);
  read(await f.call('POST', schedules, 'owner', draft([])), 400);
  read(
    await f.call('POST', schedules, 'owner', { ...draft([f.people.staff!]), format: 'pdf' }),
    400,
  );
  const body = draft([f.people.owner!, f.people.staff!]);
  const key = randomUUID();
  const creates = await Promise.all([
    f.call('POST', schedules, 'owner', body, undefined, key),
    f.call(
      'POST',
      schedules,
      'owner',
      { ...body, recipientIds: [...body.recipientIds].reverse() },
      undefined,
      key,
    ),
  ]);
  const [created, replayed] = creates.map((r) => read(r, 201));
  assert.equal(replayed.id, created.id);
  assert.equal(new Date(created.nextRunAt).getUTCDay(), 1);
  assert.equal(new Date(created.nextRunAt).getUTCHours(), 6);
  assert.ok(new Date(created.nextRunAt) > new Date(created.createdAt));
  assert.equal(read(await f.call('GET', schedules)).length, 1);
  assert.equal(read(await f.call('GET', schedules + '/' + created.id)).id, created.id);
  assert.deepEqual(read(await f.call('GET', schedules + '/' + created.id + '/runs')), []);
  read(
    await f.call('POST', schedules, 'owner', { ...body, name: 'Changed title' }, undefined, key),
    409,
  );
  assert.deepEqual(read(await f.call('GET', schedules, 'staff')), []);
  read(await f.call('GET', schedules + '/' + created.id, 'staff'), 404);
  read(await f.call('GET', schedules + '/' + created.id + '/runs', 'staff'), 404);
  read(await f.call('GET', recipients, 'rider'), 403);
});

test('OPS-REPORT-SCHED-02 Accra calendar boundary before, at and after scheduled time', async (t) => {
  const f = await supportFixture(t);
  for (const [frequency, time, instant, next] of [
    ['daily', '08:30', '2026-12-03T08:29:59.999Z', '2026-12-03T08:30:00.000Z'],
    ['daily', '08:30', '2026-12-03T08:30:00.000Z', '2026-12-04T08:30:00.000Z'],
    ['weekly', '06:00', '2026-12-07T06:00:00.000Z', '2026-12-14T06:00:00.000Z'],
    ['weekly', '06:00', '2026-12-06T23:59:00.000Z', '2026-12-07T06:00:00.000Z'],
    ['monthly', '07:00', '2026-12-01T06:59:00.000Z', '2026-12-01T07:00:00.000Z'],
    ['monthly', '07:00', '2026-12-31T23:55:00.000Z', '2027-01-01T07:00:00.000Z'],
  ]) {
    const q = await f.runtime.query('SELECT app.next_ops_report_run($1,$2,$3) AS next', [
      frequency,
      time,
      instant,
    ]);
    assert.equal(q.rows[0].next.toISOString(), next);
  }
});

test('OPS-REPORT-SCHED-03 durable due occurrence rechecks owner/recipients and never asserts delivery', async (t) => {
  const f = await supportFixture(t);
  const first = read(
    await f.call('POST', schedules, 'owner', draft([f.people.staff!, f.people.lead!])),
    201,
  );
  const second = read(await f.call('POST', schedules, 'lead', draft([f.people.staff!])), 201);
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [f.people.staff]);
  const due = async (ids: string[]) =>
    f.owner.query(
      "UPDATE app.ops_report_schedules SET next_run_at=clock_timestamp()-interval '1 second' WHERE id=ANY($1::uuid[])",
      [ids],
    );
  await due([first.id, second.id]);
  const attempts = await Promise.all([
    enqueueDueReportRuns(f.runtime, 10),
    enqueueDueReportRuns(f.runtime, 10),
  ]);
  assert.equal(
    attempts.reduce((n, v) => n + v.considered, 0),
    2,
  );
  const [one] = read(await f.call('GET', schedules + '/' + first.id + '/runs'));
  const [two] = read(await f.call('GET', schedules + '/' + second.id + '/runs', 'lead'));
  assert.equal(one.status, 'queued');
  assert.equal(one.recipientCount, 1);
  assert.equal(one.deliveredCount, null);
  assert.equal(two.status, 'no_eligible_recipients');
  assert.equal(two.recipientCount, 0);
  assert.equal(two.deliveredCount, null);
  const actual = await f.owner.query(
    'SELECT user_id FROM app.ops_report_run_recipients WHERE run_id=$1',
    [one.id],
  );
  assert.deepEqual(
    actual.rows.map((r) => r.user_id),
    [f.people.lead],
  );
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [f.people.owner]);
  await due([first.id]);
  await enqueueDueReportRuns(f.runtime, 10);
  const runs = await f.owner.query(
    'SELECT status FROM app.ops_report_runs WHERE schedule_id=$1 ORDER BY created_at',
    [first.id],
  );
  assert.deepEqual(
    runs.rows.map((r) => r.status),
    ['queued', 'owner_ineligible'],
  );
  assert.equal((await enqueueDueReportRuns(f.runtime, 10)).considered, 0);
});

test('OPS-REPORT-FILE-01/02 snapshot uses completed service dates and remains bound to its owner and run', async (t) => {
  const f = await supportFixture(t);
  const schedule = read(await f.call('POST', schedules, 'owner', draft([f.people.lead!])), 201);
  const addTrip = async (day: string, state: string) => {
    const result = await f.owner.query(
      `INSERT INTO app.trips(schedule_id,pattern_version_id,departure_id,service_date,scheduled_at,status)
     SELECT id,pattern_version_id,departure_id,$2::date,$2::date+time '07:00','scheduled' FROM app.service_schedules WHERE id=$1 RETURNING id`,
      [f.input.legs[0]!.scheduleId, day],
    );
    if (state === 'cancelled')
      await f.owner.query("UPDATE app.trips SET status='cancelled',version=version+1 WHERE id=$1", [
        result.rows[0].id,
      ]);
  };
  await addTrip('2025-01-02', 'scheduled');
  await addTrip('2025-01-31', 'cancelled');
  await addTrip('2025-02-01', 'scheduled');
  await addTrip('2025-01-01', 'cancelled');
  async function generate(when: string) {
    await f.owner.query('UPDATE app.ops_report_schedules SET next_run_at=$2 WHERE id=$1', [
      schedule.id,
      when,
    ]);
    await enqueueDueReportRuns(f.runtime, 1);
    return read(await f.call('GET', schedules + '/' + schedule.id + '/runs'))[0];
  }
  const populated = await generate('2025-02-01T06:00:00Z');
  assert.equal(populated.fileAvailable, true);
  const path = '/v1/ops/reports/runs/' + populated.id + '/file';
  const file = read(await f.call('GET', path));
  assert.equal(file.runId, populated.id);
  assert.equal(
    file.csv,
    'from_date,to_date,completed_trips,cancelled_trips,other_departures\r\n2025-01-02,2025-01-31,0,1,1\r\n',
  );
  await addTrip('2025-01-12', 'cancelled');
  assert.deepEqual(read(await f.call('GET', path)), file);
  const empty = await generate('2019-02-01T06:00:00Z');
  assert.match(
    read(await f.call('GET', '/v1/ops/reports/runs/' + empty.id + '/file')).csv,
    /0,0,0\r\n$/,
  );
  assert.equal(empty.deliveredCount, null);
  read(await f.call('GET', path, 'lead'), 404);
  const old = await f.owner.query(
    "INSERT INTO app.ops_report_runs(schedule_id,due_at,status) VALUES ($1,'2018-01-01','queued') RETURNING id",
    [schedule.id],
  );
  read(await f.call('GET', '/v1/ops/reports/runs/' + old.rows[0].id + '/file'), 404);
  await f.owner.query("UPDATE app.users SET role='commuter' WHERE id=$1", [f.people.owner]);
  read(await f.call('GET', path, 'owner'), 403);
});
