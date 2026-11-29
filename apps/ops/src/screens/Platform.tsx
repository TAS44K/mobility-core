import { Button, Tab, TabList } from '@fluentui/react-components';
import { PlayRegular } from '@fluentui/react-icons';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { Empty, ErrorState, LoadingRows, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { accraLocalToIso } from '../api/accra-time';
import { ActionDialog } from '../components/ActionDialog';
import { JobHealthReport, useJobHealth } from './JobHealth';
import { PlatformSettings } from './PlatformSettings';
import {
  platformOverview,
  settingsSections,
  type PlatformTool,
  type SettingsSectionId,
} from './platform-sections';
import type { Bootstrap } from './platform-facts';
import { ReasonField } from '../components/ReasonField';

type Minimum = components['schemas']['MinimumVersion'];
type TraceHold = components['schemas']['TraceHold'];
const jobs = [
  {
    label: 'Generate trips',
    path: '/v1/ops/maintenance/trip-generation',
    description: 'Create departures from published schedules for the selected service date.',
    group: 'Service',
    scope: 'date',
  },
  {
    label: 'Ask riders',
    path: '/v1/ops/maintenance/ask-dispatch',
    description:
      'Create ride-confirmation requests. The push delivery worker sends phone alerts separately.',
    group: 'Service',
    scope: 'direction',
  },
  {
    label: 'Apply reservation defaults',
    path: '/v1/ops/maintenance/reservation-defaults',
    description: 'Resolve unanswered seat requests for the selected service date and direction.',
    group: 'Service',
    scope: 'direction',
  },
  {
    label: 'Resolve no-shows',
    path: '/v1/ops/maintenance/no-shows',
    description:
      'Settle eligible unboarded reservations and consume their rides. Run only after the service day is finished.',
    group: 'Service',
    scope: 'direction',
  },
  {
    label: 'Run payment maintenance',
    path: '/v1/ops/maintenance/payments',
    description: 'Process payment events, reconcile provider results and close eligible periods.',
    group: 'Payments & coverage',
    scope: 'global',
  },
  {
    label: 'Resume pauses',
    path: '/v1/ops/maintenance/personal-pause-resumes',
    description: 'End personal pauses whose resume time has arrived.',
    group: 'Payments & coverage',
    scope: 'global',
  },
  {
    label: 'Learn route speeds',
    path: '/v1/ops/maintenance/route-learning',
    description: 'Update route timing estimates from eligible trip evidence.',
    group: 'System upkeep',
    scope: 'global',
  },
  {
    label: 'Apply GPS retention',
    path: '/v1/ops/maintenance/gps-retention',
    description: 'Remove expired GPS evidence, excluding active holds.',
    group: 'System upkeep',
    scope: 'global',
  },
  {
    label: 'Process payment inbox',
    path: '/v1/ops/maintenance/payment-inbox',
    description: 'Only consume queued provider events.',
    group: 'Payment recovery steps',
    scope: 'global',
  },
  {
    label: 'Reconcile payments',
    path: '/v1/ops/maintenance/payment-reconciliation',
    description: 'Only reconcile payment states with provider evidence.',
    group: 'Payment recovery steps',
    scope: 'global',
  },
  {
    label: 'Close periods',
    path: '/v1/ops/maintenance/period-close',
    description: 'Only close eligible coverage periods.',
    group: 'Payment recovery steps',
    scope: 'global',
  },
] as const;
type Job = (typeof jobs)[number];

export function Platform() {
  const { session, account } = useAuth();
  const [params, setParams] = useSearchParams();
  const section =
    settingsSections.find((item) => item.id === params.get('section')) ?? platformOverview;
  const detail =
    section.tabs.find((item) => item.toLowerCase() === params.get('view')?.toLowerCase()) ??
    section.tabs[0];
  const requestedTool = params.get('tool');
  const tab: PlatformTool =
    requestedTool === 'versions' || requestedTool === 'jobs' || requestedTool === 'traces'
      ? requestedTool
      : 'health';
  const toolsHeading = useRef<HTMLHeadingElement>(null);
  const preserveTabFocus = useRef(false);
  function focusTools() {
    toolsHeading.current?.focus({ preventScroll: true });
    toolsHeading.current?.scrollIntoView?.({ block: 'start' });
  }
  useEffect(() => {
    if (preserveTabFocus.current) {
      preserveTabFocus.current = false;
      return;
    }
    if (!requestedTool) return;
    const frame = requestAnimationFrame(focusTools);
    return () => cancelAnimationFrame(frame);
  }, [requestedTool]);
  function selectSection(id: SettingsSectionId | 'overview', nextView?: string) {
    const next = new URLSearchParams();
    if (id !== 'overview') next.set('section', id);
    if (nextView) next.set('view', nextView.toLowerCase());
    setParams(next, { preventScrollReset: true });
  }
  function openTool(value: PlatformTool, focusHeading = true) {
    if (requestedTool === value) {
      if (focusHeading) focusTools();
      return;
    }
    preserveTabFocus.current = !focusHeading;
    const next = new URLSearchParams(params);
    next.set('tool', value);
    setParams(next, { preventScrollReset: true });
  }
  const healthQuery = useJobHealth();
  const bootstrap = useQuery<Bootstrap>(
    async (signal) => {
      const response = await session.client.GET('/bootstrap', { signal });
      if (response.error) throw new Error(response.error.error.message);
      return response.data;
    },
    [session],
  );
  const [minimum, setMinimum] = useState<Minimum | null>(null);
  const [minimumBuild, setMinimumBuild] = useState(1);
  const [storeUrl, setStoreUrl] = useState('');
  const [reason, setReason] = useState('');
  const query = useQuery<Minimum[]>(
    async (signal) => {
      const versions = await session.client.GET('/v1/ops/min-versions', {
        params: { query: { limit: 200 }, header: opsHeaders },
        signal,
      });
      if (versions.error) throw new Error(versions.error.error.message);
      return versions.data.data;
    },
    [session],
    tab === 'versions',
  );
  return (
    <main className="ps-page" aria-label="Platform settings">
      <PlatformSettings
        section={section}
        detail={detail}
        select={selectSection}
        openTool={openTool}
        healthQuery={healthQuery}
        bootstrap={bootstrap.error ? null : bootstrap.data}
        bootstrapError={bootstrap.error}
        account={account}
      />
      <section className="ps-tools" aria-labelledby="platform-tools">
        <h2 id="platform-tools" ref={toolsHeading} tabIndex={-1}>
          Operator tools
        </h2>
        <TabList
          aria-label="Operator tools"
          selectedValue={tab}
          onTabSelect={(_, data) => openTool(data.value as PlatformTool, false)}
        >
          <Tab value="health">System health</Tab>
          <Tab value="versions">Minimum versions</Tab>
          <Tab value="jobs">Manual jobs</Tab>
          <Tab value="traces">Trace holds</Tab>
        </TabList>
        {tab === 'health' && <JobHealthReport query={healthQuery} />}
        {tab === 'versions' && (
          <Panel title="Supported app builds">
            {query.error ? (
              <ErrorState message={query.error} retry={query.retry} />
            ) : query.loading ? (
              <LoadingRows />
            ) : !query.data?.length ? (
              <Empty />
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>App</th>
                      <th>Platform</th>
                      <th>Minimum build</th>
                      <th>API</th>
                      <th>State</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.map((row) => (
                      <tr key={`${row.app}-${row.platform}`}>
                        <td>{row.app}</td>
                        <td>{row.platform}</td>
                        <td>{row.minSupportedBuild}</td>
                        <td>v{row.apiMajor}</td>
                        <td>
                          <StatusBadge value="enforced" />
                        </td>
                        <td>
                          <Button
                            appearance="subtle"
                            onClick={() => {
                              setReason('');
                              setMinimum(row);
                              setMinimumBuild(row.minSupportedBuild);
                              setStoreUrl(row.storeUrl);
                            }}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}
        {tab === 'jobs' && <MaintenanceJobs session={session} />}
        {tab === 'traces' && <TraceHolds />}
      </section>
      <ActionDialog
        open={Boolean(minimum)}
        title="Update minimum supported build"
        description="Clients below this build receive an update-required response. Confirm the store URL before raising the floor."
        confirmLabel="Update floor"
        confirmDisabled={!reason.trim() || !storeUrl.trim() || minimumBuild < 1}
        onClose={() => setMinimum(null)}
        onConfirm={async () => {
          if (!minimum) return;
          const response = await session.client.PUT('/v1/ops/min-versions/{app}/{platform}', {
            params: {
              path: { app: minimum.app, platform: minimum.platform },
              header: {
                ...opsHeaders,
                'Idempotency-Key': crypto.randomUUID(),
                'If-Match': minimum.editToken,
              },
            },
            body: { minSupportedBuild: minimumBuild, apiMajor: 1, storeUrl, reason: reason.trim() },
          });
          if (response.error) throw new Error(response.error.error.message);
          query.retry();
        }}
      >
        <label>
          Minimum build
          <input
            type="number"
            min="0"
            value={minimumBuild}
            onChange={(event) => setMinimumBuild(Number(event.target.value))}
          />
        </label>
        <label>
          Store URL
          <input
            type="url"
            value={storeUrl}
            onChange={(event) => setStoreUrl(event.target.value)}
          />
        </label>
        <ReasonField value={reason} onChange={setReason} />
      </ActionDialog>
    </main>
  );
}

function MaintenanceJobs({ session }: { session: ReturnType<typeof useAuth>['session'] }) {
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<{
    label: string;
    messages: string[];
    details?: string;
    error?: boolean;
  } | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [serviceDate, setServiceDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Accra',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
  );
  const [direction, setDirection] = useState<'outbound' | 'return'>('outbound');
  const run = async (job: Job) => {
    const { path, label } = job;
    setRunning(path);
    setResult(null);
    try {
      const maintenance = { params: { header: opsHeaders }, body: { limit: 100 } } as const;
      const serviceDay = {
        params: { header: opsHeaders },
        body: { travelDate: serviceDate, direction, limit: 100 },
      } as const;
      const response =
        path === '/v1/ops/maintenance/payments'
          ? await session.client.POST(path, maintenance)
          : path === '/v1/ops/maintenance/trip-generation'
            ? await session.client.POST(path, {
                params: { header: opsHeaders },
                body: { serviceDate, limit: 100 },
              })
            : path === '/v1/ops/maintenance/ask-dispatch'
              ? await session.client.POST(path, serviceDay)
              : path === '/v1/ops/maintenance/reservation-defaults'
                ? await session.client.POST(path, serviceDay)
                : path === '/v1/ops/maintenance/no-shows'
                  ? await session.client.POST(path, serviceDay)
                  : path === '/v1/ops/maintenance/personal-pause-resumes'
                    ? await session.client.POST(path, maintenance)
                    : path === '/v1/ops/maintenance/payment-inbox'
                      ? await session.client.POST(path, maintenance)
                      : path === '/v1/ops/maintenance/payment-reconciliation'
                        ? await session.client.POST(path, maintenance)
                        : path === '/v1/ops/maintenance/period-close'
                          ? await session.client.POST(path, maintenance)
                          : path === '/v1/ops/maintenance/route-learning'
                            ? await session.client.POST(path, maintenance)
                            : await session.client.POST(
                                '/v1/ops/maintenance/gps-retention',
                                maintenance,
                              );
      if (response.error) throw new Error(response.error.error.message);
      const data = response.data.data as Record<string, unknown>;
      const counts = ['considered', 'succeeded', 'blocked', 'failed']
        .filter((key) => typeof data[key] === 'number')
        .map((key) => `${key}: ${data[key]}`);
      const messages =
        path === '/v1/ops/maintenance/payments'
          ? (['inbox', 'reconciliation', 'periods'] as const).map((stage) => {
              const outcome = data[stage] as Record<string, unknown>;
              const stageCounts = ['considered', 'succeeded', 'blocked', 'failed']
                .filter((key) => typeof outcome[key] === 'number')
                .map((key) => `${key}: ${outcome[key]}`);
              return `${stage === 'periods' ? 'Period close' : stage === 'inbox' ? 'Inbox' : 'Reconciliation'}: ${stageCounts.join(' · ')}`;
            })
          : [counts.length ? counts.join(' · ') : 'Completed. See details for the result.'];
      setResult({
        label,
        messages,
        details: JSON.stringify(data, null, 2),
      });
    } catch (error) {
      setResult({
        label,
        messages: [error instanceof Error ? error.message : 'The job could not be completed.'],
        error: true,
      });
    } finally {
      setRunning(null);
    }
  };
  const jobRow = (job: Job) => (
    <div className="maintenance-job" key={job.path}>
      <div>
        <strong>{job.label}</strong>
        <p>{job.description}</p>
      </div>
      <Button
        icon={<PlayRegular />}
        disabled={Boolean(running)}
        onClick={() => setSelectedJob(job)}
      >
        {running === job.path ? 'Running…' : 'Run'}
      </Button>
    </div>
  );
  return (
    <Panel title="Manual maintenance">
      <div className="panel-body maintenance-workspace">
        <p className="muted">
          These are recovery controls. Use them when a scheduled run needs investigation or a
          specific service day needs correction. Each maintenance step uses a batch limit of 100.
          These buttons do not enable or disable the automatic schedule.
        </p>
        <section aria-labelledby="service-jobs-title">
          <div className="maintenance-heading">
            <h3 id="service-jobs-title">Service day</h3>
            <div className="maintenance-scope">
              <label>
                Service date
                <input
                  type="date"
                  value={serviceDate}
                  onChange={(event) => setServiceDate(event.target.value)}
                />
              </label>
              <label>
                Direction
                <select
                  value={direction}
                  onChange={(event) => setDirection(event.target.value as typeof direction)}
                >
                  <option value="outbound">Outbound</option>
                  <option value="return">Return</option>
                </select>
              </label>
            </div>
          </div>
          <p className="muted">
            Direction applies to rider asks, defaults and no-shows. Trip generation uses the date
            only.
          </p>
          {jobs.filter((job) => job.group === 'Service').map(jobRow)}
        </section>
        <section aria-labelledby="payment-jobs-title">
          <h3 id="payment-jobs-title">Payments & coverage</h3>
          {jobs.filter((job) => job.group === 'Payments & coverage').map(jobRow)}
        </section>
        <details className="maintenance-advanced">
          <summary>System upkeep and individual recovery steps</summary>
          <p className="muted">
            Payment inbox, reconciliation and period close already run inside payment maintenance.
            Use the individual steps only to recover a specific failure, not as additional daily
            tasks.
          </p>
          {jobs
            .filter(
              (job) => job.group === 'System upkeep' || job.group === 'Payment recovery steps',
            )
            .map(jobRow)}
        </details>
        {result && (
          <div className="job-result" role={result.error ? 'alert' : 'status'}>
            <strong>{result.label}</strong>
            {result.messages.map((message) => (
              <p key={message}>{message}</p>
            ))}
            {result.details && (
              <details>
                <summary>Technical result</summary>
                <pre>{result.details}</pre>
              </details>
            )}
          </div>
        )}
      </div>
      <ActionDialog
        open={Boolean(selectedJob)}
        title={`Run ${selectedJob?.label.toLowerCase() ?? 'job'}?`}
        description={selectedJob?.description}
        confirmLabel="Run job"
        onClose={() => setSelectedJob(null)}
        onConfirm={async () => {
          if (selectedJob) await run(selectedJob);
        }}
      >
        <p className="dialog-note">
          {selectedJob?.scope === 'direction'
            ? `${serviceDate} · ${direction}`
            : selectedJob?.scope === 'date'
              ? serviceDate
              : 'All eligible records; service date and direction do not apply.'}
        </p>
      </ActionDialog>
    </Panel>
  );
}

function TraceHolds() {
  const { session } = useAuth();
  const [creating, setCreating] = useState(false);
  const [releasing, setReleasing] = useState<TraceHold | null>(null);
  const [incidentId, setIncidentId] = useState('');
  const [tripId, setTripId] = useState('');
  const [receivedFrom, setReceivedFrom] = useState('');
  const [receivedTo, setReceivedTo] = useState('');
  const [reviewAt, setReviewAt] = useState('');
  const [reason, setReason] = useState('');
  const query = useQuery<TraceHold[]>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/trace-holds', {
        params: { query: { limit: 200 }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session],
  );
  const clear = () => {
    setCreating(false);
    setReleasing(null);
    setIncidentId('');
    setTripId('');
    setReceivedFrom('');
    setReceivedTo('');
    setReviewAt('');
    setReason('');
  };
  return (
    <>
      <Panel
        title="GPS evidence holds"
        action={<Button onClick={() => setCreating(true)}>Create hold</Button>}
      >
        {query.error ? (
          <ErrorState message={query.error} retry={query.retry} />
        ) : query.loading ? (
          <LoadingRows />
        ) : !query.data?.length ? (
          <Empty>No GPS evidence is currently held.</Empty>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Incident</th>
                  <th>Trip</th>
                  <th>Evidence window</th>
                  <th>Review</th>
                  <th>State</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {query.data.map((row) => (
                  <tr key={row.id}>
                    <td className="mono">{row.incidentId.slice(0, 8)}</td>
                    <td className="mono">{row.tripId.slice(0, 8)}</td>
                    <td>
                      {when(row.receivedFrom)} – {when(row.receivedTo)}
                    </td>
                    <td>{when(row.reviewAt)}</td>
                    <td>
                      <StatusBadge value={row.state} />
                    </td>
                    <td>
                      <Button
                        appearance="subtle"
                        disabled={row.state !== 'active'}
                        onClick={() => setReleasing(row)}
                      >
                        Release
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <ActionDialog
        open={creating}
        title="Hold GPS evidence"
        description="Preserves a bounded trace window for an existing incident beyond normal retention."
        confirmLabel="Create hold"
        onClose={clear}
        onConfirm={async () => {
          const response = await session.client.POST('/v1/ops/trace-holds', {
            params: { header: { ...opsHeaders, 'Idempotency-Key': crypto.randomUUID() } },
            body: {
              incidentId,
              tripId,
              receivedFrom: accraLocalToIso(receivedFrom),
              receivedTo: accraLocalToIso(receivedTo),
              reviewAt: accraLocalToIso(reviewAt),
              reason,
            },
          });
          if (response.error) throw new Error(response.error.error.message);
          clear();
          query.retry();
        }}
      >
        <label>
          Incident ID
          <input
            required
            value={incidentId}
            onChange={(event) => setIncidentId(event.target.value)}
          />
        </label>
        <label>
          Trip ID
          <input required value={tripId} onChange={(event) => setTripId(event.target.value)} />
        </label>
        <label>
          Evidence from (Accra time, GMT)
          <input
            type="datetime-local"
            required
            value={receivedFrom}
            onChange={(event) => setReceivedFrom(event.target.value)}
          />
        </label>
        <label>
          Evidence to (Accra time, GMT)
          <input
            type="datetime-local"
            required
            value={receivedTo}
            onChange={(event) => setReceivedTo(event.target.value)}
          />
        </label>
        <label>
          Review at (Accra time, GMT)
          <input
            type="datetime-local"
            required
            value={reviewAt}
            onChange={(event) => setReviewAt(event.target.value)}
          />
        </label>
        <label>
          Reason
          <textarea
            rows={3}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </ActionDialog>
      <ActionDialog
        open={Boolean(releasing)}
        title="Release GPS evidence hold"
        description="The trace returns to the normal retention policy."
        confirmLabel="Release hold"
        onClose={clear}
        onConfirm={async () => {
          if (!releasing) return;
          const response = await session.client.POST('/v1/ops/trace-holds/{id}/release', {
            params: {
              path: { id: releasing.id },
              header: {
                ...opsHeaders,
                'Idempotency-Key': crypto.randomUUID(),
                'If-Match': releasing.editToken,
              },
            },
            body: { reason },
          });
          if (response.error) throw new Error(response.error.error.message);
          clear();
          query.retry();
        }}
      >
        <label>
          Reason
          <textarea
            rows={3}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </ActionDialog>
    </>
  );
}
