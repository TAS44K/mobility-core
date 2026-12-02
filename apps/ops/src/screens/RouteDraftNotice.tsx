import { useContext, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { OpsAppearance } from '../components/OpsArtwork';
import './draft-stop-notice.css';

export function RouteDraftNotice({
  title,
  context,
  fields,
  children,
  guidance,
  closeLabel,
  close,
  actions,
}: {
  title: string;
  context: string;
  children?: ReactNode;
  fields?: ReadonlyArray<readonly [string, ReactNode]>;
  guidance: string;
  closeLabel: string;
  close: () => void;
  actions: ReactNode;
}) {
  const titleId = useId();
  const appearance = useContext(OpsAppearance);
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      data-theme={appearance}
      className="rk-draft-stop-notice rk-route-draft-feedback"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <button type="button" aria-label={closeLabel} onClick={close}>
        ×
      </button>
      <h2 id={titleId}>{title}</h2>
      <p>{context}</p>
      <section>
        {children}
        {fields && (
          <dl>
            {fields.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <p>{guidance}</p>
      </section>
      <footer>{actions}</footer>
    </dialog>
  );
}
