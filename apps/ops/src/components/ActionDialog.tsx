import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  MessageBar,
  MessageBarBody,
} from '@fluentui/react-components';
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { OpsAppearance } from './OpsArtwork';
import { ReviewDialog } from './ReviewDialog';
import { ReviewContext } from './ReviewContext';

export function ActionDialog({
  open,
  title,
  description,
  confirmLabel = 'Save',
  danger = false,
  wide = false,
  presentation = 'default',
  validationKey,
  confirmDisabled = false,
  closeAfterConfirm = true,
  onClose,
  onConfirm,
  renderReview,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
  wide?: boolean;
  presentation?: 'default' | 'offer' | 'form';
  /** The form cannot be sent yet; the dialog's content says why. */
  /** Reset errors when the dialog switches to a different set of fields. */
  validationKey?: string;
  confirmDisabled?: boolean;
  closeAfterConfirm?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  renderReview?: (save: () => void, back: () => void) => ReactNode;
  children: ReactNode;
}) {
  const readOnly = useContext(ReviewContext);
  const appearance = useContext(OpsAppearance);
  const [reviewing, setReviewing] = useState(false);
  const [working, setWorking] = useState(false);
  const submitting = useRef(false);
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [invalid, setInvalid] = useState<
    {
      field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      label: string;
      message: string;
    }[]
  >([]);
  const validate = (only?: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => {
    const fields = Array.from(form.current?.elements ?? []).filter(
      (field): field is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
        field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement,
    );
    const errors = fields
      .filter(
        (field) =>
          (!only || field === only) &&
          field.willValidate &&
          (!field.validity.valid || (field.required && !field.value.trim())),
      )
      .map((field) => ({
        field,
        label:
          field.getAttribute('aria-label') ||
          Array.from(field.labels?.[0]?.childNodes ?? [])
            .filter((node) => node.nodeType === Node.TEXT_NODE)
            .map((node) => node.textContent?.trim())
            .join(' ')
            .trim() ||
          field.name ||
          'Field',
        message: field.validationMessage || 'Enter a value.',
      }));
    setInvalid((previous) =>
      only ? [...previous.filter((item) => item.field !== only), ...errors] : errors,
    );
    return errors;
  };
  useEffect(() => {
    setReviewing(false);
    setInvalid([]);
    setError('');
  }, [open, title, validationKey]);
  useEffect(() => {
    const original = invalid.map(({ field }, index) => {
      const previous = {
        field,
        invalid: field.getAttribute('aria-invalid'),
        description: field.getAttribute('aria-describedby'),
      };
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute(
        'aria-describedby',
        [previous.description, `${formId}-error-${index}`].filter(Boolean).join(' '),
      );
      return previous;
    });
    return () =>
      original.forEach(({ field, invalid, description }) => {
        if (invalid === null) field.removeAttribute('aria-invalid');
        else field.setAttribute('aria-invalid', invalid);
        if (description === null) field.removeAttribute('aria-describedby');
        else field.setAttribute('aria-describedby', description);
      });
  }, [invalid, formId]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (error && presentation !== 'default')
      form.current?.closest('.support-dialog-body')?.scrollTo(0, 0);
  }, [error, presentation]);
  const confirm = async (reviewed = false) => {
    if (submitting.current || confirmDisabled || readOnly) return;
    const errors = validate();
    if (errors.length) {
      errors[0].field.focus();
      return;
    }
    if (renderReview && !reviewed) {
      setReviewing(true);
      return;
    }
    setReviewing(false);
    submitting.current = true;
    setWorking(true);
    setError('');
    try {
      await onConfirm();
      if (closeAfterConfirm) onClose();
    } catch (value) {
      setError(value instanceof Error ? value.message : 'The operation could not be completed.');
    } finally {
      submitting.current = false;
      setWorking(false);
    }
  };
  const content = (
    <>
      {description && <p className="muted">{description}</p>}
      {readOnly && <p className="muted">Changes are disabled in the branch preview.</p>}
      {error && (
        <MessageBar intent="error">
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      )}
      <form
        id={formId}
        ref={form}
        className="dialog-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
        onChange={(event) => {
          const field = event.target;
          if (
            invalid.length &&
            (field instanceof HTMLInputElement ||
              field instanceof HTMLSelectElement ||
              field instanceof HTMLTextAreaElement)
          )
            validate(field);
        }}
        onBlur={(event) => {
          // A new summary can move the footer between pointer down and click.
          // Validate between fields here. Submit still checks the entire form.
          if (!event.currentTarget.contains(event.relatedTarget)) return;
          const field = event.target;
          if (
            (field instanceof HTMLInputElement ||
              field instanceof HTMLSelectElement ||
              field instanceof HTMLTextAreaElement) &&
            field.willValidate &&
            !field.validity.valid
          )
            validate(field);
        }}
      >
        {children}
        {invalid.length > 0 && (
          <div role="alert" className="field-validation">
            <p>Check these fields before continuing:</p>
            <ul>
              {invalid.map(({ field, label, message }, index) => (
                <li key={index} id={`${formId}-error-${index}`}>
                  <button type="button" onClick={() => field.focus()}>
                    {label}: {message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </>
  );
  const actions = (
    <>
      <Button type="button" appearance="secondary" disabled={working} onClick={onClose}>
        Cancel
      </Button>
      <Button
        appearance="primary"
        disabled={working || confirmDisabled || readOnly}
        style={danger ? { background: '#a12a2a' } : undefined}
        type="submit"
        form={formId}
      >
        {working ? 'Working…' : confirmLabel}
      </Button>
    </>
  );
  const review =
    reviewing &&
    renderReview?.(
      () => void confirm(true),
      () => setReviewing(false),
    );
  if (presentation !== 'default') {
    return open ? (
      <ReviewDialog
        title={title}
        stage={presentation}
        wide={wide}
        busy={working}
        close={onClose}
        footer={actions}
      >
        {content}
        {review}
      </ReviewDialog>
    ) : null;
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(_, data) => {
        if (!data.open && !working) onClose();
      }}
    >
      <DialogSurface
        data-theme={appearance}
        className={wide ? 'rk-action-dialog dialog-surface-wide' : 'rk-action-dialog'}
      >
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>{content}</DialogContent>
          {review}
          <DialogActions>{actions}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
