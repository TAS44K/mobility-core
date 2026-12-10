import {
  Button,
  Dialog,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
} from '@fluentui/react-components';
import { DismissRegular, SearchRegular } from '@fluentui/react-icons';
import { useContext, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { collectPages } from '../api/read-pages';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { OpsAppearance } from '../components/OpsArtwork';
import { ReviewContext } from '../components/ReviewContext';
import { useQuery } from '../hooks/useQuery';
import type { components } from '../generated/api';
import './route-partner.css';

type Vehicle = components['schemas']['OpsPartnerVehicle'];
const reasons: Record<Vehicle['readiness'], string> = {
  ready: 'Capacity, schedule and operator checks passed.',
  conflict: 'This vehicle has an overlapping trip.',
  unknown: 'The service end time or another trip’s finish is unreported.',
  capacity: 'This vehicle has fewer seats than recorded bookings.',
  closed: 'This departure is no longer open for assignment.',
};
const departure = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Accra',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function AssignRoutePartner({
  route,
  saved,
}: {
  route: { id: string; name: string; archived: boolean };
  saved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [receipt, setReceipt] = useState('');
  const sending = useRef(false);
  const launch = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const closing = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closing) return;
    const frame = requestAnimationFrame(() => launch.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(_, next) => {
          if (sending.current) return;
          if (next.open) setReceipt('');
          setOpen(next.open);
        }}
      >
        <DialogTrigger disableButtonEnhancement>
          <Button ref={launch} disabled={route.archived}>
            Assign partner
          </Button>
        </DialogTrigger>
        <PartnerDialog
          route={route}
          sending={sending}
          close={() => setOpen(false)}
          saved={(message) => {
            setReceipt(message);
            setOpen(false);
            saved();
          }}
        />
      </Dialog>
      {receipt && <small role="status">{receipt}</small>}
    </>
  );
}

