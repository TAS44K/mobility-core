import type { ReportMail } from '../../src/notifications/report-mail.js';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { setup } from './financial-fixture.js';
import { createTransportApp } from '../../src/http/app.js';

export async function supportFixture(
  t: TestContext,
  supportPhoneKey?: Buffer,
  reportMail?: ReportMail,
) {
  const f = await setup(t);
  await f.owner.query("UPDATE app.users SET display_name='Case owner' WHERE id=$1", [f.adminId]);
  await f.owner.query("UPDATE app.users SET display_name='Review rider' WHERE id=$1", [
    f.actor.userId,
  ]);
  const add = async (name: string, supervisor: boolean) =>
    (
      await f.owner.query(
        "INSERT INTO app.users(role,display_name,is_superadmin) VALUES ('admin',$1,$2) RETURNING id",
        [name, supervisor],
      )
    ).rows[0].id as string;
  const lead = await add('Review supervisor', true),
    second = await add('Other supervisor', true),
    staff = await add('Case colleague', false);
  const people: Record<string, string> = {
    owner: f.adminId,
    lead,
    second,
    staff,
    rider: f.actor.userId,
  };
  for (const id of [f.adminId, lead, second, staff])
    await f.owner.query('INSERT INTO app.test_fin_sessions VALUES ($1,true)', [id]);
  const app = await createTransportApp({
    pool: f.runtime,
    reportMail,
    ...(supportPhoneKey ? { supportPhoneKey } : {}),
    cursorSecret: Buffer.alloc(32, 18),
    authorizeSession: f.dependencies.authorizeSession,
    verifyAccess: async (header) => {
      const who = header.slice(7),
        id = people[who];
      return id ? { userId: id, sessionId: id } : null;
    },
    coordinateReservations: async () => {
      throw Error('Support must not change reservations');
    },
    minimumBuilds: { ops: 1, driver: { ios: 1, android: 1 }, commuter: { ios: 1, android: 1 } },
  });
  t.after(() => app.close());
  const call = (
    method: 'GET' | 'POST',
    url: string,
    who = 'owner',
    payload?: Record<string, unknown>,
    match?: string,
    key = randomUUID(),
  ) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: 'Bearer ' + who,
        'x-trotxi-client': 'ops',
        'x-trotxi-build': '1',
        ...(method === 'POST' ? { 'idempotency-key': key } : {}),
        ...(match ? { 'if-match': match } : {}),
      },
      ...(payload ? { payload } : {}),
    });
  const newCase = {
    personId: f.actor.userId,
    subject: 'Missed pickup follow-up',
    category: 'journey',
    routeId: f.input.routeId,
    priority: 'normal',
    description: 'Review the changed pickup point with the rider.',
  };
  return { ...f, app, call, people, newCase };
}
