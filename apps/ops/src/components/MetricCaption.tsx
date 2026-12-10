const phoneWording: Record<string, string> = {
  'This page · Needs crew or vehicle': 'Crew/vehicle · this page',
  'This page · Driver and vehicle matched': 'Matched · this page',
  'Confirmed availability now': 'Confirmed now',
  'Overlapping assignments · this page': 'Overlaps · this page',
  'Some intervals unverified': 'Timing incomplete',
  'Availability partially reported': 'Partial reports',
  'Last known · Refresh failed': 'Last known',
  'In this service window': 'This window',
  'Trips requiring review': 'For review',
  'No departures started': 'None started',
  'Checking start times…': 'Checking starts…',
  'Start times unavailable': 'Starts unreported',
  'Current service state': 'Trip state',
  'Scheduled service time': 'Scheduled time',
  'Recorded boardings / seats': 'Boardings / seats',
  'Latest tracking signal': 'Latest signal',
  'Routes with scheduled service': 'Scheduled today',
  'Distinct stops on today’s service': 'Unique stops today',
  'Requires measured terminal arrivals': 'Final arrivals needed',
  'Assignment or tracking exceptions': 'Assignment / GPS',
  'Operating driver records': 'Active records',
  'Confirmed availability windows': 'Confirmed now',
  'Verified checks unavailable': 'Checks unreported',
  'Missing licence or credentials': 'Licence / sign-in gaps',
  'Operating vehicles': 'On roster',
  'Availability unreported': 'Unreported',
  'Inspection records unavailable': 'Inspections unreported',
  'Maintenance records unavailable': 'Service unreported',
  'Enabled commuter accounts': 'Enabled accounts',
  'Current unpaused plans': 'Unpaused plans',
  'People awaiting a place': 'Awaiting a place',
  'Case and payment links unavailable': 'Links unavailable',
  'Unresolved incident cases': 'Unresolved cases',
  'Response target unavailable': 'Target unreported',
  'Case replies unreported': 'Replies unreported',
  'Escalation records unavailable': 'Unreported',
  'Settled collections · last 30 days': 'Settled · 30 days',
  'Cancellation evidence unavailable': 'Unreported',
  'Open payment reviews': 'Open reviews',
  'Selected service dates': 'Selected dates',
  'Final stop · recorded arrivals': 'Final-stop arrivals',
  'Completed services with measured capacity': 'Measured capacity',
  'Generated report count unavailable': 'Count unreported',
  'Account review data unavailable': 'Reviews unreported',
  'Access reviews unreported': 'Unreported',
  'Elevated directory': 'Elevated access',
  'Events matching the current filters': 'Current filters',
  'Review flags unreported': 'Flags unreported',
  'Company details and operating regions': 'Company & regions',
  'Hours, routing and service rules': 'Hours & routing',
  'Admin access and responsibility': 'Admin access',
  'Alerts, escalation and channels': 'Alerts & channels',
  'Maps, payments and external tools': 'Connected tools',
  'Authentication, privacy and audit': 'Access & privacy',
};

export function MetricCaption({ text }: { text: string }) {
  // Preserve raw dates, units and unfamiliar states. Only shorten known descriptions.
  const phone =
    phoneWording[text] ??
    text
      .replace(/^(\d+) of (\d+) recorded starts$/, '$1/$2 recorded starts')
      .replace(/^(\d+) boarded \/ (\d+) seats$/, '$1/$2 seats boarded')
      .replace(/^(\d+) of (\d+) fully measured routes$/, '$1/$2 measured routes')
      .replace(/^(\d+) of (\d+) completed departures measured$/, '$1/$2 trips measured')
      .replace(/^(\d+) of (\d+) measured arrivals · \+(\d+) min$/, '$1/$2 arrivals · +$3 min');
  if (phone === text) return <>{text}</>;
  return (
    <>
      <span className="rk-caption-full">{text}</span>
      <span className="rk-caption-phone">{phone}</span>
    </>
  );
}
