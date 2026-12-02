import { Link } from 'react-router-dom';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { Page, Panel } from '../components/Page';
import { Facts, ReadState } from '../components/WorkspaceDirectory';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';

export function FleetCompanyProfile({ id, routeId }: { id: string; routeId: string | null }) {
  const { session } = useAuth();
  const query = useQuery<components['schemas']['OpsFleetCompany']>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/fleet-companies/{id}', {
        params: { path: { id }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session, id],
  );
  const company = !query.error && query.data?.operator.id === id ? query.data : null;
  return (
    <Page
      title="Operator profile"
      description={company?.operator.name ?? 'Fleet company'}
      actions={
        <>
          {routeId && (
            <Link to={'/network?' + new URLSearchParams({ route: routeId, inspector: 'vehicles' })}>
              Back to route
            </Link>
          )}
          <Link to="/fleet">Fleet directory</Link>
        </>
      }
    >
      <Panel title="Fleet company details">
        <ReadState query={query} />
        {company && (
          <Facts
            rows={[
              ['Operator', company.operator.name],
              ['Fleet desk', company.operator.fleetDesk],
              ['Phone', company.operator.phone],
              ['Email', company.operator.email],
              ['Operator region', company.region],
              ['Recorded owned vehicles', company.recordedVehicles],
            ]}
          />
        )}
      </Panel>
    </Page>
  );
}
