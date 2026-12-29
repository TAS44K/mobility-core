import { FluentProvider } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Network } from './Network';

const { session } = vi.hoisted(() => ({
  session: Object.assign(new EventTarget(), {
    account: null as { id: string; role: string } | null,
    client: { GET: vi.fn(), POST: vi.fn() },
  }),
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ session, account: session.account }),
}));
vi.mock('../components/LiveMap', () => ({ LiveMap: () => <div>Draft map</div> }));
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const draft = {
  stopIds: ['a', 'b'],
  legs: [{ waypoints: [{ latitude: 5.59, longitude: -0.24 }], reviewed: true }],
  activeLeg: 0,
  selectedStopId: null,
  waypointLatitude: '',
  waypointLongitude: '',
  camera: null,
};

const current = {
  patternId: 'pattern',
  revision: 0,
  draft: null as typeof draft | null,
};

function authenticate(id: string | null) {
  session.account = id ? { id, role: 'admin' } : null;
  session.dispatchEvent(new Event('change'));
}

beforeEach(() => {
  authenticate(null);
  authenticate('operator');
});

function mount() {
  render(
    <FluentProvider theme={trotxiLight}>
      <MemoryRouter initialEntries={['/network?route=route&step=patterns&pattern=pattern']}>
        <Network />
      </MemoryRouter>
    </FluentProvider>,
  );
}

async function openEditor(resume = true, revision = resume ? 4 : 0) {
  session.client.POST.mockReset();
  current.revision = revision;
  current.draft = resume ? draft : null;
  const responses: Record<string, unknown> = {
    '/v1/ops/audit/access-options': {
      routePermissions: [{ scope: 'edit_route_drafts', currentAccess: 'granted' }],
    },
    '/v1/ops/routes': [{ id: 'route', name: 'Test corridor', archived: false }],
    '/v1/ops/route-patterns': [{ id: 'pattern', routeId: 'route', direction: 'outbound' }],
    '/v1/ops/stops': ['a', 'b', 'c'].map((id, i) => ({
      id,
      name: 'Stop ' + id.toUpperCase(),
      archived: false,
      location: { latitude: 5.55 + i * 0.05, longitude: -0.25 },
    })),
    '/v1/ops/route-patterns/{id}/working-draft': current,
  };
  session.client.GET.mockImplementation(async (path: string) => ({
    data: { data: structuredClone(responses[path] ?? []) },
  }));
  mount();
  const open = await screen.findByRole('button', {
    name: resume ? 'Resume draft' : 'New version',
  });
  await waitFor(() => expect(open).toBeEnabled());
  if (resume) expect(screen.queryByRole('button', { name: 'New version' })).toBeNull();
  fireEvent.click(open);
  return within(await screen.findByRole('dialog', { name: 'Create pattern version' }));
}

it('retains reviewed legs on append and invalidates only the leg being redrawn', async () => {
  const editor = await openEditor();
  fireEvent.change(editor.getByLabelText('Add stop occurrence'), { target: { value: 'c' } });
  fireEvent.click(editor.getByText('Add to route'));
  fireEvent.click(editor.getByText('Return to draft'));
  const leg = editor.getByLabelText('Draw leg');
  expect(leg).toHaveValue('1');
  expect(leg).toHaveTextContent('Stop A → Stop B (1 waypoint, confirmed)');
  expect(leg).toHaveTextContent('Stop B → Stop C (0 waypoints, needs review)');
  fireEvent.click(editor.getByText('Confirm this leg follows the planned road'));
  fireEvent.change(leg, { target: { value: '0' } });
  fireEvent.click(editor.getByText('Undo last waypoint'));
  expect(leg).toHaveTextContent('Stop A → Stop B (0 waypoints, needs review)');
  expect(leg).toHaveTextContent('Stop B → Stop C (0 waypoints, confirmed)');
  expect(editor.getByText('1 of 2 legs reviewed')).toBeVisible();
});

it.each([true, false])(
  'protects a newer server draft after interruption (resume %s)',
  async (resume) => {
    const editor = await openEditor(resume);
    fireEvent.change(editor.getByLabelText('Add stop occurrence'), { target: { value: 'c' } });
    fireEvent.click(editor.getByText('Add to route'));
    fireEvent.click(editor.getByText('Return to draft'));
    current.revision++;
    current.draft = draft;
    fireEvent(document, new Event('visibilitychange'));
    expect(await editor.findByText(/The saved draft changed/)).toBeVisible();
    expect(editor.getByText('Save draft')).toBeDisabled();
    expect(editor.getByText('Save version')).toBeDisabled();
    cleanup();
    mount();
    const review = await screen.findByText(/Review earlier unsaved edits/);
    fireEvent.click(review);
    expect(screen.getByText('Stop C')).toBeVisible();
    expect(screen.queryByText('Resume unsaved edits')).toBeNull();
    fireEvent.click(screen.getByText('Resume draft'));
    const latest = within(await screen.findByRole('dialog', { name: 'Create pattern version' }));
    expect(latest.getByText('1 of 1 leg reviewed')).toBeVisible();
    expect(latest.queryByRole('button', { name: /Remove occurrence.*Stop C/ })).toBeNull();
    expect(session.client.POST).not.toHaveBeenCalled();
  },
);

