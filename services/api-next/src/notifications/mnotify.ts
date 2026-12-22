/** Ghana-only pilot numbers; one canonical identity for local and international forms. */
export function ghanaPhone(value: string): string {
  const phone = value.replace(/[ ()-]/g, '');
  const normalized = /^0\d{9}$/.test(phone)
    ? `+233${phone.slice(1)}`
    : /^233\d{9}$/.test(phone)
      ? `+${phone}`
      : phone;
  if (!/^\+233[25]\d{8}$/.test(normalized)) throw new Error('invalid_phone');
  return normalized;
}
export interface SmsSender {
  /** Plain SMS via /api/sms/quick, billed to the SMS credit bundle. */
  send(phone: string, text: string): Promise<string>;
}
/**
 * One-time codes go through mNotify's dedicated OTP endpoint. We send only the
 * code; mNotify writes the body from its own template ("Your <app> OTP is
 * <code>. Do not share with anyone.") using the approved OTP sender ID. From
 * 2026-12-28 mNotify blocks OTP content sent as plain SMS, so codes take this
 * path. Billed to the SMS credit bundle like any other SMS; a 402 here is an
 * empty SMS balance, not the cash wallet.
 */
export interface OtpSender {
  sendOtp(phone: string, code: string): Promise<string>;
}
/**
 * Why a send failed, in terms an operator can act on. A bounded set, so it is
 * safe as a metric label, and derived from the HTTP status only: the adapter
 * does not read provider error bodies, which carry no documented meaning and
 * could echo the recipient or the code.
 */
export const SMS_FAILURES = [
  'unauthorized',
  'wallet_empty',
  'rate_limited',
  'refused',
  'recipient_rejected',
  'invalid_recipient',
  'unexpected_response',
  'server_error',
  'unreachable',
] as const;
export type SmsFailure = (typeof SMS_FAILURES)[number];

export class SmsSendError extends Error {
  constructor(
    readonly outcome: 'rejected' | 'unknown' = 'unknown',
    readonly reason: SmsFailure = outcome === 'rejected' ? 'refused' : 'unreachable',
  ) {
    super(outcome === 'rejected' ? 'sms_delivery_rejected' : 'sms_delivery_unconfirmed');
  }
}

/**
 * 402 is an empty SMS balance (quick SMS and OTP both bill the credit bundle),
 * a funded-looking account that still cannot send; 403 or 422 is where an
 * unapproved or non-OTP sender ID lands. Keeping them apart is the difference
 * between topping up and fixing the sender ID.
 */
function refusal(status: number): SmsFailure | undefined {
  if (status === 401) return 'unauthorized';
  if (status === 402) return 'wallet_empty';
  if (status === 429) return 'rate_limited';
  return [400, 403, 404, 413, 422].includes(status) ? 'refused' : undefined;
}
export class MnotifySender implements SmsSender, OtpSender {
  constructor(
    private readonly key: string,
    private readonly sender: string,
    private readonly request: typeof fetch = fetch,
  ) {
    if (!key || /\s/.test(key) || !/^[A-Za-z0-9 ._-]{1,11}$/.test(sender))
      throw new Error('Valid mNotify key and approved sender ID required');
  }
  async send(phone: string, text: string): Promise<string> {
    return this.post(
      `https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(this.key)}`,
      () => ({
        recipient: [ghanaPhone(phone).slice(1)],
        sender: this.sender,
        message: text,
        is_schedule: false,
      }),
    );
  }
  /**
   * mNotify builds the OTP body from its template, so we supply only the code
   * (4 to 10 characters). The sender must be an approved OTP sender ID.
   */
  async sendOtp(phone: string, code: string): Promise<string> {
    return this.post(
      `https://api.mnotify.com/api/send/otp?key=${encodeURIComponent(this.key)}`,
      () => ({ recipient: ghanaPhone(phone).slice(1), sender: this.sender, code }),
    );
  }
  // Quick SMS and OTP answer with the same {code,status,summary} envelope and
  // the same refusal codes, so acceptance and failure classification are shared.
  // The payload is built inside the try so an invalid recipient is classified,
  // not thrown raw, and the request is never sent.
  private async post(url: string, payload: () => Record<string, unknown>): Promise<string> {
    try {
      const response = await this.request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload()),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        // Explicit client/auth/validation refusals are not lost replies.
        // Timeouts, server errors and redirects remain ambiguous.
        const refused = refusal(response.status);
        throw new SmsSendError(refused ? 'rejected' : 'unknown', refused ?? 'server_error');
      }
      const body = (await response.json()) as {
        code?: unknown;
        status?: unknown;
        summary?: { _id?: unknown; total_sent?: unknown; total_rejected?: unknown };
      };
      if (body.summary?.total_sent === 0 && body.summary.total_rejected === 1)
        throw new SmsSendError('rejected', 'recipient_rejected');
      if (
        String(body.code) !== '2000' ||
        body.status !== 'success' ||
        body.summary?.total_sent !== 1 ||
        body.summary?.total_rejected !== 0 ||
        typeof body.summary?._id !== 'string'
      )
        throw new SmsSendError('unknown', 'unexpected_response');
      return body.summary._id;
    } catch (error) {
      // Never echo provider URLs (API key), response bodies, phone numbers or OTPs.
      // mNotify documents no idempotency token: do not blindly retry uncertain sends.
      if (error instanceof SmsSendError) throw error;
      throw new SmsSendError(
        'unknown',
        error instanceof Error && error.message === 'invalid_phone'
          ? 'invalid_recipient'
          : 'unreachable',
      );
    }
  }
}
