import { useContext, useRef, useState, type FormEvent } from 'react';
import { FleetAccessPanel } from './FleetAccessPanel';
import { Link } from 'react-router-dom';
import { opsHeaders } from '../api/session';
import { collectPages } from '../api/read-pages';
import { useAuth } from '../auth/AuthContext';
import { Metrics, ReadState } from '../components/WorkspaceDirectory';
import { ReviewContext } from '../components/ReviewContext';
import type { components } from '../generated/api';
import { useQuery } from '../hooks/useQuery';

type Company = components['schemas']['OpsFleetCompany'];
type CompanyEdit = components['schemas']['FleetCompanyEdit'];

export function FleetCompanyList({ search }: { search: string }) {
  const { session } = useAuth();
  const term = search.trim();
  const companies = useQuery(
    (signal) =>
      collectPages(async (cursor) => {
        const response = await session.client.GET('/v1/ops/fleet-companies', {
          params: {
            query: { cursor, limit: 100, ...(term ? { q: term } : {}) },
            header: opsHeaders,
          },
          signal,
        });
        if (response.error) throw new Error(response.error.error.message);
        return response.data;
      }),
    [session, term],
  );
  return (
    <section aria-label="Fleet companies">
      <ReadState
        query={companies}
        empty={
          companies.data?.length === 0
            ? term
              ? 'No matching fleet companies.'
              : 'No fleet companies have been recorded.'
            : undefined
        }
      />
      <div className="rk-directory-list">
        {companies.data?.map((company) => (
          <Link
            className="rk-record"
            key={company.id}
            to={'/fleet?' + new URLSearchParams({ operator: company.id })}
          >
            <strong>{company.name}</strong>
            <small>
              {company.region ?? 'Region unreported'} · {company.recordedVehicles} owned{' '}
              {company.recordedVehicles === 1 ? 'vehicle' : 'vehicles'}
            </small>
          </Link>
        ))}
      </div>
    </section>
  );
}

const editable = {
  name: 'Owning operator',
  operatingPool: 'Fleet / operating pool',
  depot: 'Depot / operating base',
  fleetDesk: 'Fleet desk',
  recordResponsibility: 'Record responsibility',
  region: 'Operator region',
  phone: 'Phone',
  email: 'Email',
} as const;
type Field = keyof typeof editable;
const companyForm = (company: Company) => ({
  name: company.operator.name,
  operatingPool: company.operatingPool ?? '',
  depot: company.depot ?? '',
  fleetDesk: company.operator.fleetDesk ?? '',
  recordResponsibility: company.recordResponsibility ?? '',
  region: company.region ?? '',
  phone: company.operator.phone ?? '',
  email: company.operator.email ?? '',
});

