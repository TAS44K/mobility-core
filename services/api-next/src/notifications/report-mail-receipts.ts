import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Pool } from 'pg';
import { z } from 'zod';
import { fail } from '../transport/errors.js';

export const reportFrom = 'Trotxi <hello@notifications.trotxi.com>';
const mailbox = 'hello@notifications.trotxi.com';
const uuid = z.uuid();
const ack = { received: true } as const;

// Signing the attempt, its immutable relationships and the original envelope lets a
// later provider event recover even when the HTTP /emails acceptance receipt was lost.
export function reportBinding(
  root: Buffer,
  attempt: string,
  run: string,
  person: string,
  to: string,
) {
  const key = Buffer.from(
    hkdfSync('sha256', root, 'trotxi:report-mail:v1', 'recipient-receipt', 32),
  );
  return createHmac('sha256', key)
    .update([attempt, run, person, mailbox, to.toLowerCase()].join('\n'))
    .digest('hex');
}

const receipt = z.object({
  type: z.literal('email.delivered'),
  created_at: z.iso.datetime({ offset: true }),
  data: z.object({
    email_id: uuid,
    from: z.string().max(320),
    to: z.tuple([z.email().max(320)]),
    tags: z.object({ trotxi_attempt: uuid, trotxi_binding: z.string().regex(/^[0-9a-f]{64}$/) }),
  }),
});
export class ReportMailReceipts {
  private readonly signatureKey: Buffer;
  constructor(
    private readonly pool: Pool,
    signingSecret: string,
    private readonly root: Buffer,
  ) {
    if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(signingSecret))
      throw Error('Invalid Resend webhook signing secret');
    this.signatureKey = Buffer.from(signingSecret.slice(6), 'base64');
    if (this.signatureKey.length < 16 || this.signatureKey.length > 128 || root.length !== 32)
      throw Error('Invalid report webhook configuration');
  }

  async accept(body: Buffer, headers: IncomingHttpHeaders) {
    const id = headers['svix-id'],
      timestamp = headers['svix-timestamp'],
      signature = headers['svix-signature'];
    if (
      typeof id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
      typeof timestamp !== 'string' ||
      !/^\d{1,12}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
      typeof signature !== 'string'
    )
      fail(401, 'invalid_webhook_signature', 'Webhook authentication failed.');
    const expected = createHmac('sha256', this.signatureKey)
      .update(id + '.' + timestamp + '.')
      .update(body)
      .digest();
    const valid = signature.split(' ').some((candidate) => {
      if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(candidate)) return false;
      const mac = Buffer.from(candidate.slice(3), 'base64');
      return mac.length === expected.length && timingSafeEqual(mac, expected);
    });
    if (!valid) fail(401, 'invalid_webhook_signature', 'Webhook authentication failed.');
    let raw: unknown;
    try {
      raw = JSON.parse(body.toString('utf8'));
    } catch {
      fail(400, 'invalid_webhook_event', 'Invalid webhook event.');
    }
    const parsed = receipt.safeParse(raw);
    if (!parsed.success) return ack;
    const event = parsed.data,
      { email_id: provider, tags, to, from } = event.data;
    if (from !== reportFrom && from !== mailbox) return ack;
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const found = await c.query(
        `SELECT id,source_id,user_id FROM app.email_outbox
        WHERE kind='scheduled_report' AND report_receipt_enabled AND id=$1`,
        [tags.trotxi_attempt],
      );
      const target = found.rows[0];
      if (
        target &&
        timingSafeEqual(
          Buffer.from(tags.trotxi_binding, 'hex'),
          Buffer.from(
            reportBinding(this.root, target.id, target.source_id, target.user_id, to[0]),
            'hex',
          ),
        )
      ) {
        // Same order as a report retry, then the sender's user/attempt locks.
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
          'report-retry:' + target.source_id,
        ]);
        await c.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [target.user_id]);
        const locked = await c.query(
          `SELECT id,provider_id,first_attempt_at,state FROM app.email_outbox
          WHERE id=$1 AND first_attempt_at IS NOT NULL AND NOT EXISTS(
            SELECT 1 FROM app.email_outbox other WHERE other.provider_id=$2 AND other.id<>$1
          ) FOR UPDATE`,
          [target.id, provider],
        );
        const attempt = locked.rows[0];
        if (
          attempt &&
          (!attempt.provider_id || attempt.provider_id === provider) &&
          Date.parse(event.created_at) >= new Date(attempt.first_attempt_at).getTime() - 300000 &&
          Date.parse(event.created_at) <= Date.now() + 300000
        ) {
          // The row stores only correlation IDs and event time. Ignore unknown
          // events and conflicting IDs; there is no queue of unverified callbacks.
          await c.query(
            `INSERT INTO app.report_mail_receipts(attempt_id,provider_email_id,event_id,mail_server_accepted_at)
              VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
            [target.id, provider, id, event.created_at],
          );
          const confirmed = await c.query(
            'SELECT 1 FROM app.report_mail_receipts WHERE attempt_id=$1 AND provider_email_id=$2',
            [target.id, provider],
          );
          if (confirmed.rowCount) {
            // Pending or ambiguous handoffs stop retrying. Preserve any
            // already-final transport outcome as a separate historical fact.
            await c.query(
              `UPDATE app.email_outbox SET state='accepted',attempts=greatest(attempts,1),provider_id=$2,failure_code=NULL,
                payload_ciphertext=NULL,claim_id=NULL,lease_until=NULL WHERE id=$1 AND state='pending'`,
              [target.id, provider],
            );
            await c.query(
              `UPDATE app.email_outbox SET state='cancelled',failure_code='prior_report_confirmation',
                payload_ciphertext=NULL,claim_id=NULL,lease_until=NULL WHERE kind='scheduled_report'
                AND source_id=$1 AND user_id=$2 AND id<>$3 AND state='pending' AND attempts=0 AND first_attempt_at IS NULL`,
              [target.source_id, target.user_id, target.id],
            );
          }
        }
      }
      await c.query('COMMIT');
      return ack;
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }
}