it.each([true, false])(
  'recovers edits under the same login after token refresh (resume %s)',
  async (resume) => {
    const editor = await openEditor(resume, 7);
    fireEvent.change(editor.getByLabelText('Add stop occurrence'), { target: { value: 'c' } });
    fireEvent.click(editor.getByText('Add to route'));
    fireEvent.click(editor.getByText('Return to draft'));
    cleanup();
    authenticate('operator');
    mount();
    fireEvent.click(await screen.findByText('Resume unsaved edits'));
    const recovered = within(await screen.findByRole('dialog', { name: 'Create pattern version' }));
    expect(recovered.getByRole('button', { name: /Remove occurrence.*Stop C/ })).toBeVisible();
    session.client.POST.mockImplementation(async (_path, { body }) => ({
      data: { data: { patternId: 'pattern', revision: 8, draft: body.draft } },
    }));
    fireEvent.click(recovered.getByText('Save draft'));
    await recovered.findByText('Continue editing');
    expect(session.client.POST.mock.calls[0][1].body.expectedRevision).toBe(7);
  },
);

it.each([null, 'another'])('clears edits across a login boundary (%s)', async (other) => {
  const editor = await openEditor();
  fireEvent.change(editor.getByLabelText('Latitude'), { target: { value: '5.65' } });
  cleanup();
  authenticate(other);
  authenticate('operator');
  mount();
  expect(await screen.findByText('Resume draft')).toBeEnabled();
  expect(screen.queryByText('Resume unsaved edits')).toBeNull();
});

it('guards unsaved changes and keeps the same map mounted when switching layouts', async () => {
  const editor = await openEditor();
  const map = await editor.findByText('Draft map');
  fireEvent.click(editor.getByText('Expand map'));
  expect(editor.getByRole('button', { name: 'Show controls' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  fireEvent.click(editor.getByText('Show controls'));
  expect(editor.getByText('Draft map')).toBe(map);
  const latitude = editor.getByLabelText('Latitude');
  fireEvent.change(latitude, { target: { value: '5.65' } });
  fireEvent.click(editor.getByText('Cancel'));
  fireEvent.click(editor.getByText('Keep editing'));
  expect(latitude).toHaveValue(5.65);
  fireEvent.click(editor.getByText('Cancel'));
  fireEvent.click(editor.getByText('Discard changes'));
  await waitFor(() => expect(screen.queryByText('Create pattern version')).toBeNull());
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('tracks only changes since the last successful draft save', async () => {
  const editor = await openEditor(false);
  fireEvent.change(editor.getByLabelText('Add stop occurrence'), { target: { value: 'a' } });
  fireEvent.click(editor.getByText('Add to route'));
  fireEvent.click(editor.getByText('Return to draft'));
  session.client.POST.mockImplementation(async (_path, { body }) => ({
    data: { data: { patternId: 'pattern', revision: 1, draft: body.draft } },
  }));
  fireEvent.click(editor.getByText('Save draft'));
  fireEvent.click(await editor.findByText('Continue editing'));
  fireEvent.click(editor.getByText('Cancel'));
  await waitFor(() => expect(screen.queryByText('Create pattern version')).toBeNull());
  expect(screen.getByRole('button', { name: 'Resume draft' })).toBeEnabled();
  expect(session.client.POST).toHaveBeenCalledTimes(1);
});

it('keeps edits protected after a failed save and removes the warning when reverted', async () => {
  const editor = await openEditor();
  const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  const longitude = editor.getByLabelText('Longitude');
  expect(canUnload()).toBe(true);
  fireEvent.change(longitude, { target: { value: '-0.193' } });
  expect(canUnload()).toBe(false);
  session.client.POST.mockResolvedValueOnce({
    error: { error: { message: 'Draft unavailable' } },
    response: { status: 503 },
  });
  fireEvent.click(editor.getByText('Save draft'));
  expect(await editor.findByText('Draft unavailable')).toBeVisible();
  fireEvent.click(editor.getByText('Cancel'));
  fireEvent.click(editor.getByText('Keep editing'));
  expect(longitude).toHaveValue(-0.193);
  expect(canUnload()).toBe(false);
  fireEvent.change(longitude, { target: { value: '' } });
  expect(canUnload()).toBe(true);
  fireEvent.click(editor.getByText('Cancel'));
  await waitFor(() => expect(screen.queryByText('Create pattern version')).toBeNull());
});
