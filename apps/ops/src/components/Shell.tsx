import { isReliefView } from '../screens/dispatch-context';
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
  MapFilled,
  NavigationRegular,
  PeopleRegular,
  SignOutRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { settingsSections, settingsUrl } from '../screens/platform-sections';
import { workspaces } from './WorkspaceDefinition';
import { ReviewContext } from './ReviewContext';
import { PhoneHeaderSearch } from './PhoneHeaderSearch';
import { OpsArtwork } from './OpsArtwork';
import { useDirectorySearch } from './WorkspaceDirectory';

const destinations = [
  { path: '/', title: 'Live operations', label: 'Home', art: 'home' },
  { path: '/trips', title: 'Dispatch & trips', label: 'Dispatch', art: 'dispatch' },
  {
    path: '/network',
    title: 'Routes & stops',
    label: 'Routes',
    art: 'routes',
    terms: 'Routes & schedules departures route planning',
  },
  { path: '/fleet', title: 'Fleet & drivers', label: 'Fleets', art: 'fleets' },
  { path: '/drivers', title: 'Drivers', label: 'Drivers', art: 'drivers' },
  { path: '/riders', title: 'Riders', label: 'Riders', art: 'riders' },
  { path: '/support', title: 'Support', label: 'Support', art: 'support' },
  { path: '/people', title: 'People & messages', label: 'Messages', art: 'message-bubble' },
  { path: '/reports', title: 'Reports', label: 'Reports', art: 'reports' },
  { path: '/platform', title: 'Platform settings', label: 'Settings', art: 'settings' },
];
const otherDestinations = [
  { path: '/delivery', title: 'Message delivery' },
  { path: '/standby', title: 'Waitlist & offers', terms: 'standby applications requests' },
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
  const review = useContext(ReviewContext);
  const build = import.meta.env.VITE_OPS_REVIEW_REVISION as string | undefined;
  const { account, session } = useAuth();
  const workspace = useRef<HTMLDivElement>(null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [search, setSearch] = useState('');
  const platform = location.pathname.replace(/\/$/, '') === '/platform';
  const home = location.pathname === '/';
  const dispatch = location.pathname.replace(/\/$/, '') === '/trips';
  const path = location.pathname.replace(/\/$/, '') || '/';
  const definition = workspaces[path];
  const [params] = useSearchParams();
  const [workspaceQuery, setWorkspaceQuery] = useDirectorySearch();
  const screen = platform ? 'platform' : home ? 'home' : dispatch ? 'dispatch' : definition?.canvas;
  const manualReassignment =
    dispatch && !!params.get('trip') && params.get('manual') === params.get('trip');
  const tripConsole =
    dispatch &&
    !manualReassignment &&
    !isReliefView(params) &&
    (params.has('trip') || params.get('view') === 'console');
  const routeStep = path === '/network' ? params.get('step') : null;
  const contextualSearch = !tripConsole && !routeStep && definition?.search;
  const activePath = definition?.rail ?? path;
  const sectionId = new URLSearchParams(location.search).get('section');
  const currentSection = settingsSections.find((s) => s.id === sectionId);
  const directory = [
    ...destinations.map((d) => ({ path: d.path, title: d.title, terms: d.terms ?? d.label })),
    ...(review ? [{ path: '/access', title: 'Sign-in screen', terms: 'Authentication' }] : []),
    ...otherDestinations.map((d) => ({ ...d, terms: d.terms ?? '' })),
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
  useLayoutEffect(() => {
    setDirectoryOpen(false);
    // Desktop scrolls inside the workspace. Phones still scroll the document.
    const panel = workspace.current?.querySelector(':scope > main');
    if (panel) panel.scrollTop = 0;
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [location.pathname, tripConsole, routeStep]);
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
  const reviewStatus = (phone = false) =>
    review && (
      <a
        className="rk-review-status"
        title={'Branch preview · Operational data disconnected' + (build ? ' · ' + build : '')}
        aria-label={
          'Branch preview, operational data disconnected' +
          (build ? ', build ' + build.slice(0, 7) : '')
        }
        href={
          build
            ? 'https://github.com/TAS44K/mobility-core/commit/' + build
            : 'https://github.com/TAS44K/mobility-core/tree/preview/ops-ui'
        }
        target="_blank"
        rel="noreferrer"
      >
        Preview <small>{phone ? 'No live data' : 'Data disconnected'}</small>
      </a>
    );
  return (
    <div className={'rk-shell' + (screen ? ' rk-organic-shell rk-' + screen + '-shell' : '')}>
      <aside className="rk-sidebar" aria-label="Operations navigation">
        <div className="rk-rail">
          <Link className="rk-brand" to="/" aria-label="Trotxi operations home">
            <OpsArtwork name="brand" />
          </Link>
          <nav aria-label="Operations" className="rk-rail-links">
            {destinations.map((d) => {
              const isActive = activePath === d.path;
              return (
                <Tooltip
                  key={d.path}
                  content={d.title}
                  relationship="description"
                  positioning="after"
                >
                  <Link
                    to={d.path}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={d.label === d.title ? d.label : d.label + ', ' + d.title}
                    className={'rk-rail-link' + (isActive ? ' is-active' : '')}
                  >
                    {(() => {
                      // The exported rail has Settings selected. Its other icons use the rail ink.
                      const inverse = isActive !== (d.path === '/platform');
                      return (
                        <>
                          <span className={'rk-nav-art rk-nav-' + d.art}>
                            {d.path === '/network' ? (
                              <MapFilled aria-hidden fontSize={24} />
                            ) : isActive &&
                              [
                                '/drivers',
                                '/fleet',
                                '/riders',
                                '/reports',
                                '/support',
                                '/people',
                              ].includes(d.path) ? (
                              <OpsArtwork
                                workspace={
                                  d.path.slice(1) as
                                    | 'drivers'
                                    | 'fleet'
                                    | 'riders'
                                    | 'reports'
                                    | 'support'
                                    | 'people'
                                }
                                name={
                                  d.path === '/people'
                                    ? 'messages-selected-bubble'
                                    : d.path.slice(1) + '-selected'
                                }
                              />
                            ) : home && d.path === '/' ? (
                              <OpsArtwork workspace="home" name="nav-home" />
                            ) : activePath !== '/platform' && d.path === '/platform' ? (
                              <OpsArtwork workspace="home" name="nav-settings" />
                            ) : activePath === '/trips' &&
                              d.path === '/trips' &&
                              appearance === 'light' ? (
                              <OpsArtwork workspace="dispatch" name="dispatch-selected" />
                            ) : (
                              <OpsArtwork name={d.art} inverse={inverse} />
                            )}
                            {d.path === '/people' && (
                              <OpsArtwork
                                className="rk-message-people"
                                name={isActive ? 'messages-selected-people' : 'message-people'}
                                workspace={isActive ? 'people' : 'platform'}
                                inverse={!isActive && inverse}
                              />
                            )}
                          </span>
                          <span>{d.label}</span>
                        </>
                      );
                    })()}
                  </Link>
                </Tooltip>
              );
            })}
          </nav>
        </div>
        <Link
          className="rk-profile-link"
          aria-current={path === '/profile' ? 'page' : undefined}
          to="/profile"
          aria-label="My operator profile"
        >
          {avatar(48)}
        </Link>
      </aside>
      <div className="rk-workspace" ref={workspace}>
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
            <h1>{tripConsole ? 'Trip console' : (definition?.title ?? currentTitle)}</h1>
            <span>
              {platform
                ? definition.subtitle + ' · ' + (currentSection?.name ?? 'Settings overview')
                : tripConsole
                  ? 'Accra network · Dispatch operations · Trip console'
                  : manualReassignment
                    ? 'Accra network · Dispatch operations · Reassign trip'
                    : routeStep
                      ? 'Accra network · Route operations · Route setup'
                      : definition?.subtitle}
            </span>
            {reviewStatus(true)}
          </div>
          <PhoneHeaderSearch
            key={path + (tripConsole || routeStep ? '-console' : '')}
            label={contextualSearch || undefined}
            value={workspaceQuery}
            onChange={setWorkspaceQuery}
            openDirectory={openDirectory}
            icon={<OpsArtwork name="search" inverse={appearance === 'dark'} />}
          />
          {contextualSearch ? (
            <div className="rk-command-search">
              <button
                type="button"
                className="rk-directory-trigger"
                onClick={openDirectory}
                aria-label="Search settings and workspaces"
                title="All workspaces (Ctrl+K)"
              >
                <OpsArtwork name="search" inverse={appearance === 'dark'} />
              </button>
              <label className="rk-workspace-query">
                <OpsArtwork name="search" inverse={appearance === 'dark'} />
                <span aria-hidden="true" className="rk-compact-query-hint">
                  Search
                </span>
                <input
                  type="search"
                  aria-label={contextualSearch}
                  placeholder={contextualSearch}
                  value={workspaceQuery}
                  onChange={(e) => setWorkspaceQuery(e.target.value)}
                />
              </label>
            </div>
          ) : (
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
          )}
          <div className="rk-command-actions">
            {reviewStatus()}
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
        <DialogSurface className="rk-directory" data-appearance={appearance}>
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
