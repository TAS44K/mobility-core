import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { expect, it, vi } from 'vitest';
import { trotxiDark, trotxiLight } from '../theme';
import { ActionDialog } from './ActionDialog';
import { OpsAppearance } from './OpsArtwork';

it.each(['dark', 'light'] as const)('carries the %s theme into the dialog portal', (appearance) => {
  const { container } = render(
    <FluentProvider
      theme={appearance === 'dark' ? trotxiDark : trotxiLight}
      data-theme={appearance}
    >
      <OpsAppearance.Provider value={appearance}>
        <ActionDialog open title="Add driver" onClose={vi.fn()} onConfirm={vi.fn()}>
          <label>
            Name
            <input />
          </label>
        </ActionDialog>
      </OpsAppearance.Provider>
    </FluentProvider>,
  );
  const dialog = screen.getByRole('dialog');
  expect(container).not.toContainElement(dialog);
  expect(dialog).toHaveAttribute('data-theme', appearance);
  expect(dialog).toHaveClass('rk-action-dialog');
});

function show(confirm = vi.fn().mockResolvedValue(undefined), disabled = false) {
  const close = vi.fn();
  render(
    <FluentProvider theme={trotxiLight}>
      <ActionDialog
        open
        title="Edit route"
        onConfirm={confirm}
        onClose={close}
        confirmDisabled={disabled}
      >
        <label>
          Name
          <input required minLength={3} defaultValue="" />
        </label>
        <label>
          Capacity
          <input type="number" min={1} max={60} defaultValue="0" required />
        </label>
        <button type="button">Add stop</button>
      </ActionDialog>
    </FluentProvider>,
  );
  return { confirm, close, form: screen.getByRole('dialog').querySelector('form')! };
}
it('blocks invalid submit, identifies each field, focuses the first and clears errors as corrected', async () => {
  const { confirm, form } = show();
  fireEvent.submit(form);
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Name:');
  expect(screen.getByRole('alert')).toHaveTextContent('Capacity:');
  const name = screen.getByRole('textbox', { name: 'Name' });
  expect(name).toHaveFocus();
  expect(name).toHaveAttribute('aria-invalid', 'true');
  const description = name.getAttribute('aria-describedby')!;
  expect(document.getElementById(description)).toHaveTextContent('Name:');
  fireEvent.change(name, { target: { value: 'Madina' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Capacity' }), {
    target: { value: '18' },
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(name).not.toHaveAttribute('aria-invalid');
  fireEvent.submit(form);
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
});
it('uses a real associated submit button and refuses concurrent submits and disabled confirmation', async () => {
  let finish!: () => void;
  const confirm = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const { form } = show(confirm);
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Madina' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Capacity' }), {
    target: { value: '18' },
  });
  const save = within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' });
  expect(save).toHaveAttribute('type', 'submit');
  expect(save).toHaveAttribute('form', form.id);
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(confirm).toHaveBeenCalledTimes(1);
  await act(async () => finish());
});
it('does not submit helper buttons or a disabled confirmation through Enter/form submission', () => {
  const { confirm, form } = show(vi.fn(), true);
  fireEvent.click(screen.getByRole('button', { name: 'Add stop' }));
  fireEvent.submit(form);
  expect(confirm).not.toHaveBeenCalled();
});

it('keeps the footer still on Cancel, even when the browser blurs without a focus target', () => {
  const { confirm, close } = show();
  const name = screen.getByRole('textbox', { name: 'Name' });
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveAttribute('type', 'button');
  fireEvent.blur(name, { relatedTarget: cancel });
  fireEvent.blur(name, { relatedTarget: null });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(cancel);
  expect(close).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});

it('still reports an invalid field when moving to the next input', () => {
  show();
  const name = screen.getByRole('textbox', { name: 'Name' });
  const capacity = screen.getByRole('spinbutton', { name: 'Capacity' });
  fireEvent.blur(name, { relatedTarget: capacity });
  expect(screen.getByRole('alert')).toHaveTextContent('Name:');
  expect(screen.getByRole('alert')).not.toHaveTextContent('Capacity:');
});
