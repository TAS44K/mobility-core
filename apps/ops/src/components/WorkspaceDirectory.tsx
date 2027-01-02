import { MapLoading } from './MapLoading';
import { lazy, Suspense, type ReactNode, type Ref } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ComponentProps } from 'react';
import { OpsArtwork } from './OpsArtwork';
import { WorkspaceMetric } from './WorkspaceMetric';
import { ErrorState, LoadingRows } from './Page';
import { useSearchText } from '../hooks/useSearchText';
const MapPanel = lazy(() => import('./LiveMap').then((m) => ({ default: m.LiveMap })));
type Artwork = NonNullable<ComponentProps<typeof OpsArtwork>['workspace']>;
export type Metric = {
  label: string;
  art: string;
  value?: number | string | null;
  note: string;
  detail?: string;
  onActivate?: () => void;
};
export function Metrics({ workspace, items }: { workspace: Artwork; items: Metric[] }) {
  return (
    <div className="rk-metrics rk-directory-metrics">
      {items.map((m) => (
        <WorkspaceMetric
          key={m.label}
          label={m.label}
          note={m.note}
          detail={m.detail}
          value={m.value ?? undefined}
          onActivate={m.onActivate}
          artwork={<OpsArtwork workspace={workspace} name={m.art} format="png" />}
        />
      ))}
    </div>
  );
}
export function useDirectorySearch() {
  const [params, setParams] = useSearchParams();
  return useSearchText(params.get('search') ?? '', (value) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set('search', value);
        else next.delete('search');
        return next;
      },
      { replace: true },
    );
  });
}
export function Pills<T extends string>({
  items,
  selected,
  onSelect,
  label,
}: {
  items: readonly T[];
  selected: T;
  onSelect: (item: T) => void;
  label: string;
}) {
  return (
    <div className="rk-pills" role="group" aria-label={label}>
      {items.map((item) => (
        <button
          type="button"
          aria-pressed={selected === item}
          onClick={() => onSelect(item)}
          key={item}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
export function DirectoryPanel({
  ref,
  title,
  subtitle,
  eyebrow,
  children,
  actions,
  className = '',
}: {
  ref?: Ref<HTMLElement>;
  title: string;
  subtitle?: string;
  eyebrow?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section ref={ref} aria-label={title} className={'rk-directory-panel ' + className}>
      <header className="rk-panel-heading">
        <div>
          {eyebrow && <small>{eyebrow}</small>}
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}
export function DirectoryMap({
  title,
  markers = [],
  available,
  line,
  expand,
  children,
}: {
  title: string;
  markers?: ComponentProps<typeof MapPanel>['markers'];
  available?: boolean;
  children?: ReactNode;
  line?: ComponentProps<typeof MapPanel>['line'];
  expand?: { active: boolean; toggle: () => void };
}) {
  return (
    <section className="rk-home-map rk-directory-map" aria-label={title}>
      <div className="rk-map-title">
        <h2>{title}</h2>
        {expand?.active && (
          <small>
            {available ? `${markers.length} reported trip positions` : 'Trip positions unavailable'}
          </small>
        )}
        {expand && !expand.active && (
          <button type="button" aria-pressed={expand.active} onClick={expand.toggle}>
            Expand map
          </button>
        )}
      </div>
      <Suspense fallback={<MapLoading />}>
        {children ?? (
          <MapPanel fullscreen markers={markers} positionsAvailable={available} line={line} />
        )}
      </Suspense>
      {expand?.active && (
        <div className="rk-map-return">
          <button type="button" onClick={expand.toggle}>
            Back to driver roster
          </button>
        </div>
      )}
    </section>
  );
}
export function ReadState({
  query,
  empty,
}: {
  query: { data: unknown; error: string; loading: boolean; retry: () => void };
  empty?: string;
}) {
  if (query.error) return <ErrorState message={query.error} retry={query.retry} />;
  if (query.loading && !query.data) return <LoadingRows rows={3} />;
  return empty ? <p className="rk-directory-empty">{empty}</p> : null;
}
export function Facts({ rows }: { rows: ReadonlyArray<readonly [string, ReactNode]> }) {
  return (
    <dl className="rk-directory-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
