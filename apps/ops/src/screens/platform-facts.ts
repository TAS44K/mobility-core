import type { components } from '../generated/api';
import type { Account } from '../api/session';
import { statusNames, queueNames } from './JobHealth';
import type { SettingsSectionId } from './platform-sections';

export type Health = components['schemas']['OpsSystemHealth'];
export type Bootstrap = components['schemas']['Bootstrap'];
export type Fact = { label: string; value: string; detail?: string };
type Sources = { health: Health | null; bootstrap: Bootstrap | null; account: Account | null };
const missing = 'Not reported';
const field = (label: string, value?: string | null, detail?: string): Fact => ({
  label,
  value: value?.trim() || missing,
  detail,
});

function inProcessScheduler(health: Health | null): Fact {
  return field(
    'In-process scheduler',
    health ? (health.schedulerEnabled ? 'Enabled' : 'Disabled') : undefined,
    'API worker only. External schedules, including GitHub Actions, are not reported here.',
  );
}

function platformStatus({ health, bootstrap }: Pick<Sources, 'health' | 'bootstrap'>): Fact[] {
  const job = (name: string) => {
    const group = health?.groups.find((item) => item.name === name);
    return group ? statusNames[group.state] : undefined;
  };
  return [
    field('Dispatch scheduler', job('timetable')),
    field(
      'Maps & routing',
      bootstrap
        ? bootstrap.mapTiles.styleUrl || bootstrap.mapTiles.darkStyleUrl
          ? 'Style configured'
          : bootstrap.mapTiles.url
            ? 'Tiles configured'
            : 'No tiles configured'
        : undefined,
    ),
    field('Payments job', job('payments')),
    field('Notification job', job('push')),
  ];
}

function queues(health: Health | null): Fact[] {
  return (['push', 'email', 'driver_sms', 'payment_events'] as const).map((name) => {
    const q = health?.queues.find((item) => item.name === name);
    return field(
      queueNames[name],
      q ? q.pending + ' pending' : undefined,
      q ? q.failed + ' failed or quarantined' : undefined,
    );
  });
}

