import { useContext, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { DismissRegular } from '@fluentui/react-icons';
import { OpsAppearance } from './OpsArtwork';
import '../screens/support-case.css';

export function ReviewDialog({
  title,
  subtitle,
  wide,
  stage = 'review',
  busy,
  close,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  wide?: boolean;
  stage?:
    | 'access-form'
    | 'access-decision'
    | 'access-receipt'
    | 'offer'
    | 'form'
    | 'review'
    | 'intake'
    | 'handoff-form'
    | 'handoff-receipt'
    | 'call-contacts'
    | 'call-history'
    | 'reopen-form'
    | 'reopen-receipt'
    | 'reopen-blocked';
  busy?: boolean;
  close: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const theme = useContext(OpsAppearance),
    modal = useRef<HTMLDialogElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    label = useId();
  // Close while the dialog is still mounted so the browser can restore focus.
  useLayoutEffect(() => {
    const node = modal.current!;
    const opener = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (document.activeElement === document.body || node.contains(document.activeElement))
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    modal.current?.querySelector('.support-dialog-body')?.scrollTo(0, 0);
  }, [title]);
  return (
    <dialog
      ref={modal}
      className="support-case-dialog"
      data-appearance={theme}
      data-stage={stage}
      data-wide={wide || undefined}
      aria-labelledby={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="support-dialog-layout">
        <header>
          <div>
            <h2 tabIndex={-1} id={label} ref={heading}>
              {title}
            </h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" aria-label="Close dialog" disabled={busy} onClick={close}>
            <DismissRegular />
          </button>
        </header>
        <div className="support-dialog-body">{children}</div>
        <footer>{footer}</footer>
      </div>
    </dialog>
  );
}
