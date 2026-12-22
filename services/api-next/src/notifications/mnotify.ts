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
  /**
   * otp:true sets mNotify's sms_type:"otp". Verification codes need it: from
   * 2026-12-28 mNotify blocks OTP content sent as plain SMS, and an OTP-
   * registered sender ID refuses codes sent without the flag before then.
   */
  send(phone: string, text: string, options?: { otp?: boolean }): Promise<string>;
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
 * 402 is an empty cash wallet, which is a funded-looking account that cannot
 * send, and 403 is where an unapproved sender ID or OTP content lands. Keeping
 * them apart is the difference between topping up and fixing a sender ID.
 */
function refusal(status: number): SmsFailure | undefined {
  if (status === 401) return 'unauthorized';
  if (status === 402) return 'wallet_empty';
  if (status === 429) return 'rate_limited';
  return [400, 403, 404, 413, 422].includes(status) ? 'refused' : undefined;
}
export class MnotifySender implements SmsSender {
  constructor(
    private readonly key: string,
    private readonly sender: string,
    private readonly request: typeof fetch = fetch,
  ) {
    if (!key || /\s/.test(key) || !/^[A-Za-z0-9 ._-]{1,11}$/.test(sender))
      throw new Error('Valid mNotify key and approved sender ID required');
  }
  async send(phone: string, text: string, options?: { otp?: boolean }): Promise<string> {
    try {
      const response = await this.request(
        `https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(this.key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: [ghanaPhone(phone).slice(1)],
            sender: this.sender,
            message: text,
            is_schedule: false,
            // Verification codes must carry sms_type:"otp". mNotify bills these
            // to the cash wallet, not the SMS credit bundle, and from 2026-12-28
            // blocks OTP content sent without it. An empty cash wallet is 402
            // (wallet_empty); a sender ID that is not OTP-registered is 403.
            ...(options?.otp ? { sms_type: 'otp' } : {}),
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        },
      );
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