export function platformFacts(
  section: SettingsSectionId | 'overview',
  tab: string,
  sources: Sources,
): Fact[] {
  const { health, bootstrap, account } = sources;
  const ops = bootstrap?.operations;
  const schedule = inProcessScheduler(health);
  const zone = field('Time zone', 'GMT · Africa/Accra', 'Operations and reporting');
  const hours = field('Service hours', 'By route schedule', 'Published departures');
  const desk = field('Support hours', ops?.hours, 'Published operator contact hours');
  const currency = field('Default currency', 'GHS', 'Billing and settlements');
  const retention = field('Data retention', 'By record type', 'Published privacy notice');
  const version = field(
    'Supported builds',
    bootstrap ? String(bootstrap.applications.length) : undefined,
    'Published app and platform entries',
  );
  const roles = field(
    'Your access',
    account
      ? account.isSuperadmin
        ? 'Superadmin'
        : account.role === 'admin'
          ? 'Administrator'
          : account.role
      : undefined,
    'Signed-in account',
  );
  const signIn = field('Operator sign-in', 'Google + passkey', 'Invite-only Ops access');
  const audit = field('Change history', 'Audit log', 'Administrative actions');
  const liveServices = platformStatus(sources);
  const nextWindow = health?.groups.find((g) => g.name === 'timetable')?.nextWindowAt;
  if (section === 'overview' || section === 'organisation') {
    if (tab === 'Contacts')
      return [
        field('Support line', ops?.phone),
        field('Support email', ops?.email),
        field('WhatsApp', ops?.whatsapp),
        desk,
        field('Privacy contact', 'privacy@trotxi.com', 'Published privacy notice'),
      ];
    if (tab === 'Regions')
      return [
        field('Primary region', null, 'No organisation-wide region is published'),
        field('Service coverage', 'By published route'),
        zone,
        currency,
      ];
    if (tab === 'Operations')
      return [
        hours,
        desk,
        schedule,
        version,
        field('Scheduling source', 'Published timetables'),
        field('Trip direction', 'Outbound / return'),
      ];
    if (tab === 'Localisation')
      return [
        zone,
        currency,
        field('Reporting locale', 'English (Ghana)'),
        field('Currency unit', 'Pesewas'),
        field('Service coverage', 'By published route'),
        field('Time display', 'GMT'),
      ];
    if (tab === 'Branding')
      return [
        field('Trading name', 'Trotxi'),
        field('Workspace', 'Trotxi Operations'),
        field('Interface typeface', 'Poppins'),
        field('Appearance', 'Light / dark'),
        field('Operator email', ops?.email),
        field('Operator phone', ops?.phone),
      ];
    if (section === 'organisation')
      return [
        field('Legal name', 'Trotxi Limited Company', 'Published operator identity'),
        field('Trading name', 'Trotxi'),
        field('Primary region', null, 'No organisation-wide region is published'),
        field('Head office', null, 'No registered address in this service'),
        field('Support line', ops?.phone, 'Published operator contact'),
        field('Business hours', ops?.hours, 'Published operator contact hours'),
      ];
    return [
      field('Organisation name', 'Trotxi Limited Company', 'Published operator identity'),
      field('Primary region', null, 'No organisation-wide region is published'),
      zone,
      currency,
      hours,
      retention,
    ];
  }
  if (section === 'preferences') {
    if (tab === 'Hours')
      return [
        hours,
        desk,
        zone,
        field(
          'Next scheduling window',
          nextWindow
            ? new Intl.DateTimeFormat('en-GH', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Africa/Accra',
              }).format(new Date(nextWindow))
            : null,
        ),
        schedule,
      ];
    if (tab === 'Thresholds')
      return [
        field('Late threshold'),
        field('Capacity warning'),
        field('Route deviation'),
        field('Stop dwell limit'),
      ];
    if (tab === 'Exceptions')
      return [
        field('Incident evidence', 'GPS holds', 'Manage individual holds in operator tools'),
        field('Manual recovery', 'Available', 'Requires operator confirmation'),
        field('Policy exceptions', null, 'No aggregate is published'),
      ];
    return [
      hours,
      field('Late threshold'),
      field('Capacity warning'),
      field('Route deviation'),
      field('Stop dwell limit'),
      field('Auto-reassignment'),
    ];
  }
  if (section === 'roles') {
    if (tab === 'Requests')
      return [
        field('Pending approvals', null, 'No approval total is published'),
        field(
          'Operator invitations',
          account?.isSuperadmin ? 'Team & access' : 'Superadmin managed',
        ),
        signIn,
      ];
    if (tab === 'Activity')
      return [audit, roles, field('Active sessions', 'My profile', 'Your signed-in sessions')];
    if (tab === 'Permissions')
      return [
        roles,
        signIn,
        field('Team administration', 'Superadmin only'),
        field('Sensitive changes', 'Passkey verification'),
        audit,
      ];
    return [
      field('Super admin', null, 'Team counts are not published here'),
      field('Operations lead', null, 'No distinct role in Ops'),
      field('Finance admin', null, 'No distinct role in Ops'),
      field('Employer admin', null, 'No distinct role in Ops'),
      field('MFA enforcement', 'Passkey required', 'Operator workspace access'),
      field('Session policy', null, 'No inactivity limit is published'),
    ];
  }
  if (section === 'notifications') {
    if (tab === 'Channels') return queues(health).slice(0, 3);
    if (tab === 'History')
      return [field('Message history', 'Message delivery'), audit, ...queues(health).slice(0, 3)];
    if (tab === 'Escalations')
      return [
        field('Escalation thresholds'),
        field('Quiet hours'),
        field('Retry policy'),
        field('Delivery evidence', 'Message delivery'),
      ];
    return [
      field('Trip delay'),
      field('Driver no-show'),
      field('Vehicle fault'),
      field('Safety incident'),
      field('Quiet hours'),
      field('Retry policy', null, 'Check individual delivery records'),
    ];
  }
  if (section === 'integrations') {
    if (tab === 'Credentials')
      return [
        field('Expiring credentials', null, 'No provider expiry feed'),
        signIn,
        field('Operator passkeys', 'My profile'),
      ];
    if (tab === 'Webhooks')
      return [
        queues(health)[3],
        field('Payment processor', 'Paystack', 'Configured payment integration'),
        field('Provider connectivity', null, 'Queue state does not measure provider uptime'),
      ];
    if (tab === 'Logs')
      return [
        audit,
        field('Delivery history', 'Message delivery'),
        field('Job history', 'System health', 'Reported by the scheduler'),
      ];
    const reportedQueues = queues(health);
    return [
      liveServices[1],
      field('Payments', 'Paystack', 'Payment integration'),
      field('SMS gateway', reportedQueues[2].value, 'Driver credential queue'),
      field('Email service', reportedQueues[1].value, 'Email queue'),
      field('Employer SSO', null, 'No employer credential feed'),
      field('Fleet telemetry', null, 'No provider connectivity feed'),
    ];
  }
  if (tab === 'Privacy')
    return [
      retention,
      field('Privacy contact', 'privacy@trotxi.com', 'Published privacy notice'),
      field('Account erasure', 'Verified request'),
    ];
  if (tab === 'Retention')
    return [
      retention,
      field('Raw GPS evidence', '30 days', 'Eligible for deletion unless held'),
      field('Held traces', 'Until released', 'Scoped to the recorded incident window'),
      field('Device GPS fixes', 'Up to 24 hours', 'Cleared on the next queue processing'),
    ];
  if (tab === 'Evidence')
    return [
      field('Incident evidence', 'GPS holds'),
      audit,
      field('Open findings', null, 'No compliance reporting feed'),
    ];
  return [
    field('Identity & access', 'Google + passkey', 'Invite-only operator access'),
    field('Data privacy', 'Privacy notice', 'Published data practices'),
    field('Audit logging', 'Audit log', 'Administrative changes'),
    field('Incident evidence', 'GPS evidence holds', 'Scoped to an incident'),
    retention,
    field('Backup & recovery', null, 'No backup schedule is published'),
  ];
}

