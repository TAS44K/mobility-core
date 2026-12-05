import type { ReactNode } from 'react';
import { MetricCaption } from './MetricCaption';

export function WorkspaceMetric({
  label,
  value,
  note,
  artwork,
  detail,
  onActivate,
  tone = '',
}: {
  label: string;
  value?: string | number;
  note: string;
  artwork: ReactNode;
  detail?: string;
  onActivate?: () => void;
  tone?: string;
}) {
  const Element = onActivate ? 'button' : 'div';
  return (
    <Element
      className={'rk-metric ' + tone}
      title={detail ?? note}
      type={onActivate ? 'button' : undefined}
      onClick={onActivate}
      role={onActivate ? undefined : 'group'}
      aria-label={label}
      aria-description={note}
      data-long-value={String(value ?? '').length > 5 || undefined}
    >
      <div className="rk-metric-copy">
        <span>{label}</span>
        <strong>{value ?? '—'}</strong>
        <small>
          <MetricCaption text={note} />
        </small>
      </div>
      <div className="rk-metric-field" aria-hidden="true">
        {artwork}
      </div>
    </Element>
  );
}
