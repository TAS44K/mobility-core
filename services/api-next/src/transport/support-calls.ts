import { createHmac } from 'node:crypto';
import type { PoolClient, QueryResultRow } from 'pg';
import { phoneIdentity } from '../auth/phone-otp.js';
import { ghanaPhone } from '../notifications/mnotify.js';
import type { Actor, Body, Dependencies } from './service.js';
import { fail } from './errors.js';
import { fleetId } from './fleet.js';

type Keys = Pick<Dependencies, 'cursorSecret' | 'supportPhoneKey'>;
type ContactKind = 'rider' | 'driver' | 'liaison';
type Contact = {
  kind: ContactKind;
  personId: string | null;
  name: string | null;
  phone: string | null;
  source: 'verified_rider_phone' | 'driver_directory' | null;
  unavailableReason: 'not_linked' | 'phone_unavailable' | null;
  contactToken: string | null;
};
function normalizePhone(value: unknown) {
  if (typeof value !== 'string') return null;
  try {
    return ghanaPhone(value);
  } catch {
    return null;
  }
}
export async function caseCallContacts(
  c: PoolClient,
  caseId: string,
  keys: Keys,
  lock = false,
): Promise<Contact[]> {
  const person = (
    await c.query(
      `SELECT p.id,p.display_name,p.role,p.phone FROM app.support_cases sc JOIN app.users p ON p.id=sc.person_id
     WHERE sc.id=$1 AND p.deleted_at IS NULL ${lock ? 'FOR SHARE OF p' : ''}`,
      [caseId],
    )
  ).rows[0];
  if (!person) fail(404, 'not_found', 'Support case not found.');
  const kinds: ContactKind[] = ['rider', 'driver', 'liaison'];
  const contacts = kinds.map((kind): Contact => ({
    kind,
    personId: null,
    name: null,
    phone: null,
    source: null,
    unavailableReason: 'not_linked',
    contactToken: null,
  }));
  if (person.role !== 'commuter' && person.role !== 'driver') return contacts;
  const contact = contacts[person.role === 'commuter' ? 0 : 1]!;
  contact.personId = person.id;
  contact.name = person.display_name || null;
  contact.unavailableReason = 'phone_unavailable';
  if (person.role === 'commuter') {
    const phone = normalizePhone(person.phone);
    if (phone && keys.supportPhoneKey) {
      const verified = await c.query(
        `SELECT v.phone_hash FROM app.commuter_phone_verifications v
        WHERE v.user_id=$1 AND v.revoked_at IS NULL AND v.phone_hash=$2 AND NOT EXISTS
        (SELECT 1 FROM app.phone_verification_reviews r WHERE r.user_id=v.user_id AND r.closed_at IS NULL)
        ${lock ? 'FOR SHARE OF v' : ''}`,
        [person.id, phoneIdentity(phone, keys.supportPhoneKey).phoneHash],
      );
      if (verified.rowCount) {
        contact.phone = phone;
        contact.source = 'verified_rider_phone';
      }
    }
  } else {
    const d = (
      await c.query(
        `SELECT phone,name FROM app.drivers WHERE user_id=$1 AND archived_at IS NULL ${lock ? 'FOR SHARE' : ''}`,
        [person.id],
      )
    ).rows[0];
    if (d) {
      contact.name = d.name || contact.name;
      contact.phone = normalizePhone(d.phone);
      if (contact.phone) contact.source = 'driver_directory';
    }
  }
  if (contact.phone) {
    contact.unavailableReason = null;
    contact.contactToken = createHmac('sha256', keys.cursorSecret)
      .update(JSON.stringify(['case-phone-v1', caseId, contact.kind, person.id, contact.phone]))
      .digest('hex');
  }
  return contacts;
}
export function normalizeSupportCall(input: Body): Body {
  if (!['rider', 'driver'].includes(String(input.participantKind)))
    fail(400, 'invalid_call_participant', 'Choose a linked case participant.');
  if (typeof input.contactToken !== 'string' || !/^[a-f0-9]{64}$/.test(input.contactToken))
    fail(400, 'invalid_call_contact', 'Select a current case contact.');
  if (!['ended', 'no_answer', 'failed', 'cancelled'].includes(String(input.outcome)))
    fail(400, 'invalid_call_outcome', 'Select a call outcome.');
  if (
    input.occurredAt !== null &&
    (typeof input.occurredAt !== 'string' || !Number.isFinite(Date.parse(input.occurredAt)))
  )
    fail(400, 'invalid_call_time', 'Enter a valid call outcome time or leave it unknown.');
  const duration =
    input.outcome === 'ended' ? input.durationSeconds : (input.durationSeconds ?? null);
  if (
    duration !== null &&
    (input.outcome !== 'ended' ||
      typeof duration !== 'number' ||
      !Number.isInteger(duration) ||
      duration < 0 ||
      duration > 2147483647)
  )
    fail(
      400,
      'invalid_call_duration',
      'Use whole seconds for a completed call, or leave the duration unknown.',
    );
  return {
    participantKind: input.participantKind!,
    personId: fleetId(input.personId),
    contactToken: input.contactToken,
    outcome: input.outcome!,
    occurredAt:
      input.occurredAt === null ? null : new Date(input.occurredAt as string).toISOString(),
    durationSeconds: duration!,
  };
}
export async function recordSupportCall(
  c: PoolClient,
  actor: Actor,
  row: QueryResultRow,
  body: Body,
  cmd: string,
  keys: Keys,
) {
  if (row.owner_id !== actor.userId)
    fail(403, 'case_owner_required', 'The current owner must record this call.');
  const contacts = await caseCallContacts(c, row.id, keys, true);
  if (
    !contacts.some(
      (p) =>
        p.kind === body.participantKind &&
        p.personId === body.personId &&
        p.contactToken === body.contactToken &&
        p.phone,
    )
  )
    fail(
      409,
      'call_contact_changed',
      'This contact has changed or is unavailable. Select the participant again.',
    );
  const inserted = await c.query(
    `INSERT INTO app.support_case_calls(case_id,participant_kind,recorded_by,command_id,outcome,occurred_at,duration_seconds)
    SELECT $1,$2,$3,$4,$5,$6::timestamptz,$7 WHERE $6::timestamptz IS NULL OR $6::timestamptz<=clock_timestamp() RETURNING id`,
    [
      row.id,
      body.participantKind,
      actor.userId,
      cmd,
      body.outcome,
      body.occurredAt,
      body.durationSeconds,
    ],
  );
  if (!inserted.rowCount)
    fail(400, 'future_call_time', 'A reported call outcome cannot be in the future.');
}
export async function listCaseCalls(c: PoolClient, caseId: string, params: unknown[]) {
  if (
    !(
      await c.query('SELECT id FROM app.support_cases WHERE id=$1 AND person_id IS NOT NULL', [
        caseId,
      ])
    ).rowCount
  )
    fail(404, 'not_found', 'Support case not found.');
  const rows = (
    await c.query(
      `SELECT h.*,sc.person_id,p.display_name AS person_name,d.name AS driver_name,u.display_name AS recorder_name,
    to_char(h.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
    FROM app.support_case_calls h JOIN app.support_cases sc ON sc.id=h.case_id JOIN app.users p ON p.id=sc.person_id
    JOIN app.users u ON u.id=h.recorded_by LEFT JOIN app.drivers d ON d.user_id=p.id AND h.participant_kind='driver'
    WHERE h.case_id=$4 AND ($1::timestamptz IS NULL OR (h.recorded_at,h.id)<($1::timestamptz,$2::uuid))
    ORDER BY h.recorded_at DESC,h.id DESC LIMIT $3`,
      [...params, caseId],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    cursor_time: r.cursor_time,
    data: {
      id: r.id,
      participantKind: r.participant_kind,
      personId: r.person_id,
      personName: r.driver_name || r.person_name || null,
      recordedById: r.recorded_by,
      recordedByName: r.recorder_name || null,
      recordedAt: r.recorded_at.toISOString(),
      occurredAt: r.occurred_at?.toISOString() ?? null,
      durationSeconds: r.duration_seconds,
      outcome: r.outcome,
      source: 'staff_report',
    },
  }));
}
