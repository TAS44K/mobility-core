import { MapLoading } from '../components/MapLoading';
import { NewRouteSetup } from './NewRouteSetup';
import { StopPlacement } from './StopPlacement';
import { ClearLeg, RoadSuggestion, useRoadSuggestion } from './RoadSuggestion';
import { RouteStopImport } from './RouteStopImport';
import { RoutePublicationNotice } from './RoutePublicationNotice';
import { RouteDraftNotice } from './RouteDraftNotice';
import { OpsAppearance } from '../components/OpsArtwork';
import './route-draft-editor.css';
import { RemoveDraftStop } from './RemoveDraftStop';
import { DraftStopNotice, type DraftStopNoticeState } from './DraftStopNotice';
import { AssignRoutePartner } from './AssignRoutePartner';
import { RouteDirectory } from './RouteDirectory';
import { latestPeriods, SchedulePeriod, scheduleReceipt } from './SchedulePeriod';
import {
  hasPairedService,
  operatingIssue,
  scheduleWarning,
  savedScheduleWarnings,
  WeeklyTimetable,
} from './SchedulePlanning';
import { Button, Input } from '@fluentui/react-components';
import { AddRegular, ArrowClockwiseRegular } from '@fluentui/react-icons';
import {
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { components } from '../generated/api';
import { useAuth } from '../auth/AuthContext';
import { ReviewContext } from '../components/ReviewContext';
import { Empty, ErrorState, LoadingRows, Page, Panel, StatusBadge, when } from '../components/Page';
import { useQuery } from '../hooks/useQuery';
import { opsHeaders } from '../api/session';
import {
  findInterruptedDraft,
  forgetInterruptedDraft,
  rememberInterruptedDraft,
  sameCheckpoint,
} from './interrupted-drafts';
import { accraLocalToIso } from '../api/accra-time';
import { ActionDialog } from '../components/ActionDialog';
import { buildRouteGeometry, type RoutePoint } from './routeGeometry';
import { FareJourneyFields, type FareJourney } from './FareJourneyFields';
import { ReasonField } from '../components/ReasonField';

type Route = components['schemas']['Route'];
type Stop = components['schemas']['Stop'];
type Pattern = components['schemas']['Pattern'];
type PatternVersion = components['schemas']['PatternVersion'];
type WorkingDraft = components['schemas']['RouteDraftState'];
// Moving the camera or looking at another leg does not edit the route.
function draftContents(draft?: WorkingDraft | null) {
  return JSON.stringify([
    draft?.stopIds.map((id, i) => [id, draft.stopNames?.[i]?.trim() || null]) ?? [],
    draft?.legs.map(({ waypoints, reviewed }) => [waypoints, reviewed]) ?? [],
    draft?.waypointLatitude ?? '',
    draft?.waypointLongitude ?? '',
  ]);
}
type Checkpoint = components['schemas']['RouteDraftCheckpoint'];
type Schedule = components['schemas']['Schedule'];
type ScheduleAttempt = { key: string; body: components['schemas']['ScheduleInput'] };
type CommuteSlot = components['schemas']['CommuteSlot'];
type Fare = components['schemas']['Fare'];
type PlanPricing = components['schemas']['PlanPricing'];
type TabName = 'routes' | 'stops' | 'patterns' | 'schedules' | 'fares' | 'pricing' | 'slots';
import { SetupRouteMap } from './RoutePlanningMap';
const networkSections: { title: string; tabs: { value: TabName; label: string }[] }[] = [
  {
    title: 'Build the route',
    tabs: [
      { value: 'routes', label: 'Routes' },
      { value: 'stops', label: 'Stops' },
      { value: 'patterns', label: 'Directions & stops' },
      { value: 'schedules', label: 'Departures' },
    ],
  },
  {
    title: 'Set the offer',
    tabs: [
      { value: 'fares', label: 'Fares' },
      { value: 'slots', label: 'Capacity' },
    ],
  },
];
const networkHelp: Record<TabName, string> = {
  routes: 'Start with a corridor. A route alone does not create bookable service.',
  stops:
    'Stops are shared across routes. Add pickup and drop-off points before building each direction.',
  patterns: 'Publish the stop order and route shape for outbound and return travel.',
  schedules: 'Set effective dates, weekdays and departure times for each direction.',
  fares: 'Publish fares for the exact pickup and drop-off pairs used in offers.',
  slots: 'Set commute capacity before promising a recurring place.',
  pricing:
    'Older plan settings remain available here; current subscriptions are priced in each offer.',
};
type DialogKind =
  | 'route-create'
  | 'route-edit'
  | 'stop-create'
  | 'stop-edit'
  | 'pattern-create'
  | 'version-create'
  | 'version-publish'
  | 'schedule-create'
  | 'fare-create'
  | 'pricing-edit'
  | 'slot-create'
  | 'slot-retire';

const weekdays = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [7, 'Sun'],
] as const;

function today() {
  return new Date().toISOString().slice(0, 10);
}

function toIso(value: string) {
  return accraLocalToIso(value);
}

