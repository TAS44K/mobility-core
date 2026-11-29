import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Platform } from './Platform';

const { get, post, session } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  return { get, post, session: { client: { GET: get, POST: post } } };
});

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session }) }));

function renderPlatform(entry = '/platform') {
  return render(
    <FluentProvider theme={trotxiLight} data-theme="light">
      <MemoryRouter initialEntries={[entry]}>
        <Platform />
      </MemoryRouter>
    </FluentProvider>,
  );
}

describe('Platform settings and operator tools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockImplementation(async (path) => {
      if (path === '/bootstrap')
        return {
          data: {
            applications: [],
            operations: { phone: null, email: null, whatsapp: null, hours: null },
            mapTiles: { url: null, styleUrl: null, darkStyleUrl: null },
          },
        };
      if (path === '/v1/ops/system-health')
        return {
          data: {
            data: {
              schedulerEnabled: false,
              generatedAt: '2026-11-24T12:00:00Z',
              groups: [],
              queues: [],
            },
          },
        };
      return { data: { data: [] } };
    });
    post.mockResolvedValue({
      data: { data: { considered: 0, succeeded: 0, blocked: 0, failed: 0, failures: [] } },
    });
  });

  it('keeps missing indicators distinct from a measured zero and opens the relevant category', async () => {
    renderPlatform();
    const indicators = screen.getByRole('region', { name: 'Settings indicators' });
    expect(within(indicators).getAllByText('Not reported')).toHaveLength(4);
    fireEvent.click(within(indicators).getByRole('button', { name: /Expiring credentials/i }));
    expect(screen.getByRole('heading', { name: 'Integration controls' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Credentials' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByText('No provider expiry feed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Platform overview' }));
    fireEvent.click(screen.getByRole('button', { name: 'Operations' }));
    const builds = await screen.findByText('Supported builds');
    await waitFor(() => expect(builds.parentElement?.querySelector('dd')).toHaveTextContent('0'));
    expect(screen.getByText('Disabled')).toBeInTheDocument();
  });

  it('scopes a disabled API scheduler to the in-process worker, not external schedules', async () => {
    renderPlatform('/platform?section=preferences&view=hours');
    const schedulerLabels = await screen.findAllByText('In-process scheduler');
    expect(schedulerLabels).toHaveLength(2);
    await waitFor(() => {
      for (const label of schedulerLabels)
        expect(label.parentElement?.querySelector('dd')).toHaveTextContent('Disabled');
    });
    expect(
      screen.getByText(
        'API worker only. External schedules, including GitHub Actions, are not reported here.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Automatic scheduling')).not.toBeInTheDocument();
  });

  it('opens shared settings links and filters the category list', async () => {
    renderPlatform('/platform?section=roles&view=requests');
    expect(await screen.findByRole('heading', { name: 'Role access control' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Requests' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const categories = screen.getByRole('region', { name: 'Settings categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Access' }));
    expect(within(categories).getByText('2 sections')).toBeInTheDocument();
    fireEvent.change(within(categories).getByRole('searchbox'), {
      target: { value: 'trace-does-not-match' },
    });
    expect(within(categories).getByText(/No settings match/)).toBeInTheDocument();
    fireEvent.click(within(categories).getByRole('button', { name: 'Clear filters' }));
    expect(within(categories).getByText('6 sections')).toBeInTheDocument();
    expect(get.mock.calls.some(([path]) => path === '/bootstrap')).toBe(true);
  });

  it('uses the reported queue counts and keeps delivery failures separate from compliance findings', async () => {
    const read = get.getMockImplementation()!;
    get.mockImplementation(async (path, ...rest) =>
      path === '/v1/ops/system-health'
        ? {
            data: {
              data: {
                generatedAt: '2026-11-24T12:00:00Z',
                schedulerEnabled: true,
                groups: [],
                queues: [
                  { name: 'email', pending: 0, failed: 3, unknown: 0, oldestPendingAt: null },
                ],
              },
            },
          }
        : read(path, ...rest),
    );
    renderPlatform('/platform?section=notifications&view=channels');
    const attention = screen.getByRole('region', { name: 'Platform attention' });
    expect(
      await within(attention).findByText('Email · 3 failed or quarantined'),
    ).toBeInTheDocument();
    expect(within(attention).getByRole('link', { name: 'View delivery' })).toHaveAttribute(
      'href',
      '/delivery',
    );
    const facts = screen
      .getByRole('region', { name: 'Notification policy controls' })
      .querySelector('.ps-facts') as HTMLElement;
    expect(within(facts).getByText('0 pending')).toBeInTheDocument();
    expect(within(facts).getAllByText('Not reported')).toHaveLength(2);
    const indicators = screen.getByRole('region', { name: 'Settings indicators' });
    expect(within(indicators).getAllByText('Not reported')).toHaveLength(4);
  });

  it('shows a failed hold request separately from an empty evidence list', async () => {
    const read = get.getMockImplementation()!;
    get.mockImplementation(async (path, ...rest) =>
      path === '/v1/ops/trace-holds'
        ? { error: { error: { message: 'Evidence service unavailable' } } }
        : read(path, ...rest),
    );
    renderPlatform('/platform?tool=traces');
    expect(await screen.findByText('Evidence service unavailable')).toBeInTheDocument();
    expect(screen.queryByText('No GPS evidence is currently held.')).not.toBeInTheDocument();
  });

  it('shows the job scope and waits for confirmation before dispatching rider asks', async () => {
    renderPlatform();
    fireEvent.click(screen.getByRole('tab', { name: 'Manual jobs' }));
    expect(screen.getByText('System upkeep and individual recovery steps')).toBeInTheDocument();
    const askRow = screen.getByText('Ask riders').closest('.maintenance-job');
    expect(askRow).not.toBeNull();
    fireEvent.click(within(askRow as HTMLElement).getByRole('button', { name: 'Run' }));
    expect(post).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/outbound/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run job' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/v1/ops/maintenance/ask-dispatch',
        expect.objectContaining({ body: expect.objectContaining({ direction: 'outbound' }) }),
      ),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('considered: 0');
    expect(screen.getByRole('status')).not.toHaveTextContent('/v1/ops/maintenance/');
  });

  it('shows every payment-maintenance stage, including blocked and failed counts', async () => {
    post.mockResolvedValueOnce({
      data: {
        data: {
          inbox: { considered: 3, succeeded: 2, blocked: 1, failed: 0, failures: [] },
          reconciliation: { considered: 2, succeeded: 1, blocked: 0, failed: 1, failures: [] },
          periods: { considered: 1, succeeded: 1, blocked: 0, failed: 0, failures: [] },
        },
      },
    });
    renderPlatform();
    fireEvent.click(screen.getByRole('tab', { name: 'Manual jobs' }));
    const paymentRow = screen.getByText('Run payment maintenance').closest('.maintenance-job');
    fireEvent.click(within(paymentRow as HTMLElement).getByRole('button', { name: 'Run' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Run job' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(
      'Inbox: considered: 3 · succeeded: 2 · blocked: 1 · failed: 0',
    );
    expect(status).toHaveTextContent(
      'Reconciliation: considered: 2 · succeeded: 1 · blocked: 0 · failed: 1',
    );
    expect(status).toHaveTextContent('Period close: considered: 1 · succeeded: 1');
    expect(status).not.toHaveTextContent('Completed. See details');
  });
});
