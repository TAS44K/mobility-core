import { MetricCaption } from '../components/MetricCaption';
import { useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
} from '@fluentui/react-components';
import { Link } from 'react-router-dom';
import type { Account } from '../api/session';
import { OpsArtwork } from '../components/OpsArtwork';
import { when } from '../components/Page';
import { queueNames, useJobHealth } from './JobHealth';
import { platformFacts, sectionStatus, type Bootstrap, type Health } from './platform-facts';
import {
  platformOverview,
  settingsSections,
  type SettingsSection,
  type SettingsSectionId,
  type PlatformTool,
} from './platform-sections';

const metrics = [
  {
    title: 'Pending approvals',
    art: 'approvals',
    section: 'roles',
    tab: 'Requests',
    detail: 'Policies and access changes',
  },
  {
    title: 'Open compliance findings',
    art: 'compliance',
    section: 'security',
    tab: 'Evidence',
    detail: 'Compliance reviews',
  },
  {
    title: 'Expiring credentials',
    art: 'credential-key',
    section: 'integrations',
    tab: 'Credentials',
    detail: 'Provider credentials',
  },
  {
    title: 'Pending profile updates',
    art: 'profile-updates',
    section: 'organisation',
    tab: 'Profile',
    detail: 'Address and contact review',
  },
] as const;
const filters = ['All', 'Organisation', 'Access', 'System'] as const;

type Props = {
  section: SettingsSection;
  detail: string;
  select: (section: SettingsSectionId | 'overview', detail?: string) => void;
  openTool: (tool: PlatformTool) => void;
  healthQuery: ReturnType<typeof useJobHealth>;
  bootstrap: Bootstrap | null;
  bootstrapError: string;
  account: Account | null;
};

function Attention({
  section,
  health,
  error,
  loading,
  retry,
  openTool,
}: {
  section: SettingsSectionId;
  health: Health | null;
  error: string;
  loading: boolean;
  retry: () => void;
  openTool: Props['openTool'];
}) {
  const rows: { title: string; detail: string; target: 'health' | 'delivery' }[] = [];
  const queueSection = ['organisation', 'integrations', 'notifications'].includes(section);
  const jobSection = ['organisation', 'integrations', 'preferences'].includes(section);
  const queues =
    health?.queues.filter((q) => section !== 'notifications' || q.name !== 'payment_events') ?? [];
  if (queueSection) {
    for (const q of queues) {
      if (q.failed)
        rows.push({
          title: queueNames[q.name] + ' · ' + q.failed + ' failed or quarantined',
          detail: 'Retained delivery records',
          target: q.name === 'payment_events' ? 'health' : 'delivery',
        });
      if (q.unknown)
        rows.push({
          title: queueNames[q.name] + ' · ' + q.unknown + ' uncertain',
          detail: 'Delivery outcome has not been confirmed',
          target: q.name === 'payment_events' ? 'health' : 'delivery',
        });
    }
  }
  if (jobSection && health) {
    const problems = health.groups.filter((g) => g.state === 'failed' || g.state === 'overdue');
    if (problems.length)
      rows.push({
        title:
          problems.length +
          ' scheduled job group' +
          (problems.length === 1 ? '' : 's') +
          ' need' +
          (problems.length === 1 ? 's' : '') +
          ' attention',
        detail: 'Failed or overdue in the job health report',
        target: 'health',
      });
  }
  const reported =
    (!queueSection || queues.length > 0) && (!jobSection || Boolean(health?.groups.length));
  return (
    <section className="ps-panel ps-attention" aria-labelledby="platform-attention">
      <span className="ps-eyebrow">Settings notifications</span>
      <h2 id="platform-attention">Platform attention</h2>
      <p className="ps-caption">Updates that need attention in this section</p>
      {!queueSection && !jobSection ? (
        <p className="ps-empty">
          No reporting feed is available for{' '}
          {settingsSections.find((s) => s.id === section)?.name.toLowerCase()} alerts.
        </p>
      ) : error ? (
        <div className="ps-attention-row">
          <span>Current health evidence is unavailable.</span>
          <button type="button" onClick={retry}>
            Retry
          </button>
        </div>
      ) : loading && !health ? (
        <p className="ps-empty">Loading reported activity…</p>
      ) : rows.length ? (
        rows.map((row) => (
          <div className="ps-attention-row" key={row.title}>
            <div>
              <strong>{row.title}</strong>
              <small>{row.detail}</small>
            </div>
            {row.target === 'delivery' ? (
              <Link to="/delivery">View delivery</Link>
            ) : (
              <button onClick={() => openTool('health')}>View health</button>
            )}
          </div>
        ))
      ) : (
        <p className="ps-empty">
          {reported
            ? 'No attention items in the latest job and queue evidence.'
            : 'There is no current evidence for this section.'}
        </p>
      )}
    </section>
  );
}

