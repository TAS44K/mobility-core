import { Button } from '@fluentui/react-components';
import { useRef, useState } from 'react';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import type { CaseRecord } from './SupportCaseEscalation';
import { useCaseCommandKey } from './SupportCaseDialog';

const labels = { participant: 'Participant', staff: 'Support staff', none: 'No reply due' };
type NextReply = keyof typeof labels;

export function SupportReplyStatus({ row, refresh }: { row: CaseRecord; refresh: () => void }) {
  const { session, account } = useAuth();
  const [choice, setChoice] = useState<NextReply | ''>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const commandKey = useCaseCommandKey();
  async function record() {
    if (!choice || lock.current || stale) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await session.client.POST('/v1/ops/support-cases/{id}/next-reply', {
        params: {
          path: { id: row.id },
          header: {
            ...opsHeaders,
            'If-Match': row.editToken,
            'Idempotency-Key': commandKey([row.id, row.editToken, choice]),
          },
        },
        body: { nextReply: choice },
      });
      if (result.error) {
        setStale(result.response.status === 412 || result.response.status === 409);
        throw Error(result.error.error.message);
      }
      setChoice('');
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The receipt is unavailable. Retry to check.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="rk-reply-observation" aria-label="Next reply">
      <h3>Next reply</h3>
      <p role="status">{row.nextReply ? labels[row.nextReply] : 'Unrecorded'}</p>
      {row.ownerId === account?.id && (
        <>
          <label>
            Record who owes the next reply{' '}
            <select
              value={choice}
              disabled={busy || stale}
              onChange={(e) => {
                setChoice(e.target.value as NextReply | '');
                setError('');
              }}
            >
              <option value="">Select reply status</option>
              <option value="participant">Participant</option>
              <option value="staff">Support staff</option>
              <option value="none">No reply due</option>
            </select>
          </label>
          <Button disabled={!choice || choice === row.nextReply || busy || stale} onClick={record}>
            Record reply status
          </Button>
          {error && <p role="alert">{error}</p>}
          {stale && <Button onClick={refresh}>Reload case</Button>}
        </>
      )}
    </section>
  );
}
