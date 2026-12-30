import { useContext, useEffect, useRef, useState } from 'react';
import { Location24Regular, MyLocation20Regular } from '@fluentui/react-icons';
import { opsHeaders } from '../api/session';
import { useAuth } from '../auth/AuthContext';
import { ActionDialog } from '../components/ActionDialog';
import { OpsAppearance } from '../components/OpsArtwork';
import type { MapPoint } from '../components/map-types';
import type { components } from '../generated/api';
import type { PlaceMatch } from './find-places';
import { PlaceSearch } from './PlaceSearch';
import { RoutePlanningMap } from './RoutePlanningMap';
import './stop-placement.css';

type Stop = components['schemas']['Stop'];
const emptyLine: MapPoint[] = [];

function pointFrom(lat: string, lon: string): MapPoint | null {
  if (!lat.trim() || !lon.trim()) return null;
  const latitude = Number(lat),
    longitude = Number(lon);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

export function StopPlacement({
  existing,
  stops,
  line = emptyLine,
  inline,
  enabled,
  close,
  saved,
  reuse,
}: {
  existing?: Stop;
  stops: Stop[];
  line?: MapPoint[];
  inline: boolean;
  enabled: boolean;
  close: () => void;
  saved: (stop: Stop) => void;
  reuse?: (stop: Stop) => void;
}) {
  const { session } = useAuth();
  const theme = useContext(OpsAppearance);
  const [name, setName] = useState(existing?.name ?? '');
  const [archived, setArchived] = useState(existing?.archived ?? false);
  const [latitude, setLatitude] = useState(existing ? String(existing.location.latitude) : '');
  const [longitude, setLongitude] = useState(existing ? String(existing.location.longitude) : '');
  const [focus, setFocus] = useState<MapPoint | null>(existing?.location ?? null);
  const nameEdited = useRef(!!existing);
  const [picked, setPicked] = useState<PlaceMatch | null>(null);
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(false);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const point = pointFrom(latitude, longitude);
  const disabled = saving || retry;
  // About 20 metres in Greater Accra. Prefer an exact pin over a second nearby platform.
  let nearby: Stop | undefined;
  let nearest = 0.00018;
  if (point)
    for (const stop of stops) {
      if (stop.archived || stop.id === existing?.id) continue;
      const distance = Math.hypot(
        stop.location.latitude - point.latitude,
        stop.location.longitude - point.longitude,
      );
      if (distance < nearest) {
        nearest = distance;
        nearby = stop;
      }
    }
  function place(next: MapPoint) {
    if (disabled) return;
    setLatitude(next.latitude.toFixed(6));
    setLongitude(next.longitude.toFixed(6));
    setFocus(null);
    setPicked(null);
  }
  async function save() {
    if (!point || !name.trim() || !enabled) return;
    const body = { name: name.trim(), location: point, ...(existing ? { archived } : {}) };
    const signature = JSON.stringify(body);
    if (attempt.current?.body !== signature)
      attempt.current = { body: signature, key: crypto.randomUUID() };
    const header = { ...opsHeaders, 'Idempotency-Key': attempt.current.key };
    setSaving(true);
    let rejected = false;
    try {
      const response = existing
        ? await session.client.PATCH('/v1/ops/stops/{id}', {
            params: {
              path: { id: existing.id },
              header: { ...header, 'If-Match': existing.editToken },
            },
            body,
          })
        : await session.client.POST('/v1/ops/stops', { params: { header }, body });
      if (response.error) {
        const status = response.response?.status;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          rejected = true;
          setRetry(false);
          throw new Error(response.error.error.message);
        }
        throw new Error('Stop save could not be confirmed.');
      }
      if (!response.data?.data?.id) throw new Error('Stop save could not be confirmed.');
      if (mounted.current) saved(response.data.data);
    } catch (error) {
      if (rejected) throw error;
      setRetry(true);
      throw new Error(
        'Save unconfirmed. Retry the same stop or check the stop library before creating it again.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <ActionDialog
      wide
      open
      title={existing ? 'Edit stop' : inline ? 'Place a stop on this route' : 'Create stop'}
      onClose={close}
      closeAfterConfirm={false}
      onConfirm={save}
      confirmLabel={retry ? 'Retry save' : existing ? 'Save' : inline ? 'Create and add' : 'Create'}
      danger={existing && archived}
      confirmDisabled={!enabled || !point || !name.trim()}
    >
      <div className="rk-stop-editor" data-theme={theme}>
        <fieldset disabled={disabled || !enabled} className="rk-stop-fields">
          <PlaceSearch
            choose={(result) => {
              if (!nameEdited.current) setName(result.name.slice(0, 200));
              place(result);
              setPicked(result);
              setFocus(result);
            }}
          />
          <div className="route-draft-map rk-stop-map">
            <RoutePlanningMap
              stops={stops
                .filter((s) => s.id !== existing?.id && !s.archived)
                .map((s) => ({ id: s.id, label: s.name, ...s.location }))}
              vehicles={[]}
              line={line}
              framePoints={line}
              onMapClick={place}
              stopPin={
                disabled
                  ? undefined
                  : { point, onMove: place, onExistingStop: reuse ? place : undefined, focus }
              }
            />
            <p className="rk-stop-hint" role="status">
              <Location24Regular aria-hidden />
              <span>
                {picked
                  ? picked.detail + '. Check the pickup side and adjust the pin.'
                  : point
                    ? 'Drag the pin or use its arrow keys to fine-tune the stop.'
                    : 'Tap the map to place a pin or enter coordinates.'}
              </span>
            </p>
          </div>
          <div className="rk-stop-details">
            <label>
              Name
              <input
                required
                maxLength={200}
                placeholder="e.g. Madina Market entrance"
                value={name}
                onChange={(e) => {
                  nameEdited.current = !!e.target.value.trim();
                  setName(e.target.value);
                }}
              />
            </label>
            <div className="rk-stop-coordinates">
              <label>
                Latitude
                <input
                  required
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  value={latitude}
                  placeholder="5.6037"
                  onChange={(e) => {
                    setLatitude(e.target.value);
                    setPicked(null);
                    setFocus(null);
                  }}
                />
              </label>
              <label>
                Longitude
                <input
                  required
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  value={longitude}
                  placeholder="-0.1870"
                  onChange={(e) => {
                    setLongitude(e.target.value);
                    setPicked(null);
                    setFocus(null);
                  }}
                />
              </label>
              <button
                type="button"
                aria-label="Centre map on coordinates"
                title="Centre map on coordinates"
                disabled={!point}
                onClick={() => setFocus(point && { ...point })}
              >
                <MyLocation20Regular />
              </button>
            </div>
            {latitude && longitude && !point && (
              <p role="alert">
                Latitude must be between −90 and 90, longitude between −180 and 180.
              </p>
            )}
            {nearby && (
              <div className="rk-nearby-stop">
                Nearby stop · <strong>{nearby.name}</strong>
                {reuse && enabled && (
                  <button
                    type="button"
                    onClick={() => {
                      if (nearby) reuse(nearby);
                    }}
                  >
                    Use existing stop
                  </button>
                )}
              </div>
            )}
            {existing && (
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(e) => setArchived(e.target.checked)}
                />{' '}
                Archive stop
              </label>
            )}
            <p className="rk-stop-note">
              {existing
                ? 'This is a shared stop. Check the pin before changing its location.'
                : inline
                  ? 'This stop stays in the shared library even if you discard the draft.'
                  : 'This stop will be available in the shared library for all routes.'}
            </p>
            {!enabled && (
              <p role="alert">
                Stop changes are unavailable. Return to the route and check your access and draft.
              </p>
            )}
          </div>
        </fieldset>
      </div>
    </ActionDialog>
  );
}
