import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FluentProvider } from '@fluentui/react-components';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { trotxiLight } from '../theme';
import { Shell } from './Shell';

const { isSuperadmin } = vi.hoisted(() => ({ isSuperadmin: { value: true } }));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    account: { displayName: 'Test Operator', avatarUrl: null, isSuperadmin: isSuperadmin.value },
    session: { logout: vi.fn() },
  }),
}));

function renderShell() {
  const toggleAppearance = vi.fn();
  render(
    <FluentProvider theme={trotxiLight} data-theme="light">
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<Shell appearance="light" toggleAppearance={toggleAppearance} />}>
            <Route index element={<div>Home screen</div>} />
            <Route
              path="network"
              element={
                <main>
                  <Link to="?route=one">Choose route</Link>
                  <Link to="?route=one&step=schedules">Manage departures</Link>
                  <Link to="?route=one&step=patterns">Patterns</Link>
                </main>
              }
            />
            <Route path="payments" element={<div>Payments screen</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </FluentProvider>,
  );
  return toggleAppearance;
}

describe('Ops navigation', () => {
  it('links all ten rail destinations and keeps secondary workspaces searchable', async () => {
    isSuperadmin.value = true;
    const toggle = renderShell();
    const rail = screen.getByRole('navigation', { name: 'Operations' });
    expect(within(rail).getAllByRole('link')).toHaveLength(10);
    expect(within(rail).getByRole('link', { name: 'Drivers' })).toHaveAttribute('href', '/drivers');
    expect(within(rail).getByRole('link', { name: 'Settings, Platform settings' })).toHaveAttribute(
      'href',
      '/platform',
    );
    const brand = screen.getByRole('link', { name: 'Trotxi operations home' });
    expect(brand.querySelector('img')).toHaveAttribute('src', '/figma/platform/light/brand.svg');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark appearance' }));
    expect(toggle).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Search settings and workspaces' }));
    const directory = await screen.findByRole('dialog');
    expect(within(directory).getByRole('link', { name: 'Team & access' })).toHaveAttribute(
      'href',
      '/team',
    );
    fireEvent.change(within(directory).getByRole('searchbox'), { target: { value: 'paym' } });
    fireEvent.click(within(directory).getByRole('link', { name: 'Payments' }));
    expect(await screen.findByText('Payments screen')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('links directly to planning and resets scroll only on setup step changes', async () => {
    renderShell();
    const rail = screen.getByRole('navigation', { name: 'Operations' });
    const routes = within(rail).getByRole('link', { name: /^Routes,/ });
    expect(routes).toHaveAttribute('href', '/network');
    fireEvent.click(routes);
    expect(routes).toHaveAttribute('aria-current', 'page');
    const panel = screen.getByRole('main');
    panel.scrollTop = 320;
    fireEvent.click(screen.getByText('Choose route'));
    expect(panel.scrollTop).toBe(320);
    fireEvent.click(screen.getByText('Manage departures'));
    expect(panel.scrollTop).toBe(0);
    panel.scrollTop = 190;
    fireEvent.click(screen.getByText('Patterns'));
    expect(panel.scrollTop).toBe(0);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const directory = await screen.findByRole('dialog');
    fireEvent.change(within(directory).getByRole('searchbox'), { target: { value: 'schedules' } });
    expect(within(directory).getByRole('link', { name: 'Routes & stops' })).toHaveAttribute(
      'href',
      '/network',
    );
  });

  it('opens the directory from the keyboard and observes team permissions', async () => {
    isSuperadmin.value = false;
    renderShell();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const directory = await screen.findByRole('dialog');
    expect(
      within(directory).queryByRole('link', { name: 'Team & access' }),
    ).not.toBeInTheDocument();
    expect(within(directory).getByRole('link', { name: 'Security & compliance' })).toHaveAttribute(
      'href',
      '/platform?section=security',
    );
    fireEvent.click(within(directory).getByRole('button', { name: 'Close navigation' }));
    await waitFor(() => expect(directory).not.toBeInTheDocument());
  });

  it('finds waitlist aliases from mobile navigation and observes team permissions', async () => {
    isSuperadmin.value = false;
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    const directory = await screen.findByRole('dialog');
    expect(
      within(directory).queryByRole('link', { name: 'Team & access' }),
    ).not.toBeInTheDocument();
    for (const value of ['standby', 'offers', 'waitlist']) {
      fireEvent.change(await within(directory).findByRole('searchbox'), { target: { value } });
      expect(
        await within(directory).findByRole('link', { name: 'Waitlist & offers' }),
      ).toHaveAttribute('href', '/standby');
    }
  });
});