function CompanyEditor({
  company,
  saved,
  reload,
  owned,
  unavailable,
}: {
  company: Company;
  saved: (c: Company) => void;
  reload: () => void;
  owned: string | null;
  unavailable: boolean;
}) {
  const { session } = useAuth();
  const preview = useContext(ReviewContext);
  const [original, setOriginal] = useState(company);
  const [values, setValues] = useState(() => companyForm(company));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [message, setMessage] = useState('');
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const submitting = useRef(false);
  const initial = companyForm(original);
  const changes: CompanyEdit = {};
  for (const key of Object.keys(editable) as Field[]) {
    const value = values[key].trim();
    if (value === initial[key]) continue;
    if (key === 'name') changes.name = value;
    else changes[key] = value || null;
  }
  const changed = Object.keys(changes).length > 0;
  function useLatest() {
    setOriginal(company);
    setValues(companyForm(company));
    setError('');
    setConflict(false);
    setMessage('');
    attempt.current = null;
    reload();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!changed || submitting.current || preview || !original.editToken) return;
    const payload = JSON.stringify([original.editToken, changes]);
    if (attempt.current?.payload !== payload)
      attempt.current = { payload, key: crypto.randomUUID() };
    submitting.current = true;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await session.client.PATCH('/v1/ops/fleet-companies/{id}', {
        params: {
          path: { id: company.operator.id },
          header: {
            ...opsHeaders,
            'Idempotency-Key': attempt.current.key,
            'If-Match': original.editToken,
          },
        },
        body: changes,
      });
      if (response.error) {
        if (response.response.status === 412) {
          setConflict(true);
          reload();
        }
        throw new Error(response.error.error.message);
      }
      const updated = response.data.data;
      setOriginal(updated);
      setValues(companyForm(updated));
      saved(updated);
      attempt.current = null;
      setMessage('Operator details saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save operator details.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }
  function field(key: Field) {
    return (
      <label key={key}>
        {editable[key]}
        <input
          value={values[key]}
          name={key}
          type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
          required={key === 'name'}
          maxLength={
            key === 'recordResponsibility'
              ? 500
              : key === 'email'
                ? 254
                : key === 'phone'
                  ? 64
                  : 200
          }
          placeholder="Not recorded"
          onChange={(e) => {
            setMessage('');
            setValues({ ...values, [key]: e.target.value });
          }}
        />
      </label>
    );
  }
  if (unavailable) {
    return changed ? <p role="status">Your edits are kept while you reconnect.</p> : null;
  }
  return (
    <form className="rk-company-editor" onSubmit={save}>
      <div className="rk-company-fields">
        {field('name')}
        {field('operatingPool')}
        {field('depot')}
        {field('fleetDesk')}
        <div className="rk-company-field">
          <span>Owned vehicles</span>
          <output>
            {owned ?? (company.recordedVehicles === 0 ? '0 recorded' : 'See vehicle directory')}
          </output>
        </div>
        {field('recordResponsibility')}
      </div>
      <details className="rk-company-contacts">
        <summary>Contact details and region</summary>
        <div className="rk-company-fields">
          {field('region')}
          {field('phone')}
          {field('email')}
        </div>
      </details>
      <p>Saving company details keeps vehicle ownership and active assignments intact.</p>
      {error && <p role="alert">{error}</p>}
      {conflict && (
        <button
          type="button"
          onClick={useLatest}
          disabled={company.editToken === original.editToken}
        >
          Load latest details
        </button>
      )}
      {message && <p role="status">{message}</p>}
      <div className="rk-company-actions">
        <Link to="/fleet?group=operators">All operators</Link>
        <button
          type="submit"
          disabled={!changed || saving || conflict || !original.editToken || Boolean(preview)}
        >
          {saving ? 'Saving…' : 'Save operator details'}
        </button>
      </div>
    </form>
  );
}

export function FleetCompanyProfile({ id, routeId }: { id: string; routeId: string | null }) {
  const { session, account } = useAuth();
  const [search, setSearch] = useState('');
  const query = useQuery<Company>(
    async (signal) => {
      const res = await session.client.GET('/v1/ops/fleet-companies/{id}', {
        params: { path: { id }, header: opsHeaders },
        signal,
      });
      if (res.error) throw new Error(res.error.error.message);
      return res.data.data;
    },
    [session, id],
  );
  const vehicles = useQuery(
    (signal) =>
      collectPages(async (cursor) => {
        const res = await session.client.GET('/v1/ops/fleet-companies/{id}/vehicles', {
          params: { path: { id }, query: { cursor, limit: 100 }, header: opsHeaders },
          signal,
        });
        if (res.error) throw new Error(res.error.error.message);
        return res.data;
      }),
    [session, id],
  );
  const record = query.data?.operator.id === id ? query.data : null;
  const company = query.error ? null : record;
  const term = search.trim().toLowerCase();
  const visible =
    query.error || vehicles.error
      ? undefined
      : vehicles.data?.filter((v) =>
          [v.plate, v.label].some((s) => s?.toLowerCase().includes(term)),
        );
  return (
    <main className="rk-directory-page rk-company-profile">
      <Metrics
        workspace="fleet"
        items={[
          {
            label: 'Owned vehicles',
            art: 'fleet-size',
            value: company?.recordedVehicles,
            note: 'Recorded ownership',
          },
          { label: 'Available now', art: 'available-now', note: 'Availability unreported' },
          { label: 'Fleet health', art: 'fleet-health', note: 'Inspection records unavailable' },
          {
            label: 'Maintenance due',
            art: 'maintenance-due',
            note: 'Maintenance records unavailable',
          },
        ]}
      />
      <div className="rk-company-columns">
        <section className="rk-company-panel">
          <h2>{company ? company.operator.name + ' vehicles' : 'Owned vehicles'}</h2>
          <input
            type="search"
            aria-label="Search owned vehicles"
            placeholder="Search owned vehicles"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ReadState
            query={vehicles}
            empty={
              visible?.length === 0
                ? term
                  ? 'No matching owned vehicles.'
                  : 'No owned vehicles recorded.'
                : undefined
            }
          />
          <div className="rk-directory-list">
            {visible?.map((v) => (
              <article key={v.id} className="rk-record">
                <strong>{v.plate}</strong>
                <span>
                  {v.label ?? 'Vehicle name unreported'} · {v.capacity} seats
                </span>
              </article>
            ))}
          </div>
        </section>
        <section className="rk-company-panel" aria-label="Fleet company details">
          <h1>{company ? company.operator.name + ' · Fleet owner' : 'Operator profile'}</h1>
          <p>Company record · Vehicle ownership and route allocations</p>
          {routeId && (
            <Link to={'/network?' + new URLSearchParams({ route: routeId, inspector: 'vehicles' })}>
              Back to route
            </Link>
          )}
          <ReadState query={query} />
          {record && (
            <CompanyEditor
              key={id}
              company={record}
              unavailable={Boolean(query.error)}
              saved={query.setData}
              reload={query.retry}
              owned={vehicles.data?.[0]?.plate ?? null}
            />
          )}
          {company && account?.isSuperadmin && (
            <FleetAccessPanel
              key={company.operator.id}
              company={company.operator}
              editToken={company.editToken}
              refreshCompany={query.retry}
            />
          )}
          {!company && <Link to="/fleet?group=operators">All operators</Link>}
        </section>
      </div>
    </main>
  );
}