export function Network() {
  const { session, account } = useAuth();
  const readOnlyPreview = useContext(ReviewContext);
  const canManagePricing = account?.role === 'admin' && account.isSuperadmin === true;
  const rights = useQuery(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/audit/access-options', {
        params: { header: opsHeaders },
        signal,
      });
      if (result.error) throw Error(result.error.error.message);
      return result.data.data.routePermissions;
    },
    [session, account?.id],
    !readOnlyPreview,
  );
  const canDraft =
    !rights.error &&
    !!rights.data?.some((p) => p.scope === 'edit_route_drafts' && p.currentAccess === 'granted');
  const canPublish =
    !rights.error &&
    !!rights.data?.some((p) => p.scope === 'publish_routes' && p.currentAccess === 'granted');
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('step');
  const tab: TabName = [
    'routes',
    'stops',
    'patterns',
    'schedules',
    'fares',
    'pricing',
    'slots',
  ].includes(requestedTab ?? '')
    ? (requestedTab as TabName)
    : 'routes';
  const workspaceRouteId = params.get('route') ?? '';
  const setTab = (value: TabName) => {
    const next = new URLSearchParams(params);
    next.set('step', value);
    setParams(next);
  };
  const chooseRoute = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set('route', id);
    else next.delete('route');
    next.delete('pattern');
    setDialog(null);
    setSelectedVersion(null);
    setParams(next);
  };
  const setSelectedPattern = (pattern: Pattern) => {
    const next = new URLSearchParams(params);
    next.set('pattern', pattern.id);
    setSelectedVersion(null);
    setParams(next);
  };
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [period, setPeriod] = useState<Schedule | null>(null);
  const [periodNotice, setPeriodNotice] = useState('');
  const [copyingSchedule, setCopyingSchedule] = useState(false);
  const departureEdited = useRef(false);
  const [creatingSchedule, setCreatingSchedule] = useState(false);
  // Keep an unanswered create tied to the original operator and route across dialog closes.
  const [scheduleAttempts, setScheduleAttempts] = useState<Record<string, ScheduleAttempt>>({});
  const scheduleScope = JSON.stringify([account?.id, workspaceRouteId]);
  const pendingSchedule = scheduleAttempts[scheduleScope];

  const patternParam = params.get('pattern');
  useEffect(() => {
    setDialog(null);
    setPeriod(null);
    setPeriodNotice('');
  }, [workspaceRouteId, tab, patternParam]);
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null);
  const [versionSelection, setSelectedVersion] = useState<PatternVersion | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<CommuteSlot | null>(null);
  const [selectedPricing, setSelectedPricing] = useState<PlanPricing | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [acceptsDriverRequests, setAcceptsDriverRequests] = useState(false);
  const [archived, setArchived] = useState(false);
  const [placingStop, setPlacingStop] = useState(false);
  const [routeId, setRouteId] = useState('');
  const [fareJourney, setFareJourney] = useState<FareJourney | null>(null);
  const [direction, setDirection] = useState<'outbound' | 'return'>('outbound');
  const [versionStops, setVersionStops] = useState<string[]>([]);
  const [stopNames, setStopNames] = useState<(string | null)[]>([]);
  const [routeWaypoints, setRouteWaypoints] = useState<Record<number, RoutePoint[]>>({});
  const [confirmedSegments, setConfirmedSegments] = useState<number[]>([]);
  const [activeSegment, setActiveSegment] = useState(0);
  const [removalMessage, setRemovalMessage] = useState('');
  const [removalIndex, setRemovalIndex] = useState<number | null>(null);
  const [savedVersion, setSavedVersion] = useState<{
    route: string;
    version: PatternVersion;
  } | null>(null);
  const [publication, setPublication] = useState<{
    version: PatternVersion;
    route: Route;
    direction: string;
    reason: string;
  } | null>(null);
  const publishRequest = useRef<{ payload: string; key: string } | null>(null);
  const [newRouteStep, setNewRouteStep] = useState<'confirm' | 'form' | 'configure'>('confirm');
  const [pendingRoute, setPendingRoute] = useState<{
    key: string;
    body: { name: string; description: string; acceptsDriverRequests: boolean };
  } | null>(null);
  const draftRequest = useRef<{ payload: string; key: string; saved?: PatternVersion } | null>(
    null,
  );
  // Pin even an empty checkpoint. A later read must never rebase local edits
  // onto a draft saved by another tab.
  const [editorBase, setEditorBase] = useState<Checkpoint | null>(null);
  const editorRevision = editorBase?.draft ? editorBase.revision : null;
  const appearance = useContext(OpsAppearance);
  const [savedContents, setSavedContents] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [expandedMap, setExpandedMap] = useState(false);
  const mapToggle = useRef<HTMLButtonElement>(null);
  const [checkpointState, setCheckpointState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [checkpointError, setCheckpointError] = useState('');
  const checkpointRequest = useRef<{ payload: string; key: string } | null>(null);
  const [initialCamera, setInitialCamera] = useState<WorkingDraft['camera']>(null);
  const draftCamera = useRef<WorkingDraft['camera']>(null);
  const saveInFlight = useRef(false);
  const editorGeneration = useRef(0);
  const [importOpen, setImportOpen] = useState(false);
  const [stopNotice, setStopNotice] = useState<DraftStopNoticeState | null>(null);
  const [noticeStopName, setNoticeStopName] = useState('');
  const [nextStopId, setNextStopId] = useState('');
  const [waypointLatitude, setWaypointLatitude] = useState('');
  const [waypointLongitude, setWaypointLongitude] = useState('');
  const unsavedDraft =
    dialog === 'version-create' && savedContents !== draftContents(workingDraft());
  useEffect(() => {
    if (!unsavedDraft) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsavedDraft]);
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [effectiveTo, setEffectiveTo] = useState('');
  const [reason, setReason] = useState('');
  const [patternVersionId, setPatternVersionId] = useState('');
  const [serviceWindow, setServiceWindow] = useState<'morning' | 'evening'>('morning');
  const [runningTime, setRunningTime] = useState('');
  const [localDeparture, setLocalDeparture] = useState('06:30');
  const [selectedWeekdays, setSelectedWeekdays] = useState([1, 2, 3, 4, 5]);
  const [amountGhs, setAmountGhs] = useState('6');
  const [ridesPerPeriod, setRidesPerPeriod] = useState(44);
  const [priceMultiplierBp, setPriceMultiplierBp] = useState(10000);
  const [takeRateBp, setTakeRateBp] = useState(0);
  const [creditPerRideGhs, setCreditPerRideGhs] = useState('0');
  const [note, setNote] = useState('');
  const [outboundScheduleId, setOutboundScheduleId] = useState('');
  const [returnScheduleId, setReturnScheduleId] = useState('');
  const [outboundPickup, setOutboundPickup] = useState('');
  const [outboundDropoff, setOutboundDropoff] = useState('');
  const [returnPickup, setReturnPickup] = useState('');
  const [returnDropoff, setReturnDropoff] = useState('');

  const query = useQuery<{
    routes: Route[];
    stops: Stop[];
    patterns: Pattern[];
    schedules: Schedule[];
    slots: CommuteSlot[];
  }>(
    async (signal) => {
      const list = async <T,>(
        path:
          | '/v1/ops/routes'
          | '/v1/ops/stops'
          | '/v1/ops/route-patterns'
          | '/v1/ops/service-schedules'
          | '/v1/ops/commute-slots',
      ): Promise<T[]> => {
        const rows: T[] = [];
        let cursor: string | undefined;
        const seen = new Set<string>();
        for (let page = 0; page < 50; page++) {
          const response = await session.client.GET(path, {
            params: { query: { limit: 200, ...(cursor ? { cursor } : {}) }, header: opsHeaders },
            signal,
          });
          if (response.error) throw new Error(response.error.error.message);
          if (!response.data)
            throw new Error('The network workspace returned an incomplete response.');
          const data = response.data as { data: T[]; page?: { nextCursor: string | null } };
          rows.push(...data.data);
          cursor = data.page?.nextCursor ?? undefined;
          if (!cursor) return rows;
          if (seen.has(cursor))
            throw new Error('The network catalogue could not advance. Refresh to try again.');
          seen.add(cursor);
        }
        throw new Error(
          'The network catalogue exceeds 50 pages. Contact support before making setup decisions.',
        );
      };
      const [routes, stops, patterns, schedules, slots] = await Promise.all([
        list<Route>('/v1/ops/routes'),
        list<Stop>('/v1/ops/stops'),
        list<Pattern>('/v1/ops/route-patterns'),
        list<Schedule>('/v1/ops/service-schedules'),
        list<CommuteSlot>('/v1/ops/commute-slots'),
      ]);
      return { routes, stops, patterns, schedules, slots };
    },
    [session],
  );

  const selectedRoute = query.data?.routes.find((route) => route.id === workspaceRouteId) ?? null;
  const routePatterns =
    query.data?.patterns.filter((pattern) => pattern.routeId === workspaceRouteId) ?? [];
  const selectedPattern = routePatterns.find((pattern) => pattern.id === patternParam) ?? null;
  const workingPatternId = selectedPattern?.id;
  const checkpoint = useQuery<Checkpoint>(
    async (signal) => {
      const result = await session.client.GET('/v1/ops/route-patterns/{id}/working-draft', {
        params: { path: { id: workingPatternId! }, header: opsHeaders },
        signal,
      });
      if (result.error) throw new Error(result.error.error.message);
      return result.data.data;
    },
    [session, workingPatternId],
    !!workingPatternId && tab === 'patterns',
  );
  const currentCheckpoint =
    checkpoint.data?.patternId === workingPatternId && !checkpoint.error ? checkpoint.data : null;
  const interrupted =
    account && currentCheckpoint
      ? findInterruptedDraft(session, currentCheckpoint.patternId)
      : null;
  const recoverable =
    interrupted && currentCheckpoint && sameCheckpoint(interrupted.base, currentCheckpoint)
      ? interrupted.draft
      : null;
  const draftConflict =
    dialog === 'version-create' &&
    !!currentCheckpoint &&
    (editorBase ? !sameCheckpoint(editorBase, currentCheckpoint) : !!currentCheckpoint.draft);
  // A successful version save consumes its working draft. Only bind the
  // continuing editor to an empty checkpoint, never to someone else's edits.
  useEffect(() => {
    if (dialog === 'version-create' && !editorBase && currentCheckpoint && !currentCheckpoint.draft)
      setEditorBase(currentCheckpoint);
  }, [dialog, editorBase, currentCheckpoint]);
  // Save a snapshot only when the operator actually leaves the step. A
  // cancelled or saved dialog clears the callback before navigation.
  const onLeave = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    onLeave.current = null;
    const patternId = targets.pattern?.id;
    if (!account || !patternId || !unsavedDraft || patternId !== workingPatternId) return;
    onLeave.current = () => {
      rememberInterruptedDraft(session, account.id, patternId, {
        base: editorBase,
        draft: workingDraft(draftCamera.current),
      });
    };
  });
  useLayoutEffect(() => () => onLeave.current?.(), [workspaceRouteId, patternParam, tab]);
  const selectedVersion =
    versionSelection?.patternId === selectedPattern?.id ? versionSelection : null;
  const routeSchedules = useMemo(() => {
    const routePatternIds = new Set(
      query.data?.patterns.filter((p) => p.routeId === workspaceRouteId).map((p) => p.id),
    );
    return query.data?.schedules.filter((s) => routePatternIds.has(s.patternId)) ?? [];
  }, [query.data, workspaceRouteId]);
  const scheduleWarnings = useMemo(
    () => (tab === 'schedules' ? savedScheduleWarnings(routeSchedules) : null),
    [routeSchedules, tab],
  );
  const routeSlots = query.data?.slots.filter((slot) => slot.routeId === workspaceRouteId) ?? [];
  const [targets, setTargets] = useState<{
    route: Route | null;
    pattern: Pattern | null;
    version: PatternVersion | null;
  }>({ route: null, pattern: null, version: null });
  const pricingQuery = useQuery<PlanPricing[]>(
    async (signal) => {
      const response = await session.client.GET('/v1/ops/plan-pricing', {
        params: { query: { limit: 10 }, header: opsHeaders },
        signal,
      });
      if (response.error) throw new Error(response.error.error.message);
      return response.data.data;
    },
    [session],
    tab === 'pricing',
  );
  const versionQuery = useQuery<PatternVersion[]>(
    async (signal) => {
      if (!selectedPattern) return [];
      const { data, error } = await session.client.GET('/v1/ops/route-patterns/{id}/versions', {
        params: {
          path: { id: selectedPattern.id },
          query: { limit: 200 },
          header: opsHeaders,
        },
        signal,
      });
      if (error) throw new Error(error.error.message);
      return data.data;
    },
    [session, selectedPattern?.id],
  );

  const versionDetailQuery = useQuery<PatternVersion | null>(
    async (signal) => {
      if (!selectedPattern || !selectedVersion) return null;
      const { data, error } = await session.client.GET(
        '/v1/ops/route-patterns/{id}/versions/{versionId}',
        {
          params: {
            path: { id: selectedPattern.id, versionId: selectedVersion.id },
            header: opsHeaders,
          },
          signal,
        },
      );
      if (error) throw new Error(error.error.message);
      return data.data;
    },
    [session, selectedPattern?.id, selectedVersion?.id],
  );

  const fareQuery = useQuery<{ routeId: string; fares: Fare[] }>(
    async (signal) => {
      const fares: Fare[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const response = await session.client.GET('/v1/ops/routes/{id}/fares', {
          params: {
            path: { id: workspaceRouteId },
            query: { limit: 200, ...(cursor ? { cursor } : {}) },
            header: opsHeaders,
          },
          signal,
        });
        if (response.error) throw new Error(response.error.error.message);
        if (!response.data) throw new Error('The fare history returned an incomplete response.');
        fares.push(...response.data.data);
        cursor = response.data.page?.nextCursor ?? undefined;
        if (!cursor) return { routeId: workspaceRouteId, fares };
        if (seen.has(cursor))
          throw new Error('The fare history could not advance. Refresh to try again.');
        seen.add(cursor);
      }
      throw new Error(
        'The fare history exceeds 50 pages. Contact support before making setup decisions.',
      );
    },
    [session, workspaceRouteId],
    Boolean(selectedRoute),
  );
  const routeFares = fareQuery.data?.routeId === workspaceRouteId ? fareQuery.data.fares : null;

  const routeById = useMemo(
    () => new Map(query.data?.routes.map((route) => [route.id, route])),
    [query.data?.routes],
  );
  const patternById = useMemo(
    () => new Map(query.data?.patterns.map((pattern) => [pattern.id, pattern])),
    [query.data?.patterns],
  );
  const extendable = useMemo(
    () => latestPeriods(query.data?.schedules ?? []),
    [query.data?.schedules],
  );
  // A replay can still create a departure on a superseded version if the
  // original request never arrived. Require a review instead of resending it.
  const supersededAttempt =
    !!pendingSchedule &&
    !!selectedRoute &&
    !query.loading &&
    !query.error &&
    !routePatterns.some((p) => p.publishedVersionId === pendingSchedule.body.patternVersionId);
  const clearAttempt = () =>
    setScheduleAttempts((current) => {
      const next = { ...current };
      delete next[scheduleScope];
      return next;
    });
  const scheduleBlocker =
    readOnlyPreview || account?.role !== 'admin'
      ? 'Schedules are read-only in this view.'
      : selectedRoute?.archived
        ? 'Archived routes cannot be scheduled.'
        : !routePatterns.some((pattern) => pattern.publishedVersionId)
          ? 'Publish a direction in Directions & stops before creating a schedule.'
          : '';
  const currentSchedule = (row: Schedule) =>
    !!row.patternVersionId &&
    !!selectedRoute &&
    patternById.get(row.patternId)?.routeId === selectedRoute.id &&
    patternById.get(row.patternId)?.publishedVersionId === row.patternVersionId;
  const periodReason = (row: Schedule) => {
    if (!currentSchedule(row)) return 'Previous route version. Use the published direction.';
    if (!row.effectiveTo) return 'Ongoing service already covers future dates.';
    if (!row.departureId) return 'Departure details unavailable. Refresh and try again.';
    if (!extendable.has(row.id)) return 'A later period exists for this departure.';
    return '';
  };
  const canAddPeriod = (row: Schedule) => !scheduleBlocker && canPublish && !periodReason(row);
  const scheduleIssue =
    dialog === 'schedule-create' && !pendingSchedule
      ? operatingIssue(effectiveFrom, effectiveTo || null, selectedWeekdays)
      : '';
  const scheduleNote =
    dialog === 'schedule-create'
      ? scheduleWarning(
          {
            patternVersionId,
            serviceWindow,
            localDeparture,
            weekdays: selectedWeekdays,
            effectiveFrom,
            effectiveTo: effectiveTo || null,
          },
          routeSchedules,
        )
      : '';
  const draftStops = useMemo(
    () =>
      versionStops
        .map((id, index) => {
          const stop = query.data?.stops.find((stop) => stop.id === id);
          const name = stopNames[index]?.trim();
          return stop && name ? { ...stop, name } : stop;
        })
        .filter((stop): stop is Stop => Boolean(stop)),
    [versionStops, stopNames, query.data?.stops],
  );
  const availableStops = query.data?.stops.filter((stop) => !stop.archived) ?? [];
  const chosenStop = availableStops.find((stop) => stop.id === nextStopId);
  function keepEditing() {
    setDiscardOpen(false);
    // A backdrop click leaves no focused control for the native dialog to restore.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        mapToggle.current?.focus({ preventScroll: true });
    });
  }

  function addDraftStop(allowRepeat = false, candidate = chosenStop) {
    if (!candidate) {
      setStopNotice('required');
      return;
    }
    setNoticeStopName(candidate.name);
    if (!allowRepeat && versionStops.includes(candidate.id)) {
      setNextStopId(candidate.id);
      setStopNotice('duplicate');
      return;
    }
    // Appending a stop only creates a new leg. Existing endpoints are unchanged.
    if (!waypointLatitude && !waypointLongitude)
      setActiveSegment(Math.max(0, versionStops.length - 1));
    setVersionStops((current) => [...current, candidate.id]);
    setStopNames((current) => [...current, null]);
    setNextStopId('');
    setRemovalMessage('');
    setStopNotice('added');
  }
  function removeOccurrence(index: number) {
    // The legs touching the removed occurrence lose their endpoints. Later legs shift left.
    const points: Record<number, RoutePoint[]> = {};
    const reviewed: number[] = [];
    for (let leg = 0; leg < versionStops.length - 1; leg++) {
      if (leg === index - 1 || leg === index) continue;
      const next = leg < index ? leg : leg - 1;
      if (routeWaypoints[leg]) points[next] = routeWaypoints[leg];
      if (confirmedSegments.includes(leg)) reviewed.push(next);
    }
    setVersionStops((current) => current.filter((_, i) => i !== index));
    setStopNames((current) => current.filter((_, i) => i !== index));
    setRouteWaypoints(points);
    setConfirmedSegments(reviewed);
    setActiveSegment(Math.max(0, Math.min(index - 1, versionStops.length - 3)));
    setRemovalMessage(draftStops[index].name + ' removed. Review the revised stop sequence.');
    setRemovalIndex(null);
  }
  const draftLine = useMemo(() => {
    if (!draftStops.length) return [];
    const points: RoutePoint[] = [draftStops[0].location];
    for (let segment = 0; segment < draftStops.length - 1; segment += 1)
      points.push(...(routeWaypoints[segment] ?? []), draftStops[segment + 1].location);
    return points;
  }, [draftStops, routeWaypoints]);

  const addingToDraft = dialog === 'version-create' && placingStop;
  const editingStop = dialog === 'stop-edit';
  const showPlacement = addingToDraft || editingStop || dialog === 'stop-create';
  const canAppend =
    canDraft && !draftConflict && checkpointState !== 'saving' && versionStops.length < 500;
  const legPoints = routeWaypoints[activeSegment];
  const road = useRoadSuggestion(
    dialog === 'version-create' &&
      !addingToDraft &&
      !draftConflict &&
      draftStops.length === versionStops.length &&
      !confirmedSegments.includes(activeSegment) &&
      !legPoints?.length &&
      !waypointLatitude &&
      !waypointLongitude,
    activeSegment,
    10000 - draftLine.length,
    draftStops[activeSegment],
    draftStops[activeSegment + 1],
  );
  const previewEdge = road.line
    ? draftStops
        .slice(0, activeSegment)
        .reduce((i, _, index) => i + 1 + (routeWaypoints[index]?.length ?? 0), 0)
    : undefined;
  const finishPlacement = (stop?: Stop, reuse = false) => {
    if (stop && !reuse) {
      query.setData(
        (catalog) =>
          catalog && {
            ...catalog,
            stops: catalog.stops.some((s) => s.id === stop.id)
              ? catalog.stops.map((s) => (s.id === stop.id ? stop : s))
              : [...catalog.stops, stop],
          },
      );
    }
    if (addingToDraft) {
      setPlacingStop(false);
      if (stop) addDraftStop(false, stop);
      else setInitialCamera(draftCamera.current);
    } else {
      if (stop) setSelectedStop(stop);
      setDialog(null);
    }
  };

  const startDialog = (kind: DialogKind, targetRoute = selectedRoute) => {
    editorGeneration.current++;
    setPlacingStop(false);
    road.request();
    setTargets({ route: targetRoute, pattern: selectedPattern, version: selectedVersion });
    setDialog(kind);
    setReason('');
    setNote('');
    if (kind === 'route-create') {
      setNewRouteStep(pendingRoute ? 'form' : 'confirm');
      setName(pendingRoute?.body.name ?? '');
      setDescription(pendingRoute?.body.description ?? '');
      setAcceptsDriverRequests(pendingRoute?.body.acceptsDriverRequests ?? false);
      setArchived(false);
    } else if (kind === 'route-edit' && targetRoute) {
      setName(targetRoute.name);
      setDescription(targetRoute.description ?? '');
      setAcceptsDriverRequests(targetRoute.acceptsDriverRequests);
      setArchived(targetRoute.archived);
    } else if (kind === 'pattern-create') {
      setRouteId(workspaceRouteId);
      setDirection('outbound');
    } else if (kind === 'version-create') {
      setStopNotice(null);
      setRemovalIndex(null);
      setRemovalMessage('');
      draftRequest.current = null;
      setImportOpen(false);
      const saved = recoverable ?? currentCheckpoint?.draft;
      if (recoverable && selectedPattern) forgetInterruptedDraft(session, selectedPattern.id);
      setSavedContents(draftContents(currentCheckpoint?.draft));
      setExpandedMap(false);
      setDiscardOpen(false);
      setSavedVersion(null);
      setEditorBase(currentCheckpoint);
      setCheckpointState('idle');
      setCheckpointError('');
      checkpointRequest.current = null;
      setInitialCamera(saved?.camera ?? null);
      draftCamera.current = saved?.camera ?? null;
      setVersionStops(saved?.stopIds ?? []);
      setStopNames(saved?.stopNames ?? saved?.stopIds.map(() => null) ?? []);
      setRouteWaypoints(
        Object.fromEntries((saved?.legs ?? []).map((leg, i) => [i, leg.waypoints])),
      );
      setConfirmedSegments((saved?.legs ?? []).flatMap((leg, i) => (leg.reviewed ? [i] : [])));
      setActiveSegment(saved?.activeLeg ?? 0);
      setNextStopId(saved?.selectedStopId ?? '');
      setWaypointLatitude(saved?.waypointLatitude ?? '');
      setWaypointLongitude(saved?.waypointLongitude ?? '');
    } else if (kind === 'version-publish') {
      publishRequest.current = null;
      setEffectiveFrom(new Date().toISOString().slice(0, 16));
    } else if (kind === 'schedule-create') {
      setPeriodNotice('');
      prepareSchedule();
    } else if (kind === 'fare-create') {
      setRouteId(workspaceRouteId);
      setAmountGhs('');
      setFareJourney(null);
      setEffectiveFrom(new Date().toISOString().slice(0, 16));
    } else if (kind === 'pricing-edit' && selectedPricing) {
      setRidesPerPeriod(selectedPricing.ridesPerPeriod);
      setPriceMultiplierBp(selectedPricing.priceMultiplierBp);
      setTakeRateBp(selectedPricing.takeRateBp);
      setCreditPerRideGhs(String(selectedPricing.creditPerRide.amountMinor / 100));
    } else if (kind === 'slot-create') {
      setRouteId(workspaceRouteId);
      setEffectiveFrom(today());
    }
  };

  function prepareSchedule(source?: Schedule) {
    const saved = pendingSchedule?.body;
    const fields = saved ?? source;
    setCopyingSchedule(!saved && !!source);
    departureEdited.current = !!fields;
    setRunningTime(fields?.plannedDurationMinutes?.toString() ?? '');
    setPatternVersionId(fields?.patternVersionId ?? '');
    setServiceWindow(fields?.serviceWindow ?? 'morning');
    setLocalDeparture(fields?.localDeparture ?? '06:30');
    setSelectedWeekdays(fields ? [...fields.weekdays] : [1, 2, 3, 4, 5]);
    setEffectiveFrom(saved?.effectiveFrom ?? (source ? '' : today()));
    setEffectiveTo(saved?.effectiveTo ?? '');
  }

  const refreshAll = () => {
    rights.retry();
    query.retry();
    versionQuery.retry();
    versionDetailQuery.retry();
    fareQuery.retry();
    pricingQuery.retry();
  };

  const actionLabel: Record<TabName, string> = {
    routes: 'New route',
    stops: 'New stop',
    patterns: 'New pattern',
    schedules: 'New schedule',
    fares: 'New fare',
    pricing: 'Edit plan',
    slots: 'New slot',
  };
  const actionKind: Record<TabName, DialogKind> = {
    routes: 'route-create',
    stops: 'stop-create',
    patterns: 'pattern-create',
    schedules: 'schedule-create',
    fares: 'fare-create',
    pricing: 'pricing-edit',
    slots: 'slot-create',
  };

  const serviceDate = today();
  const pairedDepartures = useMemo(
    () => hasPairedService(routeSchedules, patternById, serviceDate),
    [routeSchedules, patternById, serviceDate],
  );

  const setupChecks = selectedRoute
    ? ([
        { step: 'routes', label: 'Route active', value: !selectedRoute.archived },
        {
          step: 'patterns',
          label: 'Both directions published',
          value: (['outbound', 'return'] as const).every((direction) =>
            routePatterns.some(
              (pattern) => pattern.direction === direction && pattern.publishedVersionId,
            ),
          ),
        },
        {
          step: 'schedules',
          label: 'Morning and evening departures in opposite directions',
          value: pairedDepartures,
        },
        {
          step: 'fares',
          label: 'Current stop-pair fares in both directions',
          value:
            fareQuery.loading || fareQuery.error || !routeFares
              ? null
              : (['outbound', 'return'] as const).every((direction) =>
                  routeFares?.some(
                    (fare) =>
                      routePatterns.some(
                        (pattern) =>
                          pattern.direction === direction &&
                          pattern.publishedVersionId === fare.patternVersionId,
                      ) &&
                      new Date(fare.effectiveFrom).getTime() <= Date.now() &&
                      (!fare.effectiveTo || new Date(fare.effectiveTo).getTime() > Date.now()),
                  ),
                ),
        },
        {
          step: 'slots',
          label: 'Available commute capacity',
          value: routeSlots.some((slot) => slot.state === 'available'),
        },
      ] as const)
    : [];
  return (
    <>
      {rights.error && (
        <ErrorState message="Could not load your route permissions." retry={rights.retry} />
      )}
      {!requestedTab ? (
        <RouteDirectory
          query={query}
          add={canDraft ? (source) => startDialog('route-create', source) : undefined}
          edit={canPublish ? (route) => startDialog('route-edit', route) : undefined}
        />
      ) : (
        <Page
          className="rk-route-setup"
          title="Route setup"
          description="Set up routes, departures, fares and capacity before sending offers."
          actions={
            <>
              <Link
                className="rk-back-to-routes"
                to={
                  workspaceRouteId
                    ? '/network?route=' + encodeURIComponent(workspaceRouteId)
                    : '/network'
                }
              >
                <span aria-hidden="true">←</span> Back to routes
              </Link>
              <Button icon={<ArrowClockwiseRegular />} onClick={refreshAll}>
                Refresh
              </Button>
              {tab !== 'pricing' &&
                (canDraft || !['routes', 'stops', 'patterns'].includes(tab)) && (
                  <Button
                    appearance="primary"
                    icon={<AddRegular />}
                    disabled={
                      (tab === 'fares' && !canManagePricing) ||
                      (tab === 'schedules' &&
                        (!!scheduleBlocker ||
                          supersededAttempt ||
                          query.loading ||
                          !!query.error)) ||
                      (!['routes', 'stops'].includes(tab) && !selectedRoute)
                    }
                    onClick={() => startDialog(actionKind[tab])}
                  >
                    {actionLabel[tab]}
                  </Button>
                )}
            </>
          }
        >
          <div className="filter-bar route-workspace-selector">
            <label>
              Working route
              <select
                value={workspaceRouteId}
                onChange={(event) => chooseRoute(event.target.value)}
              >
                <option value="">Choose a route</option>
                {query.data?.routes.map((route) => (
                  <option key={route.id} value={route.id}>
                    {route.name}
                    {route.archived ? ' (archived)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {selectedRoute && !query.error && (
              <details
                className="route-readiness"
                aria-label="Route setup checklist"
                key={workspaceRouteId + tab}
              >
                <summary>
                  <strong>Setup checklist</strong>
                  <span>
                    {setupChecks.filter((check) => check.value === true).length} of{' '}
                    {setupChecks.length} configured
                  </span>
                </summary>
                <div className="route-readiness-grid">
                  <p className="muted">
                    Setup checks help you review this route. Offers still use each rider's agreed
                    terms.
                  </p>
                  {setupChecks.map((item) => (
                    <button type="button" key={item.step} onClick={() => setTab(item.step)}>
                      <span>{item.label}</span>
                      <strong>
                        {item.value === null ? 'Unavailable' : item.value ? 'Configured' : 'Review'}
                      </strong>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
          <nav className="network-workflow" aria-label="Route setup">
            <label className="network-step-picker">
              Setup step
              <select value={tab} onChange={(event) => setTab(event.target.value as TabName)}>
                {networkSections.map((section) => (
                  <optgroup label={section.title} key={section.title}>
                    {section.tabs.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="pricing">Legacy plan pricing</option>
              </select>
            </label>
            {networkSections.map((section) => (
              <div className="network-workflow-group" key={section.title}>
                <span>{section.title}</span>
                <div>
                  {section.tabs.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={tab === item.value ? 'active' : ''}
                      aria-current={tab === item.value ? 'step' : undefined}
                      onClick={() => setTab(item.value)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </nav>
          <details className="network-advanced" open={tab === 'pricing' || undefined}>
            <summary>Advanced and previous settings</summary>
            <Button onClick={() => setTab('pricing')}>Legacy plan pricing</Button>
          </details>
          <p className="network-workflow-help">
            {!canManagePricing && (tab === 'fares' || tab === 'pricing')
              ? 'Only superadmins can publish fares or edit plan pricing. You can still review existing prices.'
              : networkHelp[tab]}
          </p>

          {query.error && <ErrorState message={query.error} retry={query.retry} />}
          {!query.loading &&
            !query.error &&
            !selectedRoute &&
            ['patterns', 'schedules', 'fares', 'slots'].includes(tab) && (
              <Empty>Choose a working route above to configure this step.</Empty>
            )}
          {!query.error && tab === 'routes' && (
            <div className="split-grid network-grid">
              <Panel title="Corridors">
                <TableState loading={query.loading} empty={!query.data?.routes.length}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Patterns</th>
                        <th>Driver requests</th>
                        <th>State</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {query.data?.routes.map((route) => (
                        <tr
                          key={route.id}
                          className={selectedRoute?.id === route.id ? 'selected-row' : ''}
                        >
                          <td data-label="Name">
                            <strong>{route.name}</strong>
                            <div className="muted">{route.description || 'No description'}</div>
                          </td>
                          <td data-label="Patterns">{route.patternIds?.length ?? '—'}</td>
                          <td data-label="Driver requests">
                            {route.acceptsDriverRequests ? 'Open' : 'Closed'}
                          </td>
                          <td data-label="State">
                            <StatusBadge value={route.archived ? 'archived' : 'active'} />
                          </td>
                          <td>
                            <Button appearance="subtle" onClick={() => chooseRoute(route.id)}>
                              Select
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableState>
                {selectedRoute && (
                  <div className="inline-actions">
                    <strong>{selectedRoute.name}</strong>
                    {canPublish && (
                      <Button onClick={() => startDialog('route-edit')}>Edit route</Button>
                    )}
                    <AssignRoutePartner
                      key={selectedRoute.id}
                      route={selectedRoute}
                      saved={query.retry}
                    />
                  </div>
                )}
              </Panel>
              <NetworkMap
                stops={query.data?.stops ?? []}
                routes={query.data?.routes.length ?? 0}
                loading={query.loading && !query.data}
              />
            </div>
          )}

          {!query.error && tab === 'stops' && (
            <div className="split-grid network-grid">
              <Panel title="Shared stop library">
                <TableState loading={query.loading} empty={!query.data?.stops.length}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Coordinates</th>
                        <th>State</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {query.data?.stops.map((stop) => (
                        <tr
                          key={stop.id}
                          className={selectedStop?.id === stop.id ? 'selected-row' : ''}
                        >
                          <td data-label="Name">
                            <strong>{stop.name}</strong>
                          </td>
                          <td data-label="Coordinates" className="mono">
                            {stop.location.latitude.toFixed(5)},{' '}
                            {stop.location.longitude.toFixed(5)}
                          </td>
                          <td data-label="State">
                            <StatusBadge value={stop.archived ? 'archived' : 'active'} />
                          </td>
                          <td>
                            <Button appearance="subtle" onClick={() => setSelectedStop(stop)}>
                              Select
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableState>
                {selectedStop && (
                  <div className="inline-actions">
                    <strong>{selectedStop.name}</strong>
                    {canPublish && (
                      <Button onClick={() => startDialog('stop-edit')}>Edit stop</Button>
                    )}
                  </div>
                )}
              </Panel>
              <NetworkMap
                stops={query.data?.stops ?? []}
                routes={query.data?.routes.length ?? 0}
                loading={query.loading && !query.data}
              />
            </div>
          )}

          {!query.error && selectedRoute && tab === 'patterns' && (
            <div className="split-grid network-grid">
              <Panel title="Directional patterns">
                <TableState loading={query.loading} empty={!routePatterns.length}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Route</th>
                        <th>Direction</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {routePatterns.map((pattern) => (
                        <tr
                          key={pattern.id}
                          className={selectedPattern?.id === pattern.id ? 'selected-row' : ''}
                        >
                          <td data-label="Route">
                            {routeById.get(pattern.routeId)?.name ?? pattern.routeId}
                          </td>
                          <td data-label="Direction">
                            <StatusBadge value={pattern.direction} />
                          </td>
                          <td data-label="Status">
                            {pattern.publishedVersionId ? 'Live' : 'Draft only'}
                          </td>
                          <td>
                            <Button
                              appearance="subtle"
                              onClick={() => {
                                setSelectedPattern(pattern);
                                setSelectedVersion(null);
                              }}
                            >
                              Open
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableState>
              </Panel>
              <Panel
                title={
                  selectedPattern ? `${selectedPattern.direction} versions` : 'Pattern versions'
                }
                action={
                  selectedPattern && canDraft ? (
                    <div className="inline-actions">
                      <Button
                        disabled={checkpoint.loading || (!currentCheckpoint && !checkpoint.error)}
                        onClick={() => startDialog('version-create')}
                      >
                        {recoverable
                          ? 'Resume unsaved edits'
                          : currentCheckpoint?.draft
                            ? 'Resume draft'
                            : 'New version'}
                      </Button>
                    </div>
                  ) : undefined
                }
              >
                {canDraft && interrupted && !recoverable && !checkpoint.loading && (
                  <details>
                    <summary>The saved draft changed. Review earlier unsaved edits</summary>
                    <p>
                      Reapply these edits manually in the latest draft. This copy stays in this tab.
                    </p>
                    <ol>
                      {interrupted.draft.stopIds.map((id, i) => (
                        <li key={i}>
                          {interrupted.draft.stopNames?.[i] ||
                            query.data?.stops.find((stop) => stop.id === id)?.name ||
                            id}
                          {interrupted.draft.legs[i]?.waypoints.map((point, j) => (
                            <div key={j}>
                              {point.latitude}, {point.longitude}
                            </div>
                          ))}
                        </li>
                      ))}
                    </ol>
                    {(interrupted.draft.waypointLatitude ||
                      interrupted.draft.waypointLongitude) && (
                      <p>
                        Pending coordinates {interrupted.draft.waypointLatitude},{' '}
                        {interrupted.draft.waypointLongitude}
                      </p>
                    )}
                  </details>
                )}
                {!selectedPattern ? (
                  <Empty>Select a directional pattern.</Empty>
                ) : versionQuery.loading ? (
                  <LoadingRows />
                ) : !versionQuery.data?.length ? (
                  <Empty>No versions yet.</Empty>
                ) : (
                  <div className="stack-list">
                    {versionQuery.data.map((version) => (
                      <button
                        className="stack-row"
                        key={version.id}
                        onClick={() => setSelectedVersion(version)}
                      >
                        <span>
                          <strong>Revision {version.revision}</strong>
                          <small>
                            {version.stops.length} stops · {when(version.createdAt)}
                          </small>
                        </span>
                        <StatusBadge value={version.state} />
                      </button>
                    ))}
                  </div>
                )}
                {selectedVersion && (
                  <div className="version-detail">
                    <div className="stop-list">
                      {(versionDetailQuery.data ?? selectedVersion).stops.map((stop, index) => (
                        <div className="stop-item" key={stop.id}>
                          <span>{index + 1}</span>
                          <strong>{stop.name}</strong>
                        </div>
                      ))}
                    </div>
                    {canPublish && selectedVersion.state === 'draft' && (
                      <Button appearance="primary" onClick={() => startDialog('version-publish')}>
                        Publish revision
                      </Button>
                    )}
                  </div>
                )}
              </Panel>
            </div>
          )}

          {!query.error && selectedRoute && tab === 'schedules' && (
            <Panel title="Recurring departures">
              {periodNotice && (
                <p className="period-hint period-saved" role="status">
                  {periodNotice}
                </p>
              )}
              {!!routeSchedules.length && (
                <WeeklyTimetable
                  key={selectedRoute.id}
                  schedules={routeSchedules}
                  patterns={routePatterns}
                  today={today()}
                />
              )}
              {supersededAttempt && !creatingSchedule && pendingSchedule ? (
                <div className="period-hint" role="status">
                  The route version changed. The {pendingSchedule.body.localDeparture} departure
                  from {pendingSchedule.body.effectiveFrom} may have been saved on the previous
                  version. Check the list below before clearing this retry.
                  <Button size="small" onClick={clearAttempt}>
                    I’ve checked the departures
                  </Button>
                </div>
              ) : (
                pendingSchedule &&
                !creatingSchedule &&
                !query.loading &&
                !query.error && (
                  <p className="period-hint" role="status">
                    A departure is awaiting confirmation. Open New schedule to retry it.
                  </p>
                )
              )}
              {!query.loading && (scheduleBlocker || !!routeSchedules.length) && (
                <p className="period-hint muted">
                  {scheduleBlocker ||
                    (rights.loading
                      ? 'Checking access to add service periods…'
                      : !canPublish
                        ? 'Route publishing access is required to add a period to the same departure.'
                        : 'Add the next period to continue the same departure. Copy a schedule to create a separate departure.')}
                </p>
              )}
              {!query.loading && !routeSchedules.length && scheduleBlocker ? (
                <Empty>No departures for this route.</Empty>
              ) : (
                <TableState loading={query.loading} empty={!routeSchedules.length}>
                  <table className="data-table schedule-periods">
                    <thead>
                      <tr>
                        <th>Window</th>
                        <th>Departure</th>
                        <th>Direction</th>
                        <th>Days</th>
                        <th>Service period</th>
                      </tr>
                    </thead>
                    <tbody>
                      {routeSchedules.map((schedule) => (
                        <tr key={schedule.id}>
                          <td>
                            <StatusBadge value={schedule.serviceWindow} />
                          </td>
                          <td>
                            <strong>{schedule.localDeparture}</strong>
                            <span className="muted">
                              {' '}
                              Accra
                              {schedule.plannedDurationMinutes && (
                                <> · {schedule.plannedDurationMinutes} min to terminal</>
                              )}
                            </span>
                          </td>
                          <td>
                            {patternById.get(schedule.patternId)?.direction ?? 'Unknown pattern'}
                          </td>
                          <td>
                            {schedule.weekdays
                              .map((day) => weekdays.find(([id]) => id === day)?.[1])
                              .join(', ')}
                          </td>
                          <td>
                            <span className="period-dates">
                              {schedule.effectiveFrom}
                              {schedule.effectiveTo ? ` – ${schedule.effectiveTo}` : ' onward'}
                            </span>
                            {!scheduleBlocker && periodReason(schedule) && (
                              <small className="muted">{periodReason(schedule)}</small>
                            )}
                            {!scheduleBlocker && currentSchedule(schedule) && (
                              <div className="schedule-actions">
                                {canAddPeriod(schedule) && (
                                  <Button
                                    size="small"
                                    disabled={rights.loading}
                                    onClick={() => {
                                      setPeriodNotice('');
                                      setPeriod(schedule);
                                    }}
                                  >
                                    Add next period
                                  </Button>
                                )}
                                <Button
                                  size="small"
                                  appearance="subtle"
                                  disabled={!!pendingSchedule}
                                  onClick={() => {
                                    startDialog('schedule-create');
                                    prepareSchedule(schedule);
                                  }}
                                >
                                  Copy schedule
                                </Button>
                              </div>
                            )}
                            {currentSchedule(schedule) && scheduleWarnings?.has(schedule.id) && (
                              <small className="schedule-warning">
                                {scheduleWarnings.get(schedule.id)}
                              </small>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableState>
              )}
              {period && canAddPeriod(period) && (
                <SchedulePeriod
                  key={period.id}
                  schedule={period}
                  schedules={routeSchedules}
                  route={selectedRoute}
                  direction={patternById.get(period.patternId)!.direction}
                  busy={query.loading || rights.loading}
                  onClose={() => setPeriod(null)}
                  onSaved={(message) => {
                    setPeriodNotice(message);
                    refreshAll();
                  }}
                />
              )}
            </Panel>
          )}

          {!query.error && selectedRoute && tab === 'fares' && (
            <Panel title="Effective-dated fares">
              {!workspaceRouteId ? (
                <Empty>Choose a route to see its price history.</Empty>
              ) : fareQuery.error ? (
                <ErrorState message={fareQuery.error} retry={fareQuery.retry} />
              ) : fareQuery.loading ? (
                <LoadingRows />
              ) : !routeFares?.length ? (
                <Empty>No fare has been published for this corridor.</Empty>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Journey</th>
                      <th>Amount</th>
                      <th>Effective from</th>
                      <th>Effective to</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {routeFares.map((fare) => (
                      <tr key={fare.id}>
                        <td data-label="Journey">
                          {fare.journey
                            ? `${fare.journey.pickup} → ${fare.journey.dropoff} (${fare.journey.direction})`
                            : fare.patternVersionId
                              ? 'Stop-pair fare'
                              : 'Legacy corridor fare'}
                        </td>
                        <td data-label="Amount">
                          <strong>GHS {(fare.amount.amountMinor / 100).toFixed(2)}</strong>
                        </td>
                        <td data-label="Effective from">{when(fare.effectiveFrom)}</td>
                        <td data-label="Effective to">
                          {fare.effectiveTo ? when(fare.effectiveTo) : 'Current'}
                        </td>
                        <td data-label="Note">{fare.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
          )}

          {tab === 'pricing' && (
            <Panel title="Legacy plan pricing">
              {pricingQuery.error && (
                <ErrorState message={pricingQuery.error} retry={pricingQuery.retry} />
              )}
              <p>
                New offers use the price, dates and unused-ride credits agreed in the standby queue.
                Changes here leave existing paid terms unchanged.
              </p>
              <TableState
                loading={pricingQuery.loading}
                error={pricingQuery.error}
                empty={!pricingQuery.data?.length}
              >
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Plan</th>
                      <th>Rides</th>
                      <th>Price multiplier</th>
                      <th>Take rate</th>
                      <th>Conversion credit</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {pricingQuery.data?.map((row) => (
                      <tr key={row.plan}>
                        <td data-label="Plan">
                          <strong>{row.plan}</strong>
                        </td>
                        <td data-label="Rides">{row.ridesPerPeriod}</td>
                        <td data-label="Price multiplier">
                          {(row.priceMultiplierBp / 100).toFixed(2)}%
                        </td>
                        <td data-label="Take rate">{(row.takeRateBp / 100).toFixed(2)}%</td>
                        <td data-label="Conversion credit">
                          GHS {(row.creditPerRide.amountMinor / 100).toFixed(2)} / ride
                        </td>
                        <td>
                          <Button
                            appearance="subtle"
                            disabled={!canManagePricing}
                            onClick={() => {
                              setSelectedPricing(row);
                              setRidesPerPeriod(row.ridesPerPeriod);
                              setPriceMultiplierBp(row.priceMultiplierBp);
                              setTakeRateBp(row.takeRateBp);
                              setCreditPerRideGhs(String(row.creditPerRide.amountMinor / 100));
                              setDialog('pricing-edit');
                            }}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableState>
            </Panel>
          )}

          {!query.error && selectedRoute && tab === 'slots' && (
            <Panel title="Commute capacity">
              <TableState loading={query.loading} empty={!routeSlots.length}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Route</th>
                      <th>Available</th>
                      <th>Outbound / return</th>
                      <th>State</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {routeSlots.map((slot) => (
                      <tr key={slot.id}>
                        <td data-label="Route">
                          {routeById.get(slot.routeId)?.name ?? slot.routeId}
                        </td>
                        <td data-label="Available">{slot.availableFrom}</td>
                        <td data-label="Outbound / return">
                          {slot.legs
                            .map(
                              (leg) =>
                                `${leg.direction} ${
                                  query.data?.schedules.find((s) => s.id === leg.scheduleId)
                                    ?.localDeparture ?? ''
                                }`,
                            )
                            .join(' · ')}
                        </td>
                        <td data-label="State">
                          <StatusBadge value={slot.state} />
                        </td>
                        <td>
                          {slot.state === 'available' && (
                            <Button
                              appearance="subtle"
                              onClick={() => {
                                setSelectedSlot(slot);
                                startDialog('slot-retire');
                              }}
                            >
                              Retire
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableState>
            </Panel>
          )}
        </Page>
      )}
      {dialog === 'route-create' && newRouteStep === 'confirm' && (
        <RouteDraftNotice
          title="Create a new route draft?"
          context="Routes & stops · Draft workflow"
          fields={[
            ['Route', 'New route draft'],
            ['Stops', '0 stops · add or import after creation'],
            ['Publication', 'Unpublished · no operating trips are changed'],
          ]}
          guidance="Start a separate, empty draft. Choose Create in the route form to save it."
          closeLabel="Close new route confirmation"
          close={() => setDialog(null)}
          actions={
            <>
              <button type="button" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" onClick={() => setNewRouteStep('form')}>
                Create draft
              </button>
            </>
          }
        />
      )}
      {showPlacement && (
        <StopPlacement
          inline={addingToDraft}
          enabled={
            !readOnlyPreview &&
            (addingToDraft ? canAppend : editingStop ? canPublish && !!selectedStop : canDraft)
          }
          existing={editingStop ? (selectedStop ?? undefined) : undefined}
          line={addingToDraft ? draftLine : undefined}
          stops={query.data?.stops ?? []}
          close={() => finishPlacement()}
          saved={(stop) => finishPlacement(stop)}
          reuse={addingToDraft ? (stop) => finishPlacement(stop, true) : undefined}
        />
      )}
      <ActionDialog
        open={
          dialog !== null &&
          !showPlacement &&
          (dialog !== 'route-create' || newRouteStep !== 'confirm') &&
          (canManagePricing || (dialog !== 'fare-create' && dialog !== 'pricing-edit'))
        }
        title={dialogTitle(dialog)}
        presentation={dialog === 'schedule-create' ? 'form' : 'default'}
        renderReview={
          dialog === 'version-create'
            ? reviewVersion
            : dialog === 'version-publish' && targets.route && targets.pattern && targets.version
              ? (publish, close) => (
                  <RoutePublicationNotice
                    schedules={query.error ? null : (query.data?.schedules ?? null)}
                    published={false}
                    version={targets.version!}
                    route={targets.route!.name}
                    direction={targets.pattern!.direction}
                    effectiveFrom={effectiveFrom}
                    reason={reason}
                    close={close}
                    publish={publish}
                  />
                )
              : undefined
        }
        wide={dialog === 'version-create'}
        closeAfterConfirm={dialog !== 'version-create'}
        confirmLabel={
          dialog === 'schedule-create' && pendingSchedule
            ? 'Retry schedule'
            : dialog === 'version-publish'
              ? 'Publish'
              : dialog === 'version-create'
                ? 'Save version'
                : dialog === 'slot-retire'
                  ? 'Retire'
                  : dialog?.endsWith('edit')
                    ? 'Save'
                    : 'Create'
        }
        danger={dialog === 'slot-retire' || (dialog?.endsWith('edit') && archived)}
        confirmDisabled={
          (dialog === 'version-create' && (checkpointState === 'saving' || draftConflict)) ||
          (dialog === 'schedule-create' &&
            (!!scheduleIssue ||
              !!scheduleBlocker ||
              supersededAttempt ||
              query.loading ||
              !!query.error))
        }
        onClose={() => {
          if (saveInFlight.current) return;
          if (unsavedDraft) setDiscardOpen(true);
          else setDialog(null);
        }}
        onConfirm={async () => {
          await submit();
          refreshAll();
        }}
      >
        {(dialog === 'route-create' || dialog === 'route-edit') && (
          <>
            {dialog === 'route-create' && (
              <>
                <Button
                  type="button"
                  disabled={
                    !!pendingRoute ||
                    !query.data ||
                    !!query.error ||
                    !query.data.routes.some((r) => !r.archived)
                  }
                  onClick={() => setNewRouteStep('configure')}
                >
                  Use existing route settings
                </Button>
                {pendingRoute && (
                  <p role="status">
                    Route creation is awaiting confirmation. Retry to retrieve the same route.
                  </p>
                )}
                {newRouteStep === 'configure' && (
                  <NewRouteSetup
                    routes={query.error ? [] : (query.data?.routes ?? [])}
                    patterns={query.data?.patterns ?? []}
                    schedules={query.data?.schedules ?? []}
                    initialRouteId={targets.route?.id}
                    close={() => setNewRouteStep('form')}
                    apply={(source) => {
                      setName(source.name);
                      setDescription(source.description ?? '');
                      setAcceptsDriverRequests(source.acceptsDriverRequests);
                      setNewRouteStep('form');
                    }}
                  />
                )}
              </>
            )}
            <label>
              Name
              <input
                disabled={dialog === 'route-create' && !!pendingRoute}
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              Description
              <textarea
                disabled={dialog === 'route-create' && !!pendingRoute}
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                disabled={dialog === 'route-create' && !!pendingRoute}
                checked={acceptsDriverRequests}
                onChange={(event) => setAcceptsDriverRequests(event.target.checked)}
              />
              Accept driver route-change requests
            </label>
            {dialog === 'route-edit' && (
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(event) => setArchived(event.target.checked)}
                />
                Archive route
              </label>
            )}
          </>
        )}
        {dialog === 'pattern-create' && (
          <>
            <label>
              Route
              <select required value={routeId} onChange={(event) => setRouteId(event.target.value)}>
                <option value="">Choose route</option>
                {query.data?.routes
                  .filter((route) => !route.archived)
                  .map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Direction
              <select
                value={direction}
                onChange={(event) => setDirection(event.target.value as typeof direction)}
              >
                <option value="outbound">Outbound</option>
                <option value="return">Return</option>
              </select>
            </label>
          </>
        )}
        {dialog === 'version-create' && (
          <div className="rk-draft-editor" data-theme={appearance} data-expanded={expandedMap}>
            {discardOpen && (
              <RouteDraftNotice
                title="Discard unsaved changes?"
                context={targets.route?.name ?? 'Route draft'}
                fields={[
                  ['Stops', versionStops.length],
                  ['Legs reviewed', confirmedSegments.length],
                ]}
                guidance="Closing will lose your unsaved edits. Keep editing to save your work first."
                closeLabel="Close discard confirmation"
                close={keepEditing}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscardOpen(false);
                        setDialog(null);
                      }}
                    >
                      Discard changes
                    </button>
                    <button type="button" onClick={keepEditing}>
                      Keep editing
                    </button>
                  </>
                }
              />
            )}
            <div className="rk-draft-toolbar">
              <span role="status">
                {versionStops.length === 0
                  ? 'Add two stops to start drawing.'
                  : versionStops.length === 1
                    ? 'Add a second stop to draw the first leg.'
                    : `${confirmedSegments.length} of ${versionStops.length - 1} ${versionStops.length === 2 ? 'leg' : 'legs'} reviewed`}
              </span>
              <Button
                ref={mapToggle}
                type="button"
                aria-expanded={expandedMap}
                aria-controls="draft-route-map"
                onClick={(event) => {
                  event.currentTarget
                    .closest('.rk-draft-editor')
                    ?.scrollIntoView?.({ block: 'start' });
                  setExpandedMap((current) => !current);
                }}
              >
                {expandedMap ? 'Show controls' : 'Expand map'}
              </Button>
            </div>
            <div className="route-draft-layout">
              <div className="route-draft-controls">
                <label>
                  Add stop occurrence
                  <select
                    value={nextStopId}
                    onChange={(event) => setNextStopId(event.target.value)}
                  >
                    <option value="">Choose a stop</option>
                    {availableStops.map((stop) => (
                      <option key={stop.id} value={stop.id}>
                        {stop.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rk-stop-actions">
                  <Button type="button" onClick={() => addDraftStop()}>
                    Add to route
                  </Button>
                  {canDraft && (
                    <Button
                      type="button"
                      icon={<AddRegular />}
                      disabled={!canAppend}
                      onClick={() => setPlacingStop(true)}
                    >
                      Place new stop
                    </Button>
                  )}
                </div>
                <Button
                  type="button"
                  disabled={!currentCheckpoint || draftConflict || checkpointState === 'saving'}
                  onClick={() => void saveCheckpoint()}
                >
                  {checkpointState === 'saving' ? 'Saving draft…' : 'Save draft'}
                </Button>
                {draftConflict && !checkpoint.loading && (
                  <p role="alert">
                    The saved draft changed. Copy your edits before closing and reopen the latest
                    draft.
                  </p>
                )}
                {checkpoint.error && (
                  <p role="status">
                    Draft storage is unavailable.{' '}
                    <button type="button" onClick={checkpoint.retry}>
                      Retry draft storage
                    </button>
                  </p>
                )}
                {checkpointError && <p role="alert">{checkpointError}</p>}
                {checkpointState === 'saved' && (
                  <RouteDraftNotice
                    title="Draft saved"
                    context="Routes & stops · Draft workflow"
                    fields={[
                      ['Route', targets.route?.name ?? 'Route draft'],
                      ['Save state', 'Saved as draft · Unpublished'],
                      ['Operations', 'The live route and existing trips are unchanged.'],
                    ]}
                    guidance="Continue editing to return to the same route and map position."
                    closeLabel="Close draft receipt"
                    close={() => setCheckpointState('idle')}
                    actions={
                      <button type="button" onClick={() => setCheckpointState('idle')}>
                        Continue editing
                      </button>
                    }
                  />
                )}
                {savedVersion && (
                  <RouteDraftNotice
                    title="Route version saved"
                    context="Routes & stops · Draft workflow"
                    fields={[
                      ['Route', savedVersion.route],
                      [
                        'Save state',
                        'Saved version · Unpublished · Revision ' + savedVersion.version.revision,
                      ],
                      [
                        'Contents',
                        'Route setup, ' +
                          savedVersion.version.stops.length +
                          ' ordered stops and route geometry.',
                      ],
                    ]}
                    guidance="Your live route is unchanged. Continue editing when ready."
                    closeLabel="Close saved version"
                    close={() => setSavedVersion(null)}
                    actions={
                      <button type="button" onClick={() => setSavedVersion(null)}>
                        Continue editing
                      </button>
                    }
                  />
                )}
                <Button type="button" onClick={() => setImportOpen(true)}>
                  Import stops
                </Button>
                {importOpen && (
                  <RouteStopImport
                    route={targets.route?.name ?? 'Route draft'}
                    stops={query.data && !query.error ? availableStops : null}
                    close={() => setImportOpen(false)}
                    replace={(ids) => {
                      setVersionStops(ids);
                      setStopNames(ids.map(() => null));
                      setNextStopId('');
                      setRouteWaypoints({});
                      setConfirmedSegments([]);
                      setActiveSegment(0);
                      setRemovalMessage('');
                      setWaypointLatitude('');
                      setWaypointLongitude('');
                    }}
                  />
                )}
                {stopNotice && (
                  <DraftStopNotice
                    state={stopNotice}
                    route={routeById.get(targets.pattern?.routeId ?? '')?.name ?? 'Route draft'}
                    stop={noticeStopName}
                    candidate={availableStops[0]?.name}
                    count={versionStops.length}
                    close={() => setStopNotice(null)}
                    select={() => {
                      setNextStopId(availableStops[0]?.id ?? '');
                      setStopNotice(null);
                    }}
                    repeat={() => addDraftStop(true)}
                  />
                )}
                {removalMessage && <p role="status">{removalMessage}</p>}
                <ol className="route-draft-stops">
                  {draftStops.map((stop, index) => (
                    <li key={`${stop.id}-${index}`}>
                      <span>{stop.name}</span>
                      <details>
                        <summary>Rename stop</summary>
                        <label>
                          Stop {index + 1} name for this route
                          <input
                            value={stopNames[index] ?? stop.name}
                            maxLength={200}
                            onChange={(e) => {
                              const name = e.target.value;
                              setStopNames((current) =>
                                current.map((value, i) => (i === index ? name : value)),
                              );
                            }}
                          />
                        </label>
                      </details>
                      <Button
                        size="small"
                        aria-label={`Remove occurrence ${index + 1}: ${stop.name}`}
                        disabled={versionStops.length !== draftStops.length}
                        onClick={() => setRemovalIndex(index)}
                      >
                        Remove
                      </Button>
                    </li>
                  ))}
                </ol>
                {removalIndex !== null &&
                  draftStops.length === versionStops.length &&
                  draftStops[removalIndex] && (
                    <RemoveDraftStop
                      index={removalIndex}
                      count={draftStops.length}
                      name={draftStops[removalIndex].name}
                      keep={() => setRemovalIndex(null)}
                      remove={() => removeOccurrence(removalIndex)}
                    />
                  )}
                {draftStops.length >= 2 && (
                  <>
                    <label>
                      Draw leg
                      <select
                        value={activeSegment}
                        onChange={(event) => setActiveSegment(Number(event.target.value))}
                      >
                        {draftStops.slice(0, -1).map((stop, index) => (
                          <option key={index} value={index}>
                            {index + 1}. {stop.name} → {draftStops[index + 1].name} (
                            {routeWaypoints[index]?.length ?? 0}{' '}
                            {routeWaypoints[index]?.length === 1 ? 'waypoint' : 'waypoints'}
                            {confirmedSegments.includes(index) ? ', confirmed' : ', needs review'})
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="rk-draft-leg" role="status">
                      {draftStops[activeSegment]?.name} → {draftStops[activeSegment + 1]?.name}
                      <br />
                      {confirmedSegments.includes(activeSegment) ? 'Reviewed' : 'Needs review'}
                      {' · '}
                      {routeWaypoints[activeSegment]?.length ?? 0}{' '}
                      {routeWaypoints[activeSegment]?.length === 1 ? 'waypoint' : 'waypoints'}
                    </p>
                    <div className="route-draft-coordinate-inputs">
                      <label>
                        Latitude
                        <input
                          type="number"
                          step="any"
                          value={waypointLatitude}
                          onChange={(event) => setWaypointLatitude(event.target.value)}
                        />
                      </label>
                      <label>
                        Longitude
                        <input
                          type="number"
                          step="any"
                          value={waypointLongitude}
                          onChange={(event) => setWaypointLongitude(event.target.value)}
                        />
                      </label>
                    </div>
                    <Button
                      disabled={
                        !waypointLatitude ||
                        !waypointLongitude ||
                        !Number.isFinite(Number(waypointLatitude)) ||
                        !Number.isFinite(Number(waypointLongitude))
                      }
                      onClick={() => {
                        const point = {
                          latitude: Number(waypointLatitude),
                          longitude: Number(waypointLongitude),
                        };
                        setRouteWaypoints((current) => ({
                          ...current,
                          [activeSegment]: [...(current[activeSegment] ?? []), point],
                        }));
                        setConfirmedSegments((current) =>
                          current.filter((segment) => segment !== activeSegment),
                        );
                        setWaypointLatitude('');
                        setWaypointLongitude('');
                      }}
                    >
                      Add waypoint by coordinates
                    </Button>
                    <Button
                      disabled={!routeWaypoints[activeSegment]?.length}
                      onClick={() => {
                        setRouteWaypoints((current) => ({
                          ...current,
                          [activeSegment]: current[activeSegment]?.slice(0, -1) ?? [],
                        }));
                        setConfirmedSegments((current) =>
                          current.filter((segment) => segment !== activeSegment),
                        );
                      }}
                    >
                      Undo last waypoint
                    </Button>
                    {!!legPoints?.length && (
                      <ClearLeg
                        key={activeSegment}
                        count={legPoints.length}
                        disabled={checkpointState === 'saving' || draftConflict}
                        clear={() => {
                          road.dismiss();
                          setRouteWaypoints((current) => ({ ...current, [activeSegment]: [] }));
                          setConfirmedSegments((current) =>
                            current.filter((segment) => segment !== activeSegment),
                          );
                        }}
                      />
                    )}
                    <Button
                      disabled={!!road.line}
                      appearance={
                        confirmedSegments.includes(activeSegment) ? 'secondary' : 'primary'
                      }
                      onClick={() =>
                        setConfirmedSegments((current) =>
                          current.includes(activeSegment) ? current : [...current, activeSegment],
                        )
                      }
                    >
                      {confirmedSegments.includes(activeSegment)
                        ? 'Leg reviewed'
                        : 'Confirm this leg follows the planned road'}
                    </Button>
                  </>
                )}
              </div>
              <div className="route-draft-map" id="draft-route-map">
                <SetupRouteMap
                  patternId={targets.pattern?.id}
                  previewLine={road.line}
                  previewEdge={previewEdge}
                  mapView={{
                    initial: initialCamera,
                    changed: (camera) => {
                      draftCamera.current = camera;
                    },
                  }}
                  stops={draftStops.map((stop, index) => ({
                    id: `${stop.id}-${index}`,
                    ...stop.location,
                    label: `${index + 1}. ${stop.name}`,
                    state: 'stop',
                  }))}
                  line={draftLine}
                  onMapClick={(point) => {
                    if (draftStops.length < 2) return;
                    setRouteWaypoints((current) => ({
                      ...current,
                      [activeSegment]: [...(current[activeSegment] ?? []), point],
                    }));
                    setConfirmedSegments((current) =>
                      current.filter((segment) => segment !== activeSegment),
                    );
                  }}
                />
                <RoadSuggestion
                  road={road}
                  busy={checkpointState === 'saving'}
                  accept={(points) => {
                    road.dismiss();
                    setRouteWaypoints((current) => ({ ...current, [activeSegment]: points }));
                  }}
                />
                {(!road.enabled || road.muted) && (
                  <p className="rk-draft-map-help">
                    {expandedMap && draftStops[activeSegment + 1] && (
                      <strong>
                        {draftStops[activeSegment]?.name} → {draftStops[activeSegment + 1].name}
                        <br />
                      </strong>
                    )}
                    {draftStops.length < 2
                      ? 'Choose a stop or place a new one. Add two stops to plan the first leg.'
                      : confirmedSegments.includes(activeSegment)
                        ? 'Leg reviewed. Editing the path will reopen it for review.'
                        : `Trace leg ${activeSegment + 1} on the map or add coordinates. Check the path manually before saving.`}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
        {dialog === 'version-publish' && (
          <>
            <label>
              Effective from (Accra time, GMT)
              <input
                type="datetime-local"
                required
                value={effectiveFrom}
                onChange={(event) => setEffectiveFrom(event.target.value)}
              />
            </label>
            <label>
              Reason
              <textarea
                rows={3}
                required
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          </>
        )}
        {dialog === 'schedule-create' && (
          <div className="period-editor schedule-create">
            {supersededAttempt ? (
              <p role="status">
                The route version changed. Close this form and check the departures before
                continuing.
              </p>
            ) : (
              pendingSchedule &&
              !creatingSchedule && (
                <p role="status">
                  Schedule unconfirmed. Retry the same departure before creating another.
                </p>
              )
            )}
            {copyingSchedule && (
              <p>Creating a separate departure. Check the time and choose new service dates.</p>
            )}
            <label className="schedule-full">
              Published pattern version
              <select
                required
                value={patternVersionId}
                disabled={!!pendingSchedule}
                onChange={(event) => {
                  const id = event.target.value;
                  setPatternVersionId(id);
                  if (departureEdited.current) return;
                  const returning =
                    routePatterns.find((pattern) => pattern.publishedVersionId === id)
                      ?.direction === 'return';
                  setServiceWindow(returning ? 'evening' : 'morning');
                  setLocalDeparture(returning ? '17:30' : '06:30');
                }}
              >
                <option value="">Choose version</option>
                {supersededAttempt && (
                  <option value={patternVersionId}>Previous route version</option>
                )}
                {query.data?.patterns
                  .filter(
                    (pattern) => pattern.publishedVersionId && pattern.routeId === workspaceRouteId,
                  )
                  .map((pattern) => (
                    <option key={pattern.id} value={pattern.publishedVersionId!}>
                      {routeById.get(pattern.routeId)?.name} · {pattern.direction}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Service window
              <select
                value={serviceWindow}
                disabled={!!pendingSchedule}
                onChange={(event) => {
                  departureEdited.current = true;
                  setServiceWindow(event.target.value as typeof serviceWindow);
                }}
              >
                <option value="morning">Morning</option>
                <option value="evening">Evening</option>
              </select>
            </label>
            <label>
              Departure
              <input
                type="time"
                required
                value={localDeparture}
                disabled={!!pendingSchedule}
                onChange={(event) => {
                  departureEdited.current = true;
                  setLocalDeparture(event.target.value);
                }}
              />
            </label>
            <label className="schedule-full">
              Planned time to the final stop (minutes)
              <input
                type="number"
                min="1"
                max="1440"
                step="1"
                value={runningTime}
                disabled={!!pendingSchedule}
                onChange={(e) => setRunningTime(e.target.value)}
                placeholder="Optional"
              />
            </label>
            {scheduleNote && (
              <p className="schedule-warning" role="status">
                {scheduleNote}
              </p>
            )}
            <div className="schedule-days" role="group" aria-label="Operating days">
              {weekdays.map(([id, label]) => (
                <label className="check-row" key={id}>
                  <input
                    type="checkbox"
                    checked={selectedWeekdays.includes(id)}
                    disabled={!!pendingSchedule}
                    onChange={(event) =>
                      setSelectedWeekdays((current) =>
                        event.target.checked
                          ? [...current, id].sort()
                          : current.filter((day) => day !== id),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <label>
              Effective from (service date)
              <input
                type="date"
                disabled={!!pendingSchedule}
                required
                value={effectiveFrom}
                onChange={(event) => setEffectiveFrom(event.target.value)}
              />
            </label>
            <label>
              Effective to (optional)
              <input
                type="date"
                disabled={!!pendingSchedule}
                min={effectiveFrom}
                value={effectiveTo}
                onChange={(event) => setEffectiveTo(event.target.value)}
              />
            </label>
            {scheduleIssue && <p role="status">{scheduleIssue}</p>}
            {!effectiveTo && !pendingSchedule && (
              <p className="muted">
                Set an end date if you plan to add another period. You cannot shorten an open-ended
                schedule here.
              </p>
            )}
          </div>
        )}
        {dialog === 'fare-create' && (
          <>
            <p className="dialog-note">
              All fields are required. The reason is kept with the fare so every price change can be
              traced.
            </p>
            <label>
              Route
              <select
                required
                value={routeId}
                onChange={(event) => {
                  setRouteId(event.target.value);
                  setFareJourney(null);
                }}
              >
                <option value="">Choose route</option>
                {query.data?.routes
                  .filter((route) => !route.archived)
                  .map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
              </select>
            </label>
            <FareJourneyFields
              key={routeId}
              patterns={query.data?.patterns.filter((pattern) => pattern.routeId === routeId) ?? []}
              value={fareJourney}
              onChange={setFareJourney}
            />
            <label>
              Fare (GHS)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={amountGhs}
                onChange={(event) => setAmountGhs(event.target.value)}
              />
            </label>
            <label>
              Effective from (Accra time, GMT)
              <input
                type="datetime-local"
                required
                value={effectiveFrom}
                onChange={(event) => setEffectiveFrom(event.target.value)}
              />
            </label>
            <label>
              Reason
              <textarea
                rows={3}
                required
                placeholder="Why this fare, for the record"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
          </>
        )}
        {dialog === 'pricing-edit' && selectedPricing && (
          <>
            <p className="dialog-note">
              These {selectedPricing.plan} defaults belong to the legacy pricing model. Editing them
              does not change new Ops offers or existing paid purchases.
            </p>
            <label>
              Rides per period
              <input
                type="number"
                min="1"
                required
                value={ridesPerPeriod}
                onChange={(event) => setRidesPerPeriod(Number(event.target.value))}
              />
            </label>
            <label>
              Price multiplier (basis points)
              <input
                type="number"
                min="1"
                required
                value={priceMultiplierBp}
                onChange={(event) => setPriceMultiplierBp(Number(event.target.value))}
              />
            </label>
            <label>
              Operator take rate (basis points)
              <input
                type="number"
                min="0"
                max="10000"
                required
                value={takeRateBp}
                onChange={(event) => setTakeRateBp(Number(event.target.value))}
              />
            </label>
            <label>
              Credit per unused ride (GHS)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={creditPerRideGhs}
                onChange={(event) => setCreditPerRideGhs(event.target.value)}
              />
            </label>
            <ReasonField value={reason} onChange={setReason} />
          </>
        )}
        {dialog === 'slot-create' && (
          <>
            <label>
              Route
              <select required value={routeId} onChange={(event) => setRouteId(event.target.value)}>
                <option value="">Choose route</option>
                {query.data?.routes
                  .filter((route) => !route.archived)
                  .map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Available from
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(event) => setEffectiveFrom(event.target.value)}
              />
            </label>
            <LegFields
              label="Outbound"
              scheduleId={outboundScheduleId}
              setScheduleId={setOutboundScheduleId}
              pickup={outboundPickup}
              setPickup={setOutboundPickup}
              dropoff={outboundDropoff}
              setDropoff={setOutboundDropoff}
              schedules={(query.data?.schedules ?? []).filter(
                (schedule) => schedule.serviceWindow === 'morning',
              )}
            />
            <LegFields
              label="Return"
              scheduleId={returnScheduleId}
              setScheduleId={setReturnScheduleId}
              pickup={returnPickup}
              setPickup={setReturnPickup}
              dropoff={returnDropoff}
              setDropoff={setReturnDropoff}
              schedules={(query.data?.schedules ?? []).filter(
                (schedule) => schedule.serviceWindow === 'evening',
              )}
            />
          </>
        )}
        {dialog === 'slot-retire' && (
          <label>
            Reason
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        )}
      </ActionDialog>
      {publication && (
        <RoutePublicationNotice
          schedules={query.error ? null : (query.data?.schedules ?? null)}
          published
          route={publication.route.name}
          direction={publication.direction}
          version={publication.version}
          reason={publication.reason}
          close={() => {
            setPublication(null);
            setParams({});
          }}
          openConsole={() => {
            setPublication(null);
            setParams({ step: 'routes', route: publication.route.id });
          }}
        />
      )}
    </>
  );

  function draftVersionInput() {
    if (draftStops.length !== versionStops.length)
      throw new Error(
        'Some draft stop records are unavailable. Refresh the catalog before saving.',
      );
    const pending = draftStops
      .slice(0, -1)
      .findIndex((_, index) => !confirmedSegments.includes(index));
    if (pending !== -1)
      throw new Error(
        'Review leg ' +
          (pending + 1) +
          ' from ' +
          draftStops[pending].name +
          ' to ' +
          draftStops[pending + 1].name +
          '.',
      );
    return {
      stops: draftStops.map((stop) => ({
        stopId: stop.id,
        name: stop.name.trim(),
        location: stop.location,
      })),
      geometry: buildRouteGeometry(draftStops, routeWaypoints),
    };
  }

  function workingDraft(camera: WorkingDraft['camera'] = null): WorkingDraft {
    return {
      stopIds: versionStops,
      ...(stopNames.some(Boolean)
        ? { stopNames: stopNames.map((name) => name?.trim() || null) }
        : {}),
      activeLeg: activeSegment,
      legs: versionStops.slice(1).map((_, i) => ({
        waypoints: routeWaypoints[i] ?? [],
        reviewed: confirmedSegments.includes(i),
      })),
      selectedStopId: nextStopId || null,
      waypointLatitude,
      waypointLongitude,
      camera,
    };
  }

  async function saveCheckpoint() {
    if (
      saveInFlight.current ||
      !targets.pattern ||
      currentCheckpoint?.patternId !== targets.pattern.id
    )
      return;
    if (draftConflict || !editorBase) return;
    const draft = workingDraft(draftCamera.current);
    const body = { draft, expectedRevision: editorBase.revision };
    const payload = JSON.stringify([targets.pattern.id, body]);
    if (checkpointRequest.current?.payload !== payload)
      checkpointRequest.current = { payload, key: crypto.randomUUID() };
    const generation = editorGeneration.current;
    saveInFlight.current = true;
    setCheckpointError('');
    setCheckpointState('saving');
    try {
      const response = await session.client.POST('/v1/ops/route-patterns/{id}/working-draft', {
        params: {
          path: { id: targets.pattern.id },
          header: { ...opsHeaders, 'Idempotency-Key': checkpointRequest.current.key },
        },
        body,
      });
      if (generation !== editorGeneration.current) return;
      if (response.error) {
        if (response.response.status === 409) checkpoint.retry();
        throw new Error(response.error.error.message);
      }
      checkpoint.setData(response.data.data);
      setEditorBase(response.data.data);
      setSavedContents(draftContents(draft));
      setCheckpointState('saved');
    } catch (error) {
      if (generation !== editorGeneration.current) return;
      setCheckpointError(
        error instanceof Error ? error.message : 'The draft could not be saved. Try again.',
      );
      setCheckpointState('idle');
    } finally {
      saveInFlight.current = false;
    }
  }

  function reviewVersion(save: () => void, back: () => void) {
    const route = targets.route?.name ?? 'Route draft';
    try {
      draftVersionInput();
    } catch (error) {
      return (
        <RouteDraftNotice
          title="Draft changes need review"
          context={route + ' · Draft workflow'}
          fields={[
            [
              'Stop sequence',
              error instanceof Error ? error.message : 'Stop sequence unavailable.',
            ],
            ['Travel time', '—'],
            ['Publication', 'Unpublished draft'],
          ]}
          guidance="Review the stop sequence and traced legs. Journey time requires a timetable."
          closeLabel="Close draft review"
          close={back}
          actions={
            <button type="button" onClick={back}>
              Continue editing
            </button>
          }
        />
      );
    }
    return (
      <RouteDraftNotice
        title="Save a route version?"
        context="Routes & stops · Draft workflow"
        fields={[
          ['Route', route],
          [
            'Save state',
            'Snapshot of the current draft · ' +
              versionStops.length +
              ' ordered stops · ' +
              confirmedSegments.length +
              (confirmedSegments.length === 1 ? ' reviewed leg' : ' reviewed legs'),
          ],
          ['Publication', 'Saving a version does not publish the route.'],
        ]}
        guidance="Keep the current route setup and ordered stops as a saved version."
        closeLabel="Close version review"
        close={back}
        actions={
          <>
            <button type="button" onClick={back}>
              Cancel
            </button>
            <button type="button" onClick={save}>
              Save version
            </button>
          </>
        }
      />
    );
  }

  async function submit() {
    const key = crypto.randomUUID();
    const mutation = { ...opsHeaders, 'Idempotency-Key': key };
    if (dialog === 'route-create') {
      const attempt = pendingRoute ?? { key, body: { name, description, acceptsDriverRequests } };
      setPendingRoute(attempt);
      const response = await session.client.POST('/v1/ops/routes', {
        params: { header: { ...mutation, 'Idempotency-Key': attempt.key } },
        body: attempt.body,
      });
      if (response.error) {
        const status = response.response.status;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429)
          setPendingRoute(null);
        throw new Error(response.error.error.message);
      }
      const created = response.data.data;
      setPendingRoute(null);
      query.setData((catalog) =>
        catalog && !catalog.routes.some((route) => route.id === created.id)
          ? { ...catalog, routes: [...catalog.routes, created] }
          : catalog,
      );
      setParams({ step: 'routes', route: created.id });
    } else if (dialog === 'route-edit' && targets.route) {
      const response = await session.client.PATCH('/v1/ops/routes/{id}', {
        params: {
          path: { id: targets.route.id },
          header: { ...mutation, 'If-Match': targets.route.editToken },
        },
        body: { name, description: description || null, acceptsDriverRequests, archived },
      });
      if (response.error) throw new Error(response.error.error.message);
    } else if (dialog === 'pattern-create') {
      const response = await session.client.POST('/v1/ops/route-patterns', {
        params: { header: mutation },
        body: { routeId, direction },
      });
      if (response.error) throw new Error(response.error.error.message);
    } else if (dialog === 'version-create' && targets.pattern) {
      const input = draftVersionInput();
      const patternId = targets.pattern.id;
      const body = {
        ...input,
        ...(editorRevision === null ? {} : { workingDraftRevision: editorRevision }),
      };
      const payload = JSON.stringify([patternId, body]);
      if (draftRequest.current?.payload !== payload) draftRequest.current = { payload, key };
      let saved = draftRequest.current.saved;
      if (!saved) {
        const response = await session.client.POST('/v1/ops/route-patterns/{id}/versions', {
          params: {
            path: { id: patternId },
            header: { ...mutation, 'Idempotency-Key': draftRequest.current.key },
          },
          body,
        });
        if (response.error) throw new Error(response.error.error.message);
        saved = response.data.data;
        // Continuing in the same editor must not duplicate a version after its checkpoint was consumed.
        draftRequest.current = {
          payload: JSON.stringify([patternId, input]),
          key: draftRequest.current.key,
          saved,
        };
        if (editorRevision !== null) {
          setEditorBase(null);
          checkpoint.retry();
        }
      }
      setSavedContents(draftContents(workingDraft()));
      setSavedVersion({ route: targets.route?.name ?? 'Route draft', version: saved });
      setSelectedVersion(saved);
    } else if (
      dialog === 'version-publish' &&
      targets.pattern &&
      targets.version &&
      targets.route
    ) {
      const body = { reason, effectiveFrom: toIso(effectiveFrom) };
      const payload = JSON.stringify([
        targets.pattern.id,
        targets.version.id,
        targets.version.editToken,
        body,
      ]);
      if (publishRequest.current?.payload !== payload) publishRequest.current = { payload, key };
      const response = await session.client.POST(
        '/v1/ops/route-patterns/{id}/versions/{versionId}/publish',
        {
          params: {
            path: { id: targets.pattern.id, versionId: targets.version.id },
            header: {
              ...mutation,
              'Idempotency-Key': publishRequest.current.key,
              'If-Match': targets.version.editToken,
            },
          },
          body,
        },
      );
      if (response.error) throw new Error(response.error.error.message);
      setSelectedVersion(response.data.data);
      setPublication({
        route: targets.route,
        direction: targets.pattern.direction,
        version: response.data.data,
        reason,
      });
    } else if (dialog === 'schedule-create') {
      if (scheduleBlocker || scheduleIssue) throw new Error(scheduleBlocker || scheduleIssue);
      if (
        !patternVersionId ||
        !routePatterns.some((p) => p.publishedVersionId === patternVersionId)
      )
        throw new Error('Choose a published direction for this route.');
      const duration = Number(runningTime);
      if (runningTime && (!Number.isInteger(duration) || duration < 1 || duration > 1440))
        throw new Error('Enter a whole running time between 1 and 1440 minutes.');
      const attempt: ScheduleAttempt = pendingSchedule ?? {
        key,
        body: {
          departure: { kind: 'new' },
          patternVersionId,
          serviceWindow,
          localDeparture,
          ...(runningTime && { plannedDurationMinutes: duration }),
          timeZone: 'Africa/Accra',
          weekdays: selectedWeekdays,
          effectiveFrom,
          effectiveTo: effectiveTo || null,
        },
      };
      setScheduleAttempts((current) => ({ ...current, [scheduleScope]: attempt }));
      setCreatingSchedule(true);
      try {
        const response = await session.client.POST('/v1/ops/service-schedules', {
          params: { header: { ...opsHeaders, 'Idempotency-Key': attempt.key } },
          body: attempt.body,
          signal: AbortSignal.timeout(30000),
        });
        if (response.error) {
          const status = response.response?.status ?? 0;
          if (!pendingSchedule && status >= 400 && status < 500 && status !== 408 && status !== 429)
            clearAttempt();
          throw new Error(response.error.error.message);
        }
        if (
          response.response?.status !== 201 ||
          !scheduleReceipt(attempt.body, response.data?.data)
        )
          throw new Error('No matching receipt returned. Retry to check this schedule.');
        clearAttempt();
      } finally {
        setCreatingSchedule(false);
      }
      setPeriodNotice(
        `New departure saved for ${localDeparture} Accra time from ${effectiveFrom}.`,
      );
    } else if (dialog === 'fare-create') {
      if (
        !fareJourney?.patternVersionId ||
        !fareJourney.pickupOccurrenceId ||
        !fareJourney.dropoffOccurrenceId
      )
        throw new Error('Choose the route version, pickup and drop-off.');
      if (!(Number(amountGhs) > 0)) throw new Error('Enter the fare in GHS.');
      if (!effectiveFrom) throw new Error('Choose when the fare takes effect.');
      if (!note.trim()) throw new Error('Give a reason for this fare.');
      const response = await session.client.POST('/v1/ops/routes/{id}/fares', {
        params: { path: { id: routeId }, header: mutation },
        body: {
          ...fareJourney,
          amount: { amountMinor: Math.round(Number(amountGhs) * 100), currency: 'GHS' },
          effectiveFrom: toIso(effectiveFrom),
          note: note.trim(),
        },
      });
      if (response.error) throw new Error(response.error.error.message);
    } else if (dialog === 'pricing-edit' && selectedPricing) {
      if (!reason.trim()) throw new Error('Give a reason for this change.');
      const response = await session.client.PATCH('/v1/ops/plan-pricing/{plan}', {
        params: {
          path: { plan: selectedPricing.plan },
          header: {
            ...mutation,
            'If-Match': selectedPricing.editToken,
          },
        },
        body: {
          ridesPerPeriod,
          priceMultiplierBp,
          takeRateBp,
          creditPerRide: {
            amountMinor: Math.round(Number(creditPerRideGhs) * 100),
            currency: 'GHS',
          },
          reason: reason.trim(),
        },
      });
      if (response.error) throw new Error(response.error.error.message);
    } else if (dialog === 'slot-create') {
      const outbound = query.data?.schedules.find((schedule) => schedule.id === outboundScheduleId);
      const inbound = query.data?.schedules.find((schedule) => schedule.id === returnScheduleId);
      if (!outbound || !inbound) throw new Error('Choose both departure schedules.');
      const response = await session.client.POST('/v1/ops/commute-slots', {
        params: { header: mutation },
        body: {
          routeId,
          availableFrom: effectiveFrom,
          legs: [
            {
              direction: 'outbound',
              scheduleId: outbound.id,
              patternVersionId: outbound.patternVersionId,
              pickupOccurrenceId: outboundPickup,
              dropoffOccurrenceId: outboundDropoff,
            },
            {
              direction: 'return',
              scheduleId: inbound.id,
              patternVersionId: inbound.patternVersionId,
              pickupOccurrenceId: returnPickup,
              dropoffOccurrenceId: returnDropoff,
            },
          ],
        },
      });
      if (response.error) throw new Error(response.error.error.message);
    } else if (dialog === 'slot-retire' && selectedSlot) {
      const response = await session.client.POST('/v1/ops/commute-slots/{id}/retire', {
        params: {
          path: { id: selectedSlot.id },
          header: { ...mutation, 'If-Match': selectedSlot.editToken },
        },
        body: { reason },
      });
      if (response.error) throw new Error(response.error.error.message);
    }
  }
}

function TableState({
  loading,
  empty,
  error,
  children,
}: {
  loading: boolean;
  empty: boolean;
  error?: string;
  children: ReactNode;
}) {
  if (error)
    return (
      <p className="panel-body muted">Records are unavailable. Use Retry above to load them.</p>
    );
  if (loading) return <LoadingRows />;
  if (empty) return <Empty>No records yet. Use the action above to add the first one.</Empty>;
  return <div style={{ overflowX: 'auto' }}>{children}</div>;
}

function NetworkMap({
  stops,
  routes,
  loading,
}: {
  stops: Stop[];
  routes: number;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Panel
      title="Network map"
      action={
        <Button onClick={() => setOpen((value) => !value)}>{open ? 'Hide map' : 'Show map'}</Button>
      }
    >
      {open && (
        <Suspense fallback={<MapLoading />}>
          <SetupRouteMap
            stops={
              loading
                ? null
                : stops
                    .filter((stop) => !stop.archived)
                    .map((stop) => ({
                      id: stop.id,
                      ...stop.location,
                      label: stop.name,
                      state: 'stop',
                    }))
            }
          />
        </Suspense>
      )}
      <div className="map-meta">
        {loading ? 'Loading network…' : `${routes} corridors · ${stops.length} shared stops`}
      </div>
    </Panel>
  );
}

function LegFields({
  label,
  scheduleId,
  setScheduleId,
  pickup,
  setPickup,
  dropoff,
  setDropoff,
  schedules,
}: {
  label: string;
  scheduleId: string;
  setScheduleId: (value: string) => void;
  pickup: string;
  setPickup: (value: string) => void;
  dropoff: string;
  setDropoff: (value: string) => void;
  schedules: Schedule[];
}) {
  return (
    <fieldset className="form-section">
      <legend>{label}</legend>
      <label>
        Schedule
        <select required value={scheduleId} onChange={(event) => setScheduleId(event.target.value)}>
          <option value="">Choose schedule</option>
          {schedules.map((schedule) => (
            <option key={schedule.id} value={schedule.id}>
              {schedule.serviceWindow} · {schedule.localDeparture} · {schedule.effectiveFrom}
              {schedule.effectiveTo ? ` – ${schedule.effectiveTo}` : ' onward'}
            </option>
          ))}
        </select>
      </label>
      <label>
        Pickup occurrence ID
        <input required value={pickup} onChange={(event) => setPickup(event.target.value)} />
      </label>
      <label>
        Drop-off occurrence ID
        <input required value={dropoff} onChange={(event) => setDropoff(event.target.value)} />
      </label>
    </fieldset>
  );
}

function dialogTitle(dialog: DialogKind | null) {
  if (!dialog) return '';
  return (
    {
      'route-create': 'Create route',
      'route-edit': 'Edit route',
      'stop-create': 'Create stop',
      'stop-edit': 'Edit stop',
      'pattern-create': 'Create directional pattern',
      'version-create': 'Create pattern version',
      'version-publish': 'Publish pattern version',
      'schedule-create': 'Create schedule',
      'fare-create': 'Publish fare',
      'pricing-edit': 'Edit plan pricing',
      'slot-create': 'Create commute slot',
      'slot-retire': 'Retire commute slot',
    } satisfies Record<DialogKind, string>
  )[dialog];
}
