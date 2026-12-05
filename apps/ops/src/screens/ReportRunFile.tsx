import { useEffect, useRef, useState } from 'react';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import type { components } from '../generated/api';

type Run = components['schemas']['OpsReportRun'];

export const runLabels: Record<Run['status'], string> = {
  queued: 'Queued',
  no_eligible_recipients: 'No eligible recipients',
  owner_ineligible: 'Schedule owner is ineligible',
};
const accraDateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Africa/Accra',
});

export function deliveryTime(value: string) {
  return accraDateTime.format(new Date(value)) + ' GMT';
}

export function RunDownload({ runId }: { runId: string }) {
  const { session } = useAuth();
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  useEffect(() => () => pending.current?.abort(), [session, runId]);
  async function download() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setState('loading');
    try {
      const result = await session.client.GET('/v1/ops/reports/runs/{id}/file', {
        params: { path: { id: runId }, header: opsHeaders },
        signal: controller.signal,
      });
      const file = result.data?.data;
      if (!file || file.runId !== runId) throw Error('Report file unavailable');
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(new Blob([file.csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `network-${file.fromDate}-to-${file.toDate}-${runId}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState('idle');
    } catch {
      if (!controller.signal.aborted) setState('error');
    } finally {
      pending.current = null;
    }
  }
  return (
    <div>
      <button type="button" disabled={state === 'loading'} onClick={download}>
        {state === 'loading' ? 'Preparing download…' : 'Download CSV'}
      </button>
      {state === 'error' && <p role="alert">The report file could not be downloaded. Try again.</p>}
    </div>
  );
}
