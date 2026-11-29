import { useContext, useState } from 'react';
import { DirectoryPanel, Metrics, Pills, Facts, ReadState } from '../components/WorkspaceDirectory';
import { OpsAppearanceControls } from '../components/OpsTheme';
import { ActionDialog } from '../components/ActionDialog';
import { Link } from 'react-router-dom';
import { Avatar, Button } from '@fluentui/react-components';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { Empty, ErrorState, LoadingRows, Page, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import { AdminPasskeys } from '../components/AdminPasskeys';

type Session = components['schemas']['Session'];

export function Profile() {
  const { account, session } = useAuth();
  const query = useQuery<Session[]>(
    async (signal) => {
      const response = await session.client.GET('/v1/me/sessions', {
        params: { query: { limit: 200 }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session],
  );
  const [section, setSection] = useState('Personal details'),
    [tab, setTab] = useState('Profile'),
    [editing, setEditing] = useState(false),
    [newName, setNewName] = useState(''),
    [key, setKey] = useState(''),
    [error, setError] = useState('');
  const appearance = useContext(OpsAppearanceControls);
  const keys = useQuery(
    async (signal) => {
      const r = await session.client.GET('/v1/auth/passkeys', {
        params: { header: opsHeaders },
        signal,
      });
      if (r.error) throw Error(r.error.error.message);
      return r.data.data;
    },
    [session],
  );
  const beginEdit = () => {
    if (!account) return;
    setNewName(account.displayName);
    setKey(crypto.randomUUID());
    setEditing(true);
  };
  return (
    <main className="rk-directory-page">
      <Metrics
        workspace="profile"
        items={[
          {
            label: 'Account status',
            art: 'account-status',
            value: account ? 'Active' : undefined,
            note: 'Operator sign-in',
          },
          {
            label: 'Two-step verification',
            art: 'two-step-verification',
            value:
              typeof keys.data?.registered === 'boolean'
                ? keys.data.registered
                  ? 'Enrolled'
                  : 'Not enrolled'
                : undefined,
            note: 'Passkey registration',
          },
          {
            label: 'Active sessions',
            art: 'active-sessions',
            value: query.data?.length,
            note: 'Current sign-ins',
          },
          {
            label: 'Pending account actions',
            art: 'pending-account-actions',
            note: 'Account review data unavailable',
          },
        ]}
      />
      <div className="rk-two-panels">
        <DirectoryPanel title="My profile">
          <Avatar
            name={account?.displayName}
            image={account?.avatarUrl ? { src: account.avatarUrl } : undefined}
            size={72}
          />
          <strong>{account?.displayName ?? 'Operator profile'}</strong>
          <div className="rk-directory-list">
            {['Personal details', 'Preferences', 'Security', 'Sessions', 'Notifications'].map(
              (s) => (
                <button
                  key={s}
                  className="rk-record"
                  aria-pressed={s === section}
                  onClick={() => setSection(s)}
                >
                  {s}
                </button>
              ),
            )}
          </div>
          {account && (
            <div className="rk-actions">
              <Button onClick={beginEdit}>Edit public profile</Button>
              <Button onClick={() => void session.logout()}>Sign out</Button>
            </div>
          )}
          <details>
            <summary>Account details</summary>
            <Facts
              rows={[
                ['Operator ID', account?.id],
                ['Joined', account ? when(account.createdAt) : null],
              ]}
            />
          </details>
        </DirectoryPanel>
        <div className="rk-profile-content">
          {section === 'Personal details' && (
            <DirectoryPanel
              title="Personal details"
              subtitle="Account identity and contact information"
            >
              <Pills
                items={['Profile', 'Contact', 'Work', 'Emergency']}
                selected={tab}
                onSelect={setTab}
                label="Personal details"
              />
              {tab === 'Emergency' ? (
                <p className="rk-directory-empty">Emergency contact records are unavailable.</p>
              ) : (
                <Facts
                  rows={
                    tab === 'Contact'
                      ? [
                          ['Work email', account?.email],
                          ['Phone', account?.phone],
                        ]
                      : tab === 'Work'
                        ? [
                            [
                              'Role',
                              account
                                ? account.isSuperadmin
                                  ? 'Superadmin'
                                  : 'Administrator'
                                : null,
                            ],
                          ]
                        : [
                            ['Full name', account?.displayName],
                            [
                              'Role',
                              account
                                ? account.isSuperadmin
                                  ? 'Superadmin'
                                  : 'Administrator'
                                : null,
                            ],
                            ['Work email', account?.email],
                            ['Phone', account?.phone],
                          ]
                  }
                />
              )}
              <div className="rk-actions">
                <Button disabled={!account} onClick={beginEdit}>
                  Edit details
                </Button>
                <Button onClick={() => setTab('Emergency')}>Emergency contact</Button>
              </div>
            </DirectoryPanel>
          )}
          {(section === 'Personal details' || section === 'Preferences') && (
            <DirectoryPanel
              title="Account controls"
              subtitle="Personal settings and current access"
            >
              <Facts
                rows={[
                  ['Theme', appearance?.appearance],
                  ['Time zone', 'Africa/Accra'],
                  [
                    'Multi-factor auth',
                    typeof keys.data?.verified === 'boolean'
                      ? keys.data.verified
                        ? 'Verified'
                        : 'Verification required'
                      : null,
                  ],
                  ['Active sessions', query.data?.length],
                ]}
              />
              <div className="rk-actions">
                {appearance && (
                  <Button onClick={appearance.toggleAppearance}>
                    Switch to {appearance.appearance === 'light' ? 'dark' : 'light'} appearance
                  </Button>
                )}
                <Button onClick={() => setSection('Security')}>My passkeys</Button>
                <Button onClick={() => setSection('Sessions')}>Manage sessions</Button>
              </div>
            </DirectoryPanel>
          )}
          {section === 'Security' && <AdminPasskeys />}
          {section === 'Notifications' && (
            <DirectoryPanel title="Notifications">
              <Link to="/delivery">View notification delivery</Link>
            </DirectoryPanel>
          )}
          {section === 'Sessions' && (
            <>
              <Panel title="Sessions">
                {query.error ? (
                  <div className="panel-body">
                    <ErrorState message={query.error} retry={query.retry} />
                  </div>
                ) : query.loading ? (
                  <LoadingRows />
                ) : !query.data?.length ? (
                  <Empty>No active sessions.</Empty>
                ) : (
                  <div className="profile-sessions">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Created</th>
                          <th>Expires</th>
                          <th>State</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {query.data.map((row) => (
                          <tr key={row.id}>
                            <td>{when(row.createdAt)}</td>
                            <td>{when(row.expiresAt)}</td>
                            <td>
                              <StatusBadge value={row.current ? 'current' : 'active'} />
                            </td>
                            <td>
                              <Button
                                appearance="subtle"
                                disabled={row.current}
                                onClick={() => {
                                  setError('');
                                  void revoke(session, row.id)
                                    .then(query.retry)
                                    .catch((e: Error) => setError(e.message));
                                }}
                              >
                                Revoke
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
      </div>
      <ActionDialog
        open={editing}
        title="Edit details"
        confirmLabel="Save changes"
        onClose={() => setEditing(false)}
        confirmDisabled={!newName.trim()}
        onConfirm={async () => {
          const r = await session.client.PATCH('/v1/me', {
            params: { header: { ...opsHeaders, 'Idempotency-Key': key } },
            body: { displayName: newName.trim() },
          });
          if (r.error) throw Error(r.error.error.message);
          session.acceptProfileUpdate(r.data.data);
          setEditing(false);
        }}
      >
        <label>
          Full name
          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} />
        </label>
      </ActionDialog>
    </main>
  );
}

async function revoke(session: ReturnType<typeof useAuth>['session'], id: string) {
  const response = await session.client.DELETE('/v1/me/sessions/{id}', {
    params: { path: { id }, header: { ...opsHeaders, 'Idempotency-Key': crypto.randomUUID() } },
  });
  if (response.error) throw new Error(response.error.error.message);
}