export function PlatformSettings({
  section,
  detail,
  select,
  openTool,
  healthQuery,
  bootstrap,
  bootstrapError,
  account,
}: Props) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [search, setSearch] = useState('');
  const [review, setReview] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const query = search.trim().toLowerCase();
  const visible = settingsSections.filter(
    (s) =>
      (filter === 'All' || s.group === filter) &&
      (s.name + ' ' + s.description + ' ' + s.title + ' ' + s.tabs.join(' '))
        .toLowerCase()
        .includes(query),
  );
  const health = healthQuery.error ? null : healthQuery.data;
  const sources = { health, bootstrap, account };
  const sectionKey = section === platformOverview ? 'overview' : section.id;
  const facts = platformFacts(sectionKey, detail, sources);
  const status = sectionStatus(sectionKey, sources);
  const configHeading = useRef<HTMLHeadingElement>(null);
  function openSection(id: SettingsSectionId, tab?: string) {
    select(id, tab);
    if (window.matchMedia?.('(max-width: 650px)').matches)
      requestAnimationFrame(() => {
        configHeading.current?.focus({ preventScroll: true });
        configHeading.current?.scrollIntoView?.({ block: 'start' });
      });
  }
  function fromSummary(id: SettingsSectionId, tab?: string) {
    setFilter('All');
    setSearch('');
    openSection(id, tab);
  }
  return (
    <>
      <section className="ps-metrics" aria-label="Settings indicators">
        {metrics.map((m) => (
          <button
            type="button"
            key={m.art}
            className={'ps-metric ps-metric-' + m.art}
            aria-label={m.title + ' — not reported. Open ' + m.tab}
            onClick={() => fromSummary(m.section, m.tab)}
          >
            <span className="ps-metric-label">{m.title}</span>
            <strong aria-hidden="true">—</strong>
            <small title={m.detail}>Not reported</small>
            <span className="ps-metric-art">
              {m.art === 'credential-key' ? (
                <span className="ps-key-calendar">
                  <OpsArtwork name="credential-key" />
                  <OpsArtwork name="credential-calendar" />
                </span>
              ) : (
                <OpsArtwork name={m.art} />
              )}
            </span>
          </button>
        ))}
      </section>
      <div className="ps-columns">
        <section className="ps-panel ps-categories" aria-labelledby="settings-categories">
          <div className="ps-section-head">
            <h2 id="settings-categories">Settings categories</h2>
            <span className="ps-count">
              <OpsArtwork name="category-dot" />
              {visible.length} {visible.length === 1 ? 'section' : 'sections'}
            </span>
          </div>
          <div className="ps-category-search">
            <button
              type="button"
              aria-label="Focus category search"
              onClick={() => searchRef.current?.focus()}
            >
              <OpsArtwork name="search" />
            </button>
            <input
              ref={searchRef}
              type="search"
              aria-label="Find a setting or policy"
              placeholder="Find a setting or policy"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="ps-filters" role="group" aria-label="Filter settings categories">
            {filters.map((f) => (
              <button
                type="button"
                aria-pressed={filter === f}
                key={f}
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="ps-category-list">
            {visible.map((s) => (
              <button
                type="button"
                key={s.id}
                className="ps-category"
                aria-description={s.description}
                aria-pressed={section.id === s.id}
                onClick={() => openSection(s.id)}
              >
                {s.id === section.id && (
                  <OpsArtwork className="ps-ripple" name="category-selection" />
                )}
                <span className="ps-category-art">
                  <OpsArtwork name={s.id} />
                </span>
                <span className="ps-category-name">
                  <strong>{s.name}</strong>
                  <small title={s.description}>
                    <MetricCaption text={s.description} />
                  </small>
                </span>
                <span className="ps-category-state">
                  {s.id === section.id ? 'Selected' : s.group}
                </span>
              </button>
            ))}
            {!visible.length && (
              <div className="ps-empty">
                No settings match your search.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setFilter('All');
                    setSearch('');
                    searchRef.current?.focus();
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
          <button type="button" className="ps-review" onClick={() => setReview(true)}>
            Review platform settings
          </button>
        </section>
        <div className="ps-right">
          <section className="ps-panel ps-config" aria-labelledby="ps-config-title">
            <div className="ps-section-head">
              <div>
                <h2 id="ps-config-title" tabIndex={-1} ref={configHeading}>
                  {section.title}
                </h2>
                <p className="ps-caption">
                  {health
                    ? 'Health checked ' + when(health.generatedAt)
                    : 'Platform information and controls'}
                </p>
              </div>
              <Link className="ps-view-badge" to="/platform" aria-label="Platform overview">
                Overview
              </Link>
            </div>
            <div className="ps-detail-tabs" role="group" aria-label={section.name + ' views'}>
              {section.tabs.map((t) => (
                <button
                  type="button"
                  key={t}
                  aria-pressed={detail === t}
                  onClick={() => select(sectionKey, t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="ps-config-body">
              <dl className="ps-facts">
                {facts.map((f) => (
                  <div key={f.label}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                    {f.detail && <small>{f.detail}</small>}
                  </div>
                ))}
              </dl>
              <section className="ps-service-status">
                <h3>{status.title}</h3>
                <p className="ps-caption">{status.description}</p>
                <dl>
                  {status.rows.map((s) => (
                    <div key={s.label}>
                      <dt>{s.label}</dt>
                      <dd data-unknown={s.value === 'Not reported' || undefined}>{s.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
            {bootstrapError && (
              <p className="ps-source-note">
                Deployment configuration is unavailable. Contact and map settings could not be
                loaded.
              </p>
            )}
            <div className="ps-config-actions">
              <Link to="/audit">View history</Link>
              {section.id === 'roles' ? (
                <Link className="ps-primary" to={account?.isSuperadmin ? '/team' : '/profile'}>
                  {account?.isSuperadmin ? 'Team & access' : 'My profile'}
                </Link>
              ) : section.id === 'notifications' ? (
                <Link className="ps-primary" to="/delivery">
                  View delivery
                </Link>
              ) : section.id === 'preferences' ? (
                <Link className="ps-primary" to="/network?step=schedules">
                  View schedules
                </Link>
              ) : (
                <button
                  type="button"
                  className="ps-primary"
                  onClick={() =>
                    openTool(
                      section.id === 'security'
                        ? 'traces'
                        : section.id === 'integrations'
                          ? 'health'
                          : 'versions',
                    )
                  }
                >
                  {section.id === 'security'
                    ? 'Manage evidence'
                    : section.id === 'integrations'
                      ? 'System health'
                      : 'Manage app versions'}
                </button>
              )}
            </div>
          </section>
          <Attention
            section={section.id}
            health={health}
            error={healthQuery.error}
            loading={healthQuery.loading}
            retry={healthQuery.retry}
            openTool={openTool}
          />
        </div>
      </div>
      <Dialog open={review} onOpenChange={(_, data) => setReview(data.open)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Review platform settings</DialogTitle>
            <DialogContent className="ps-review-links">
              {settingsSections.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => {
                    fromSummary(s.id);
                    setReview(false);
                  }}
                >
                  {s.name}
                  <small title={s.description}>
                    <MetricCaption text={s.description} />
                  </small>
                </button>
              ))}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setReview(false)}>Close</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  );
}
