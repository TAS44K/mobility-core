import { FluentProvider } from '@fluentui/react-components';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Network } from './Network';
import { suggestRoad } from './suggest-road';
vi.mock('./suggest-road', () => ({ suggestRoad: vi.fn() }));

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
  vi.mocked(suggestRoad)
    .mockReset()
    .mockResolvedValue([{ latitude: 5.6345, longitude: -0.2432 }]);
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

async function addThirdStop() {
  const editor = await openEditor();
  fireEvent.change(editor.getByLabelText('Add stop occurrence'), { target: { value: 'c' } });
  fireEvent.click(editor.getByText('Add to route'));
  fireEvent.click(editor.getByText('Return to draft'));
  return editor;
}

it('keeps both the route and typed coordinates when placement is cancelled', async () => {
  const editor = await openEditor();
  fireEvent.change(editor.getByLabelText('Latitude'), { target: { value: '5.615' } });
  fireEvent.click(editor.getByText('Place new stop'));
  const placement = within(
    await screen.findByRole('dialog', { name: 'Place a stop on this route' }),
  );
  fireEvent.click(placement.getByText('Cancel'));
  const restored = within(await screen.findByRole('dialog', { name: 'Create pattern version' }));
  expect(restored.getByText('1 of 1 leg reviewed')).toBeVisible();
  expect(restored.getByLabelText('Latitude')).toHaveValue(5.615);
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('retries the identical shared stop and appends it once without touching a reviewed leg', async () => {
  const editor = await openEditor();
  fireEvent.click(editor.getByText('Place new stop'));
  const place = within(await screen.findByRole('dialog', { name: 'Place a stop on this route' }));
  const input = (label: string, value: string) =>
    fireEvent.change(place.getByLabelText(label), { target: { value } });
  input('Name', 'Market');
  input('Latitude', '95');
  input('Longitude', '-0.178');
  expect(place.getByText('Create and add')).toBeDisabled();
  input('Latitude', '5.66');
  const body = { name: 'Market', location: { latitude: 5.66, longitude: -0.178 } };
  session.client.POST.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({
    data: { data: { ...body, id: 'market', archived: false, editToken: 't' } },
  });
  expect(session.client.POST).not.toHaveBeenCalled();
  fireEvent.click(place.getByText('Create and add'));
  fireEvent.click(await place.findByText('Retry save'));
  fireEvent.click(await screen.findByText('Return to draft'));
  expect(session.client.POST).toHaveBeenCalledTimes(2);
  const [first, second] = session.client.POST.mock.calls;
  expect(first[0]).toBe('/v1/ops/stops');
  expect(first[1].body).toEqual(body);
  expect(first[1].params.header['Idempotency-Key']).toBeTruthy();
  expect(first).toEqual(second);
  expect(screen.getByLabelText('Draw leg')).toHaveTextContent(
    'Stop A → Stop B (1 waypoint, confirmed)',
  );
  expect(screen.getByLabelText('Draw leg')).toHaveTextContent(
    'Stop B → Market (0 waypoints, needs review)',
  );
});

it('can reuse a nearby stop without creating a shared record', async () => {
  const editor = await openEditor();
  fireEvent.click(editor.getByText('Place new stop'));
  const place = within(await screen.findByRole('dialog', { name: 'Place a stop on this route' }));
  fireEvent.change(place.getByLabelText('Latitude'), { target: { value: '5.65004' } });
  fireEvent.change(place.getByLabelText('Longitude'), { target: { value: '-0.25' } });
  fireEvent.click(place.getByText('Use existing stop'));
  fireEvent.click(await screen.findByText('Return to draft'));
  expect(screen.getByLabelText('Draw leg')).toHaveTextContent('Stop B → Stop C');
  expect(session.client.POST).not.toHaveBeenCalled();
});

it('excludes a preview from saved drafts, requires separate review and clears only the chosen leg', async () => {
  const editor = await addThirdStop();
  const use = await editor.findByText('Use suggested road', {}, { timeout: 2500 });
  const review = 'Confirm this leg follows the planned road';
  expect(editor.getByText(review)).toBeDisabled();
  session.client.POST.mockImplementation(async (_path, { body }) => ({
    data: { data: { patternId: 'pattern', revision: 5, draft: body.draft } },
  }));
  fireEvent.click(editor.getByText('Save draft'));
  fireEvent.click(await editor.findByText('Continue editing'));
  expect(session.client.POST.mock.calls[0][1].body.draft.legs).toEqual([
    ...draft.legs,
    { waypoints: [], reviewed: false },
  ]);
  fireEvent.click(use);
  const legs = editor.getByLabelText('Draw leg');
  expect(legs).toHaveTextContent('Stop B → Stop C (1 waypoint, needs review)');
  fireEvent.click(editor.getByText(review));
  expect(editor.getByText('2 of 2 legs reviewed')).toBeVisible();
  fireEvent.click(editor.getByText('Clear leg'));
  fireEvent.click(editor.getByText('Keep path'));
  expect(legs).toHaveTextContent('Stop B → Stop C (1 waypoint, confirmed)');
  fireEvent.click(editor.getByText('Clear leg'));
  fireEvent.click(editor.getByText('Clear waypoints'));
  expect(legs).toHaveTextContent('Stop A → Stop B (1 waypoint, confirmed)');
  expect(legs).toHaveTextContent('Stop B → Stop C (0 waypoints, needs review)');
  expect(editor.getByText('Suggest road')).toBeEnabled();
});

it('cancels an unfinished request when the operator starts typing a waypoint', async () => {
  let finish!: (data: (typeof draft.legs)[0]['waypoints']) => void;
  vi.mocked(suggestRoad).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const editor = await addThirdStop();
  await waitFor(() => expect(suggestRoad).toHaveBeenCalledOnce(), { timeout: 2500 });
  fireEvent.change(editor.getByLabelText('Latitude'), { target: { value: '5.63' } });
  expect(vi.mocked(suggestRoad).mock.calls[0][2].aborted).toBe(true);
  finish(draft.legs[0].waypoints);
  fireEvent.change(editor.getByLabelText('Longitude'), { target: { value: '-0.26' } });
  fireEvent.click(editor.getByText('Add waypoint by coordinates'));
  expect(editor.getByLabelText('Draw leg')).toHaveTextContent(
    'Stop B → Stop C (1 waypoint, needs review)',
  );
  expect(editor.queryByText('Use suggested road')).toBeNull();
});

it('keeps manual drawing available when no connected road is found', async () => {
  vi.mocked(suggestRoad).mockRejectedValueOnce(new Error('No connected road found.'));
  const editor = await addThirdStop();
  expect(await editor.findByText('No connected road found.', {}, { timeout: 2500 })).toBeVisible();
  expect(editor.getByLabelText('Draw leg')).toHaveTextContent(
    'Stop A → Stop B (1 waypoint, confirmed)',
  );
  expect(editor.getByLabelText('Latitude')).toBeEnabled();
  expect(editor.queryByText('Use suggested road')).toBeNull();
});