function PartnerDialog({
  route,
  sending,
  close,
  saved,
}: {
  route: { id: string; name: string };
  sending: RefObject<boolean>;
  close: () => void;
  saved: (message: string) => void;
}) {
  const { session } = useAuth();
  const preview = useContext(ReviewContext);
  const appearance = useContext(OpsAppearance);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [search, setSearch] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const choices = useQuery(
    async (signal) => {
      const h = await session.client.GET('/v1/ops/routes/{id}/partner-window', {
        params: { path: { id: route.id }, header: opsHeaders },
        signal,
      });
      if (h.error) throw new Error(h.error.error.message);
      const window = h.data.data;
      const trip = window.trip;
      if (!trip) return { window, companies: [], vehicles: [] as Vehicle[] };
      const [companies, vehicles] = await Promise.all([
        collectPages(async (cursor) => {
          const response = await session.client.GET('/v1/ops/fleet-companies', {
            params: { query: { limit: 100, cursor }, header: opsHeaders },
            signal,
          });
          if (response.error) throw new Error(response.error.error.message);
          return response.data;
        }),
        collectPages<Vehicle>(async (cursor) => {
          const response = await session.client.GET('/v1/ops/trips/{id}/partner-vehicles', {
            params: { path: { id: trip.id }, query: { limit: 100, cursor }, header: opsHeaders },
            signal,
          });
          if (response.error) throw new Error(response.error.error.message);
          return response.data;
        }),
      ]);
      return { window, companies, vehicles };
    },
    [session, route.id],
  );
  const model = choices.data;
  const trip = model?.window.trip;
  const selectedId = companyId || model?.window.companyId;
  const vehicles = model?.vehicles.filter((v) => v.companyId === selectedId) ?? [];
  const vehicle =
    vehicles.find((v) => v.id === (vehicleId || trip?.vehicleId)) ??
    (vehicles.length === 1 ? vehicles[0] : undefined);
  const term = search.trim().toLocaleLowerCase();
  const matches = (s: string | null) => s?.toLocaleLowerCase().includes(term);
  const visible =
    model?.companies
      .filter(
        (c) =>
          matches(c.name) ||
          model.vehicles.some(
            (v) => v.companyId === c.id && (matches(v.plate) || matches(v.label)),
          ),
      )
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) ?? [];
  const company = model?.companies.find((c) => c.id === selectedId);
  function selectCompany(id: string) {
    setCompanyId(id);
    const matching =
      model?.vehicles.filter((v) => v.companyId === id && (matches(v.plate) || matches(v.label))) ??
      [];
    setVehicleId(term && matching.length === 1 ? matching[0].id : '');
    setError('');
  }
  function refresh() {
    setStale(false);
    setError('');
    setCompanyId('');
    setVehicleId('');
    attempt.current = null;
    choices.retry();
  }
  const canSave =
    (!term || visible.some((c) => c.id === selectedId)) &&
    !preview &&
    !choices.loading &&
    !choices.error &&
    !stale &&
    !!trip &&
    !!vehicle &&
    vehicle.readiness === 'ready';
  async function confirm() {
    if (!canSave || sending.current || !model || !trip || !vehicle) return;
    const body = {
      driverId: trip.driverId,
      vehicleId: vehicle.id,
      routePartner: {
        routeId: route.id,
        routeVersion: model.window.routeVersion,
        companyId: vehicle.companyId,
      },
    };
    const identity = JSON.stringify([trip.id, trip.editToken, body]);
    if (attempt.current?.body !== identity)
      attempt.current = { body: identity, key: crypto.randomUUID() };
    sending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await session.client.PUT('/v1/ops/trips/{id}/assignment', {
        params: {
          path: { id: trip.id },
          header: {
            ...opsHeaders,
            'If-Match': trip.editToken,
            'Idempotency-Key': attempt.current.key,
          },
        },
        body,
      });
      if (result.error) {
        if ([409, 412].includes(result.response.status)) setStale(true);
        throw new Error(result.error.error.message);
      }
      saved(
        `Assigned ${vehicle.companyName} · ${vehicle.plate} · ${departure.format(new Date(trip.startsAt))}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Assignment could not be confirmed. Try again.');
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }
  return (
    <DialogSurface
      className="partner-dialog"
      data-appearance={appearance}
      aria-labelledby={titleId}
    >
      <header className="partner-header">
        <div>
          <DialogTitle as="h2" id={titleId}>
            Assign vehicle &amp; operator
          </DialogTitle>
          <p>{route.name}</p>
        </div>
        <button type="button" aria-label="Close assignment" onClick={close} disabled={saving}>
          <DismissRegular />
        </button>
      </header>
      <div className="partner-body">
        {choices.loading && <p role="status">Checking fleet availability…</p>}
        {choices.error && (
          <p role="alert">
            {choices.error}{' '}
            <button type="button" onClick={refresh}>
              Retry
            </button>
          </p>
        )}
        {!choices.error && model && !trip && (
          <p>No future scheduled departure is recorded for this route.</p>
        )}
        {!choices.error && model && trip && (
          <>
            <div className="partner-search">
              <button
                type="button"
                aria-label="Focus operator search"
                onClick={() => inputRef.current?.focus()}
              >
                <SearchRegular />
              </button>
              <input
                ref={inputRef}
                type="search"
                aria-label="Search operator or vehicle"
                placeholder="Search operator or vehicle"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="partner-options" aria-label="Fleet companies" role="group">
              {visible.map((c) => {
                const fleet = model.vehicles.filter((v) => v.companyId === c.id);
                const ready = fleet.filter((v) => v.readiness === 'ready').length;
                const unknown = fleet.filter((v) => v.readiness === 'unknown').length;
                return (
                  <button
                    type="button"
                    className="partner-option"
                    aria-pressed={c.id === selectedId}
                    key={c.id}
                    onClick={() => selectCompany(c.id)}
                  >
                    <span className="partner-monogram" aria-hidden="true">
                      {c.name
                        .split(/\s+/)
                        .filter(Boolean)
                        .map((s) => s[0])
                        .slice(0, 3)
                        .join('')
                        .toUpperCase()}
                    </span>
                    <span>
                      <strong>{c.name}</strong>
                      <small>
                        {ready} available{unknown ? ` · ${unknown} unconfirmed` : ''} ·{' '}
                        {departure.format(new Date(trip.startsAt))}
                      </small>
                    </span>
                    <span className="partner-tag">
                      {c.id === selectedId ? 'Selected' : 'Select'}
                    </span>
                  </button>
                );
              })}
              {!visible.length && (
                <p>
                  {term ? 'No matching operators or vehicles.' : 'No fleet companies recorded.'}
                </p>
              )}
            </div>
            <div className="partner-selection">
              <strong>Selected vehicle</strong>
              {vehicles.length > 1 ? (
                <select
                  aria-label="Choose vehicle"
                  value={vehicle?.id ?? ''}
                  onChange={(e) => setVehicleId(e.target.value)}
                >
                  <option value="">Choose a vehicle</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.companyName, v.plate, v.label, `${v.capacity} seats`]
                        .filter(Boolean)
                        .join(' · ')}
                    </option>
                  ))}
                </select>
              ) : (
                <span>
                  {vehicle
                    ? [
                        vehicle.companyName,
                        vehicle.plate,
                        vehicle.label,
                        `${vehicle.capacity} seats`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : company && !vehicles.length
                      ? 'No owned vehicles recorded.'
                      : 'Choose an operator and vehicle.'}
                </span>
              )}
            </div>
            {vehicle && (
              <div
                role="status"
                className="partner-readiness"
                data-ready={vehicle.readiness === 'ready'}
              >
                <strong>
                  {vehicle.readiness === 'ready' ? 'Ready to assign' : 'Assignment unavailable'}
                </strong>
                <small>{reasons[vehicle.readiness]}</small>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert">
            {error}{' '}
            {stale && (
              <button type="button" onClick={refresh}>
                Reload options
              </button>
            )}
          </p>
        )}
      </div>
      <footer>
        <button type="button" onClick={close} disabled={saving}>
          Cancel
        </button>
        <button type="button" onClick={() => void confirm()} disabled={!canSave || saving}>
          {saving ? 'Confirming…' : 'Confirm assignment'}
        </button>
      </footer>
    </DialogSurface>
  );
}
