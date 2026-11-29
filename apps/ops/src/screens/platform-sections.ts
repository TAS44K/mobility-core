export const settingsSections = [
  {
    id: 'organisation',
    name: 'Organisation profile',
    description: 'Company details and operating regions',
    group: 'Organisation',
    title: 'Organisation details',
    tabs: ['Profile', 'Regions', 'Contacts', 'Branding'],
  },
  {
    id: 'preferences',
    name: 'Operating preferences',
    description: 'Hours, routing and service rules',
    group: 'Organisation',
    title: 'Operating rules',
    tabs: ['Rules', 'Hours', 'Thresholds', 'Exceptions'],
  },
  {
    id: 'roles',
    name: 'Roles & permissions',
    description: 'Admin access and responsibility',
    group: 'Access',
    title: 'Role access control',
    tabs: ['Roles', 'Permissions', 'Requests', 'Activity'],
  },
  {
    id: 'notifications',
    name: 'Notification rules',
    description: 'Alerts, escalation and channels',
    group: 'System',
    title: 'Notification policy controls',
    tabs: ['Rules', 'Channels', 'Escalations', 'History'],
  },
  {
    id: 'integrations',
    name: 'Integrations',
    description: 'Maps, payments and external tools',
    group: 'System',
    title: 'Integration controls',
    tabs: ['Services', 'Credentials', 'Webhooks', 'Logs'],
  },
  {
    id: 'security',
    name: 'Security & compliance',
    description: 'Authentication, privacy and audit',
    group: 'Access',
    title: 'Security policy controls',
    tabs: ['Controls', 'Privacy', 'Retention', 'Evidence'],
  },
] as const;

export const platformOverview = {
  ...settingsSections[0],
  title: 'Organisation configuration',
  tabs: ['Profile', 'Operations', 'Localisation', 'Branding'],
} as const;

export type SettingsSection = (typeof settingsSections)[number] | typeof platformOverview;
export type SettingsSectionId = SettingsSection['id'];
export type PlatformTool = 'health' | 'versions' | 'jobs' | 'traces';

export function settingsUrl(section: SettingsSectionId) {
  return '/platform?section=' + section;
}
