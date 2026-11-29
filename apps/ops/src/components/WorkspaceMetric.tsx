import type { ReactNode } from 'react';

export function WorkspaceMetric({
  label,
  value,
  note,
  artwork,
  detail,
  tone = '',
}: {
  label: string;
  value?: string | number;
  note: string;
  artwork: ReactNode;
  detail?: string;
  tone?: string;
}) {
  return (
    <div className={'rk-metric ' + tone} title={detail} role="group" aria-label={label}>
      <div className="rk-metric-copy">
        <span>{label}</span>
        <strong>{value ?? '—'}</strong>
        <small>{note}</small>
      </div>
      <div className="rk-metric-field" aria-hidden="true">
        {artwork}
      </div>
    </div>
  );
}
