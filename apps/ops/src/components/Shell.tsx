import {
  Avatar,
  Dialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Tooltip,
} from '@fluentui/react-components';
import {
  DismissRegular,
  NavigationRegular,
  PeopleRegular,
  SignOutRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { settingsSections, settingsUrl } from '../screens/platform-sections';
import { OpsArtwork } from './OpsArtwork';

const destinations = [
  { path: '/', title: 'Live operations', label: 'Home', art: 'home' },
  { path: '/trips', title: 'Dispatch & trips', label: 'Dispatch', art: 'dispatch' },
  { path: '/fleet', title: 'Fleet & drivers', label: 'Fleets', art: 'fleets' },
  { path: '/drivers', title: 'Drivers', label: 'Drivers', art: 'drivers' },
  { path: '/riders', title: 'Riders', label: 'Riders', art: 'riders' },
  { path: '/support', title: 'Support', label: 'Support', art: 'support' },
  { path: '/delivery', title: 'Message delivery', label: 'Messages', art: 'message-bubble' },
  { path: '/reports', title: 'Reports', label: 'Reports', art: 'reports' },
  { path: '/platform', title: 'Platform settings', label: 'Settings', art: 'settings' },
];
const otherDestinations = [
  { path: '/network', title: 'Routes & schedules' },
  { path: '/standby', title: 'Standby & offers' },
  { path: '/payments', title: 'Payments' },
  { path: '/audit', title: 'Audit log' },
  { path: '/profile', title: 'My profile' },
];
const team = { path: '/team', title: 'Team & access' };

export function Shell({
  appearance,
  toggleAppearance,
}: {
  appearance: 'dark' | 'light';
  toggleAppearance: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { account, session } = useAuth();
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [search, setSearch] = useState('');
  const platform = location.pathname.replace(/\/$/, '') === '/platform';
  const home = location.pathname === '/';
  const dispatch = location.pathname.replace(/\/$/, '') === '/trips';
  const screen = platform ? 'platform' : home ? 'home' : dispatch ? 'dispatch' : null;
  const sectionId = new URLSearchParams(location.search).get('section');
  const currentSection = settingsSections.find((s) => s.id === sectionId);
  const directory = [
    ...destinations.map((d) => ({ path: d.path, title: d.title, terms: d.label })),
    ...otherDestinations.map((d) => ({ ...d, terms: '' })),
    ...(account?.isSuperadmin ? [{ ...team, terms: 'Operators invitations access' }] : []),
    ...settingsSections.map((s) => ({
      path: settingsUrl(s.id),
      title: s.name,
      terms: s.group + ' ' + s.description,
    })),
  ];
  const currentTitle = directory.find((d) => d.path === location.pathname)?.title ?? 'Operations';
  const query = search.trim().toLocaleLowerCase();
  const results = directory.filter((d) =>
    (d.title + ' ' + d.terms).toLocaleLowerCase().includes(query),
  );
  const openDirectory = () => {
    setSearch('');
    setDirectoryOpen(true);
  };
  useEffect(() => {
    setDirectoryOpen(false);
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [location.pathname]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openDirectory();
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  const avatar = (size: 32 | 48) => (
    <Avatar
      name={account?.displayName}
      image={account?.avatarUrl ? { src: account.avatarUrl } : undefined}
      size={size}
    />
  );
  return (
    <div className={'rk-shell' + (screen ? ' rk-organic-shell rk-' + screen + '-shell' : '')}>
      <aside className="rk-sidebar" aria-label="Operations navigation">
        <div className="rk-rail">
          <Link className="rk-brand" to="/" aria-label="Trotxi operations home">
            <OpsArtwork name="brand" />
          </Link>
          <nav aria-label="Operations" className="rk-rail-links">
            {destinations.map((d) => (
              <Tooltip key={d.path} content={d.title} relationship="description">
                <NavLink
                  to={d.path}
                  end={d.path === '/'}
                  aria-label={d.label === d.title ? d.label : d.label + ', ' + d.title}
                  className={({ isActive }) => 'rk-rail-link' + (isActive ? ' is-active' : '')}
                >
                  {({ isActive }) => {
                    // The exported rail has Settings selected. Its other icons use the rail ink.
                    const inverse = isActive !== (d.path === '/platform');
                    return (
                      <>
                        <span className={'rk-nav-art rk-nav-' + d.art}>
                          {home && d.path === '/' ? (
                            <OpsArtwork workspace="home" name="nav-home" />
                          ) : !platform && d.path === '/platform' ? (
                            <OpsArtwork workspace="home" name="nav-settings" />
                          ) : dispatch && d.path === '/trips' && appearance === 'light' ? (
                            <OpsArtwork workspace="dispatch" name="dispatch-selected" />
                          ) : (
                            <OpsArtwork name={d.art} inverse={inverse} />
                          )}
                          {d.path === '/delivery' && (
                            <OpsArtwork
                              className="rk-message-people"
                              name="message-people"
                              inverse={inverse}
                            />
                          )}
                        </span>
                        <span>{d.label}</span>
                      </>
                    );
                  }}
                </NavLink>
              </Tooltip>
            ))}
          </nav>
        </div>
        <Link className="rk-profile-link" to="/profile" aria-label="My operator profile">
          {avatar(48)}
        </Link>
      </aside>
      <div className="rk-workspace">
        <header className="rk-command">
          <button
            type="button"
            className="rk-directory-mobile"
            aria-label="Open navigation"
            aria-expanded={directoryOpen}
            onClick={openDirectory}
          >
            <NavigationRegular />
          </button>
          <div className="rk-identity">
            {screen ? (
              <h1>{dispatch ? 'Dispatch' : currentTitle}</h1>
            ) : (
              <strong>{currentTitle}</strong>
            )}
            {home && <span>Accra network · Live operations · Home</span>}
            {dispatch && <span>Accra network · Dispatch operations · Dispatch board</span>}
            {platform && (
              <span>
                Configuration, policy and access · {currentSection?.name ?? 'Settings overview'}
              </span>
            )}
          </div>
          <button
            className="rk-command-search"
            aria-label="Search settings and workspaces"
            type="button"
            onClick={openDirectory}
            aria-haspopup="dialog"
          >
            <OpsArtwork name="search" inverse={appearance === 'dark'} />
            <span>Search settings and workspaces</span>
          </button>
          <div className="rk-command-actions">
            {account && (
              <span className="rk-session">
                <OpsArtwork name="connection-dot" />
                Signed in
              </span>
            )}
            <Link
              className="rk-icon-button"
              aria-label="Open message delivery"
              title="Message delivery"
              to="/delivery"
            >
              <OpsArtwork name="bell" />
            </Link>
            <button
              type="button"
              className="rk-icon-button"
              aria-label={'Switch to ' + (appearance === 'dark' ? 'light' : 'dark') + ' appearance'}
              onClick={toggleAppearance}
            >
              <OpsArtwork name="theme" />
            </button>
            <Menu positioning="below-end">
              <MenuTrigger disableButtonEnhancement>
                <button
                  type="button"
                  className="rk-account"
                  aria-label={'Account menu for ' + (account?.displayName ?? 'operator')}
                >
                  {avatar(32)}
                  <span>{account?.displayName?.split(' ')[0] || 'Operator'}</span>
                </button>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuItem icon={<PeopleRegular />} onClick={() => navigate('/profile')}>
                    My profile
                  </MenuItem>
                  <MenuItem icon={<NavigationRegular />} onClick={openDirectory}>
                    All workspaces
                  </MenuItem>
                  <MenuItem
                    icon={appearance === 'dark' ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
                    onClick={toggleAppearance}
                  >
                    {appearance === 'dark' ? 'Light appearance' : 'Dark appearance'}
                  </MenuItem>
                  {account && (
                    <MenuItem icon={<SignOutRegular />} onClick={() => void session.logout()}>
                      Sign out
                    </MenuItem>
                  )}
                </MenuList>
              </MenuPopover>
            </Menu>
          </div>
        </header>
        <Outlet />
      </div>
      <Dialog open={directoryOpen} onOpenChange={(_, data) => setDirectoryOpen(data.open)}>
        <DialogSurface className="rk-directory">
          <DialogBody>
            <DialogTitle
              action={
                <button
                  className="rk-icon-button"
                  aria-label="Close navigation"
                  onClick={() => setDirectoryOpen(false)}
                >
                  <DismissRegular />
                </button>
              }
            >
              Workspaces and settings
            </DialogTitle>
            <DialogContent>
              <input
                autoFocus
                type="search"
                aria-label="Search workspaces and settings"
                placeholder="Find a workspace or setting"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <nav aria-label="Workspace directory">
                {results.map((d) => (
                  <Link key={d.title} to={d.path} onClick={() => setDirectoryOpen(false)}>
                    {d.title}
                  </Link>
                ))}
                {!results.length && <p>No matching workspaces or settings.</p>}
              </nav>
            </DialogContent>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
