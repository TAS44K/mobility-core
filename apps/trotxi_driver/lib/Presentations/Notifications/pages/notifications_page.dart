import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/state/driver_notifications.dart';
import 'package:trotxi_driver/Presentations/Schedule/pages/schedule_page.dart';

class DriverNotificationsPage extends StatefulWidget {
  const DriverNotificationsPage({super.key});
  @override
  State<DriverNotificationsPage> createState() =>
      _DriverNotificationsPageState();
}

class _DriverNotificationsPageState extends State<DriverNotificationsPage> {
  bool _unreadOnly = false;

  Future<void> _openSchedule() => Navigator.of(context).push<void>(
    MaterialPageRoute<void>(
      builder: (_) => Scaffold(
        appBar: AppBar(title: const Text('Schedule')),
        body: const SafeArea(child: SchedulePage(showHeading: false)),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;
    final alerts = context.watch<DriverNotifications>();
    final notices = alerts.notices
        .where((item) => !_unreadOnly || !item.read)
        .toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          IconButton(
            tooltip: 'Mark all as read',
            onPressed: alerts.unreadCount == 0 ? null : () => alerts.markRead(),
            icon: const Icon(Icons.done_all_rounded),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: FilterChip(
                label: const Text('Unread only'),
                selected: _unreadOnly,
                onSelected: (value) => setState(() => _unreadOnly = value),
              ),
            ),
            const SizedBox(height: 12),
            Text(
              'Assignment updates received on this device.',
              style: TextStyle(color: colors.textSecondary),
            ),
            const SizedBox(height: 16),
            if (notices.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 32),
                child: Column(
                  children: [
                    const Icon(Icons.notifications_none_rounded, size: 36),
                    const SizedBox(height: 12),
                    Text(
                      _unreadOnly
                          ? 'No unread notifications'
                          : 'No assignment updates yet',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Your assigned trips are always available in Schedule.',
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              ),
            for (final item in notices)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Material(
                  color: colors.surface,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(20),
                    side: BorderSide(color: colors.border),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: ListTile(
                    contentPadding: const EdgeInsets.all(16),
                    leading: Icon(
                      Icons.event_note_outlined,
                      color: colors.action,
                    ),
                    title: Text(
                      'Schedule updated',
                      style: TextStyle(
                        fontWeight: item.read
                            ? FontWeight.w400
                            : FontWeight.w600,
                      ),
                    ),
                    subtitle: Text(
                      'Operations updated your assignments.\n${DateFormat('d MMM · HH:mm').format(item.receivedAt.toUtc())} GMT',
                    ),
                    trailing: item.read
                        ? null
                        : Icon(Icons.circle, size: 8, color: colors.info),
                    onTap: () async {
                      await alerts.markRead(item.id);
                      if (!context.mounted) return;
                      await _openSchedule();
                    },
                  ),
                ),
              ),
            OutlinedButton.icon(
              onPressed: _openSchedule,
              icon: const Icon(Icons.calendar_month_outlined),
              label: const Text('View schedule'),
            ),
            const SizedBox(height: 12),
            Text(alerts.status, style: TextStyle(color: colors.textSecondary)),
            if (!alerts.enabled)
              TextButton(
                onPressed: alerts.busy ? null : alerts.enable,
                child: const Text('Enable assignment alerts'),
              ),
          ],
        ),
      ),
    );
  }
}
