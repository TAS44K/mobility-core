import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { JobHealth } from './JobHealth';
const { get, session } = vi.hoisted(() => {
  const get = vi.fn();
  return { get, session: { client: { GET: get } } };
});
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));
beforeEach(() => get.mockReset());
function show() {
  return render(
    <FluentProvider theme={trotxiLight}>
      <JobHealth />
    </FluentProvider>,
  );
}
it('shows disabled scheduling honestly with retained queue age and no run controls', async () => {
  get.mockResolvedValue({
    data: {
      data: {
        schedulerEnabled: false,
        generatedAt: '2026-11-24T12:00:00Z',
        groups: [
          {
            name: 'push',
            state: 'disabled',
            lastSucceededAt: null,
            lastFailedAt: null,
            nextWindowAt: null,
          },
        ],
        queues: [
          {
            name: 'email',
            pending: 3,
            failed: 1,
            unknown: 0,
            oldestPendingAt: '2026-11-24T11:42:00Z',
          },
        ],
      },
    },
  });
  show();
  expect(await screen.findByRole('status')).toHaveTextContent('Automatic scheduling is disabled');
  expect(screen.getByText('18 minutes old at refresh')).toBeInTheDocument();
  expect(screen.getByText('Not scheduled')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Run' })).not.toBeInTheDocument();
  expect(get).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh health' }));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
});
it('reports evidence failures instead of inventing healthy zero queues', async () => {
  get.mockResolvedValue({ error: { error: { message: 'Health evidence unavailable' } } });
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Health evidence unavailable');
  expect(screen.queryByText('No pending work')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Scheduling is enabled in this API deployment.'),
  ).not.toBeInTheDocument();
});
