import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  openDirectory: () => void;
  icon: ReactNode;
};

export function PhoneHeaderSearch({ label, value, onChange, openDirectory, icon }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (open) input.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [open]);

  function close() {
    returnFocus.current = true;
    setOpen(false);
  }

  return (
    <div className="rk-phone-search">
      <button
        ref={trigger}
        type="button"
        aria-label={label ?? 'Search settings and workspaces'}
        aria-expanded={label ? open : undefined}
        aria-controls={open && label ? 'rk-phone-search-field' : undefined}
        aria-haspopup={label ? undefined : 'dialog'}
        title={label && value ? label + ' · ' + value : (label ?? 'Search settings and workspaces')}
        data-filtered={Boolean(label && value)}
        onClick={() => (label ? setOpen(!open) : openDirectory())}
      >
        {icon}
      </button>
      {open && label && (
        <div className="rk-phone-search-field" id="rk-phone-search-field">
          <input
            ref={input}
            type="search"
            aria-label={label}
            placeholder={label}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                close();
              }
            }}
          />
          <button type="button" aria-label="Close search" onClick={close}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}
    </div>
  );
}
