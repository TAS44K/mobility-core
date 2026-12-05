import type { PoolClient } from 'pg';
import type { Actor, Body, Outcome } from './service.js';
import { fail } from './errors.js';
import type { cursorCodec } from './cursor.js';

export const messageCommands = [
  'startOpsConversation',
  'sendOpsMessage',
  'readOpsMessages',
] as const;
export const messageReads = ['listOpsConversations', 'listOpsMessages'] as const;
export type MessageCommand = (typeof messageCommands)[number];
export type MessageRead = (typeof messageReads)[number];

export function normalizeMessage(
  operation: MessageCommand,
  input: Body,
  uuid: (value: Body[string]) => string,
) {
  if (operation === 'readOpsMessages')
    return { throughMessageId: uuid(input.throughMessageId!) } as Body;
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > 4000)
    fail(400, 'invalid_message', 'Enter a message of up to 4,000 characters.');
  if (operation === 'sendOpsMessage') return { text } as Body;
  if (
    !Array.isArray(input.recipients) ||
    input.recipients.length < 1 ||
    input.recipients.length > 20
  )
    fail(400, 'invalid_recipients', 'Choose up to twenty colleagues.');
  const recipients = [...new Set(input.recipients.map(uuid))].sort();
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  if (recipients.length > 1 && (!subject || subject.length > 120))
    fail(400, 'invalid_subject', 'Enter a group name of up to 120 characters.');
  return { text, recipients, subject: recipients.length > 1 ? subject : null } as Body;
}
export async function requireConversation(
  client: PoolClient,
  actor: Actor,
  id: string,
  lock = false,
) {
  const found = await client.query(
    'SELECT c.id FROM app.ops_conversation_members m JOIN app.ops_conversations c ON c.id=m.conversation_id WHERE m.user_id=$1 AND m.conversation_id=$2' +
      (lock ? ' FOR UPDATE OF c' : ''),
    [actor.userId, id],
  );
  if (!found.rowCount) fail(404, 'not_found', 'Conversation unavailable.');
}
export async function writeMessage(
  client: PoolClient,
  actor: Actor,
  operation: MessageCommand,
  target: string,
  body: Body,
): Promise<Outcome> {
  let id = target;
  if (operation === 'startOpsConversation') {
    const people = body.recipients as string[];
    if (people.includes(actor.userId)) fail(400, 'invalid_recipients', 'Choose another operator.');
    const members = [actor.userId, ...people].sort();
    const found = await client.query(
      "SELECT id FROM app.users WHERE id=ANY($1::uuid[]) AND role='admin' AND deleted_at IS NULL ORDER BY id FOR SHARE",
      [members],
    );
    if (found.rowCount !== members.length)
      fail(404, 'not_found', 'One or more colleagues are unavailable.');
    const row = await client.query(
      'INSERT INTO app.ops_conversations(subject,direct_key) VALUES($1,$2) ON CONFLICT(direct_key) DO UPDATE SET direct_key=EXCLUDED.direct_key RETURNING id',
      [body.subject, people.length === 1 ? members.join('/') : null],
    );
    id = row.rows[0].id;
    await client.query(
      'INSERT INTO app.ops_conversation_members(conversation_id,user_id) SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING',
      [id, members],
    );
  }
  let messageId = body.throughMessageId as string;
  if (operation === 'readOpsMessages') {
    const changed = await client.query(
      'UPDATE app.ops_conversation_members mem SET last_read_seq=GREATEST(mem.last_read_seq,msg.sequence_number) FROM app.ops_messages msg WHERE mem.conversation_id=$1 AND mem.user_id=$2 AND msg.id=$3 AND msg.conversation_id=mem.conversation_id',
      [id, actor.userId, messageId],
    );
    if (!changed.rowCount) fail(404, 'not_found', 'Message unavailable.');
  } else {
    const message = await client.query(
      'INSERT INTO app.ops_messages(conversation_id,author_id,body) VALUES ($1,$2,$3) RETURNING id,created_at',
      [id, actor.userId, body.text],
    );
    messageId = message.rows[0].id;
    await client.query(
      'UPDATE app.ops_conversations SET updated_at=(SELECT created_at FROM app.ops_messages WHERE id=$2) WHERE id=$1',
      [id, messageId],
    );
  }
  return {
    status: operation === 'readOpsMessages' ? 200 : 201,
    headers: {},
    body: { data: { conversationId: id, messageId } },
  };
}
export async function readMessages(
  client: PoolClient,
  actor: Actor,
  operation: MessageRead,
  query: Record<string, string | undefined>,
  cursors: ReturnType<typeof cursorCodec>,
  id?: string,
): Promise<Outcome> {
  const limit = Number(query.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    fail(400, 'invalid_limit', 'Page size must be between 1 and 200.');
  const context = JSON.stringify([operation, actor.userId, id ?? null]),
    now = new Date();
  const before = query.cursor ? cursors.decode(query.cursor, context, now) : undefined;
  let rows;
  if (operation === 'listOpsMessages') {
    if (!id) fail(404, 'not_found', 'Conversation unavailable.');
    await requireConversation(client, actor, id);
    rows = (
      await client.query(
        `SELECT m.id,m.body AS text, jsonb_build_object('id',u.id,'displayName',COALESCE(NULLIF(u.display_name,''),'Operator')) AS author,
      m.created_at AS "createdAt",to_char(m.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time
      FROM app.ops_messages m JOIN app.users u ON u.id=m.author_id WHERE m.conversation_id=$1 AND ($2::timestamptz IS NULL OR (m.created_at,m.id)<($2,$3::uuid))
      ORDER BY m.created_at DESC,m.id DESC LIMIT $4`,
        [id, before?.time ?? null, before?.id ?? null, limit + 1],
      )
    ).rows;
  } else {
    rows = (
      await client.query(
        `SELECT c.id,c.subject,c.updated_at AS "updatedAt",to_char(c.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
      (SELECT msg.body FROM app.ops_messages msg WHERE msg.conversation_id=c.id ORDER BY msg.sequence_number DESC LIMIT 1) AS "lastText",
      (SELECT count(*)::int FROM app.ops_messages msg WHERE msg.conversation_id=c.id AND msg.author_id<>$1 AND msg.sequence_number>me.last_read_seq) AS unread,
      (SELECT jsonb_agg(jsonb_build_object('id',u.id,'displayName',COALESCE(NULLIF(u.display_name,''),'Operator')) ORDER BY u.id)
        FROM app.ops_conversation_members mem JOIN app.users u ON u.id=mem.user_id WHERE mem.conversation_id=c.id) AS members
      FROM app.ops_conversation_members me JOIN app.ops_conversations c ON c.id=me.conversation_id WHERE me.user_id=$1 AND ($2::timestamptz IS NULL OR (c.updated_at,c.id)<($2,$3::uuid))
      ORDER BY c.updated_at DESC,c.id DESC LIMIT $4`,
        [actor.userId, before?.time ?? null, before?.id ?? null, limit + 1],
      )
    ).rows;
  }
  const visible = rows.slice(0, limit),
    last = visible.at(-1);
  const data = visible.map(({ cursor_time: _, ...row }) => ({
    ...row,
    ...(row.createdAt
      ? { createdAt: row.createdAt.toISOString() }
      : { updatedAt: row.updatedAt.toISOString() }),
  }));
  return {
    status: 200,
    headers: {},
    body: {
      data,
      page: {
        nextCursor:
          rows.length > limit && last
            ? cursors.encode(last.cursor_time, last.id, context, now)
            : null,
      },
    },
  };
}
