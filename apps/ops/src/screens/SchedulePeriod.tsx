import { useRef, useState } from 'react';
import { collectPages } from '../api/read-pages';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { ActionDialog } from '../components/ActionDialog';
import type { components } from '../generated/api';
import { operatingIssue, scheduleWarning } from './SchedulePlanning';
import './schedule-period.css';

type Schedule = components['schemas']['Schedule'];
const day = 86400000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// A departure may have several immutable revisions. An open-ended revision
// already covers every later date. Never offer to append to an older period.
export function latestPeriods(schedules: Schedule[]) {
  const last = new Map<string, Schedule>();
  for (const row of schedules) {
    if (!row.departureId) continue;
    const prior = last.get(row.departureId);
    if (!prior || (prior.effectiveTo && (!row.effectiveTo || row.effectiveTo > prior.effectiveTo)))
      last.set(row.departureId, row);
  }
  return new Set([...last.values()].filter((row) => row.effectiveTo).map((row) => row.id));
}

function firstAvailable(schedule: Schedule) {
  // Accra dates are UTC dates. Both endpoints of a schedule are inclusive.
  return isoDay(Math.max(Date.now(), Date.parse(schedule.effectiveTo!) + day));
}

function periodIssue(schedule: Schedule, from: string, to: string | null) {
  const earliest = firstAvailable(schedule);
  if (!from || from < earliest) return 'Start on or after ' + earliest + '.';
  if (to === '') return 'Choose the last service date or select No end date.';
  return operatingIssue(from, to, schedule.weekdays);
}

// Newly created departures and extensions return the exact saved schedule.
export function scheduleReceipt(
  body: components['schemas']['ScheduleInput'],
  row: Schedule | undefined,
) {
  return (
    !!row?.id &&
    !!row.departureId &&
    (body.departure.kind === 'new' || row.departureId === body.departure.departureId) &&
    row.patternVersionId === body.patternVersionId &&
    row.serviceWindow === body.serviceWindow &&
    row.localDeparture === body.localDeparture &&
    row.plannedDurationMinutes === body.plannedDurationMinutes &&
    row.timeZone === body.timeZone &&
    Array.isArray(row.weekdays) &&
    row.weekdays.length === body.weekdays.length &&
    body.weekdays.every((n) => row.weekdays.includes(n)) &&
    row.effectiveFrom === body.effectiveFrom &&
    row.effectiveTo === body.effectiveTo
  );
}

export function SchedulePeriod({
  schedule,
  schedules,
  route,
  direction,
  busy,
  onClose,
  onSaved,
}: {
  schedule: Schedule;
  schedules: Schedule[];
  route: components['schemas']['Route'];
  direction: string;
  busy: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { session } = useAuth();
  const [from, setFrom] = useState(() => firstAvailable(schedule));
  const [last, setLast] = useState('');
  const [ongoing, setOngoing] = useState(false);
  const to = ongoing ? null : last;
  const issue = periodIssue(schedule, from, to);
  const warning = scheduleWarning(
    { ...schedule, effectiveFrom: issue ? '' : from, effectiveTo: to },
    schedules,
  );
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const locked = uncertain || saving;

  async function save() {
    const problem = periodIssue(schedule, from, to);
    if (problem) throw new Error(problem);
    const body: components['schemas']['ScheduleInput'] = {
      departure: { kind: 'existing', departureId: schedule.departureId },
      patternVersionId: schedule.patternVersionId,
      serviceWindow: schedule.serviceWindow,
      localDeparture: schedule.localDeparture,
      plannedDurationMinutes: schedule.plannedDurationMinutes,
      timeZone: schedule.timeZone,
      weekdays: schedule.weekdays,
      effectiveFrom: from,
      effectiveTo: to,
    };
    const payload = JSON.stringify(body);
    setSaving(true);
    try {
      if (!uncertain) {
        const signal = AbortSignal.timeout(30000);
        const fresh = await collectPages<Schedule>(async (cursor) => {
          const response = await session.client.GET('/v1/ops/service-schedules', {
            params: { header: opsHeaders, query: { routeId: route.id, limit: 200, cursor } },
            signal,
          });
          if (response.error) throw new Error(response.error.error.message);
          if (!response.data?.page)
            throw new Error('Could not verify all periods. Refresh and try again.');
          return response.data;
        });
        if (!latestPeriods(fresh).has(schedule.id))
          throw new Error(
            'The departure periods changed. Close this window and refresh before continuing.',
          );
        attempt.current = { payload, key: crypto.randomUUID() };
      }
      if (attempt.current?.payload !== payload)
        throw new Error('Refresh and check the saved dates.');
      // If the response goes missing, retry the same command even if the new
      // revision already exists. A fresh create could duplicate the period.
      setUncertain(true);
      const result = await session.client.POST('/v1/ops/service-schedules', {
        params: { header: { ...opsHeaders, 'Idempotency-Key': attempt.current.key } },
        body,
        signal: AbortSignal.timeout(30000),
      });
      if (result.error) {
        const status = result.response?.status ?? 0;
        // The service checks committed receipts before checking for overlaps.
        // This specific rejection resolves a lost response even on a retry.
        const overlap = status === 409 && result.error.error.code === 'schedule_period_overlap';
        if (overlap || (!uncertain && status >= 400 && status < 500)) setUncertain(false);
        throw new Error(result.error.error.message);
      }
      if (result.response?.status !== 201 || !scheduleReceipt(body, result.data?.data))
        throw new Error('No matching receipt returned. Retry to check this period.');
      onSaved(
        direction +
          ' ' +
          schedule.localDeparture +
          ' saved from ' +
          from +
          (to ? ' through ' + to : ' onward') +
          '. Review the other direction and capacity before sending offers.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <ActionDialog
      open
      presentation="form"
      title="Add next service period"
      validationKey={JSON.stringify([from, to])}
      onClose={onClose}
      onConfirm={save}
      confirmLabel={uncertain ? 'Retry same period' : 'Save period'}
      confirmDisabled={busy || !!issue}
    >
      <div className="period-editor">
        <p>
          <strong>
            {route.name} · {direction === 'outbound' ? 'Outbound' : 'Return'} ·{' '}
            {schedule.localDeparture} Accra
          </strong>
          <br />
          {schedule.weekdays
            .map((n) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][n - 1])
            .join(', ')}{' '}
          <br />
          Previous period ends {schedule.effectiveTo}.
        </p>
        <p>Existing trips, requests and offers keep their original dates.</p>
        <label>
          First service date
          <input
            type="date"
            required
            disabled={locked}
            min={firstAvailable(schedule)}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Last service date (inclusive)
          <input
            type="date"
            required={!ongoing}
            disabled={locked || ongoing}
            min={from || firstAvailable(schedule)}
            value={to ?? ''}
            onChange={(e) => setLast(e.target.value)}
          />
        </label>
        <label className="period-ongoing">
          <input
            type="checkbox"
            disabled={locked}
            checked={ongoing}
            onChange={(e) => setOngoing(e.target.checked)}
          />
          No end date
        </label>
        {ongoing && (
          <p>This departure will continue indefinitely. You cannot shorten a saved period here.</p>
        )}
        {issue && <p role="status">{issue}</p>}
        {warning && (
          <p className="schedule-warning" role="status">
            {warning}
          </p>
        )}
        {uncertain && !saving && (
          <p role="status">
            Save unconfirmed. Retry the same period or refresh Departures before creating another.
          </p>
        )}
      </div>
    </ActionDialog>
  );
}