// Each summary describes the evidence available for that section. Provider uptime,
// policy coverage and aggregate counts have different meanings from worker health.
export function sectionStatus(section: SettingsSectionId | 'overview', sources: Sources) {
  const { health, bootstrap } = sources;
  if (section === 'organisation')
    return {
      title: 'Regional coverage',
      description: 'Organisation-wide coverage records',
      rows: [
        field('Primary region'),
        field('Pilot regions'),
        field('Planned regions'),
        field('Route coverage', 'By published route'),
      ],
    };
  if (section === 'preferences')
    return {
      title: 'Network defaults',
      description: 'Current operating configuration',
      rows: [
        field('Dispatch radius'),
        field('Buffer time'),
        field('Max occupancy', null),
        inProcessScheduler(health),
      ],
    };
  if (section === 'roles')
    return {
      title: 'Authentication',
      description: 'Identity and access controls',
      rows: [
        field('MFA coverage'),
        field('Operator sign-in', 'Google + passkey'),
        field('Inactivity limit'),
        field('Change history', 'Audit log'),
      ],
    };
  if (section === 'notifications')
    return {
      title: 'Delivery channels',
      description: 'Pending work in reported queues',
      rows: [...queues(health).slice(0, 3), field('In-app inbox')],
    };
  if (section === 'integrations')
    return {
      title: 'Service status',
      description: 'In-process jobs and map configuration',
      rows: platformStatus({ health, bootstrap }),
    };
  if (section === 'security')
    return {
      title: 'Review status',
      description: 'Current control reviews',
      rows: [
        field('Open findings'),
        field('Policies enforced'),
        field('Active exceptions'),
        field('Backup schedule'),
      ],
    };
  return {
    title: 'Platform status',
    description: 'In-process jobs and map configuration',
    rows: platformStatus({ health, bootstrap }),
  };
}
