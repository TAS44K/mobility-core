import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../Trips/trip_sharing_page.dart';
import '../Trips/shared_trip_page.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_details_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/wallet_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/standby_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';

/// Server-owned history; push alerts are only hints to refresh this page.
class NotificationsInboxPage extends StatefulWidget {
  const NotificationsInboxPage({super.key, required this.client});
  final CommuterApi client;

  @override
  State<NotificationsInboxPage> createState() => _NotificationsInboxPageState();
}

class _NotificationsInboxPageState extends State<NotificationsInboxPage> {
  final List<RiderNotification> _items = [];
  String? _cursor;
  bool _loading = true;
  bool _loadingMore = false;
  bool _unreadOnly = false;
  int _unreadCount = 0;
  Object? _error;
  int _requestRevision = 0;
  CommuterNotifications? _notifications;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final next = CommuterNotificationsScope.maybeOf(context);
    if (identical(next, _notifications)) return;
    _notifications?.detachInbox(_load);
    _notifications = next;
    _notifications?.attachInbox(_load);
  }

  @override
  void dispose() {
    _notifications?.detachInbox(_load);
    super.dispose();
  }

  Future<void> _load({bool more = false}) async {
    if (more && (_loadingMore || _cursor == null)) return;
    final generation = widget.client.sessionGeneration;
    final revision = more ? _requestRevision : ++_requestRevision;
    final unreadOnly = _unreadOnly;
    setState(() {
      if (more) {
        _loadingMore = true;
      } else {
        _loading = true;
        _error = null;
      }
    });
    try {
      final page = await widget.client.notificationPage(
        cursor: more ? _cursor : null,
        unreadOnly: unreadOnly,
      );
      final count = more
          ? _unreadCount
          : await widget.client.notificationUnreadCount();
      if (!mounted ||
          generation != widget.client.sessionGeneration ||
          revision != _requestRevision) {
        return;
      }
      setState(() {
        _unreadCount = count;
        if (!more) _items.clear();
        final known = _items.map((item) => item.id).toSet();
        _items.addAll(page.data.where((item) => known.add(item.id)));
        _cursor = page.page.nextCursor;
      });
    } catch (error) {
      if (!mounted ||
          generation != widget.client.sessionGeneration ||
          revision != _requestRevision) {
        return;
      }
      setState(() => _error = error);
    } finally {
      if (mounted &&
          generation == widget.client.sessionGeneration &&
          revision == _requestRevision) {
        setState(() {
          _loading = false;
          _loadingMore = false;
        });
      }
    }
  }

  Future<void> _markAll() async {
    try {
      await widget.client.markAllNotificationsRead();
      if (mounted) await _load();
    } catch (_) {
      if (mounted) _message('Could not mark notifications as read.');
    }
  }

  Future<void> _open(RiderNotification notification) async {
    try {
      if (notification.readAt == null) {
        final changed = await widget.client.markNotificationRead(
          notification.id,
        );
        if (!mounted) return;
        final index = _items.indexWhere((item) => item.id == notification.id);
        if (index >= 0) {
          setState(() {
            _items[index] = changed;
            if (_unreadCount > 0) _unreadCount--;
          });
        }
      }
    } catch (_) {
      if (mounted) _message('Could not mark this notification as read.');
    }
    if (!mounted) return;
    if (notification.kind == RiderNotificationKindEnum.tripSharingRequest) {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => TripSharingPage(
            client: widget.client,
            reservationId: notification.target.id,
          ),
        ),
      );
    } else if (notification.target.type ==
        RiderNotificationTargetTypeEnum.sharedTrip) {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => SharedTripPage(
            client: widget.client,
            accessId: notification.target.id,
          ),
        ),
      );
    } else if (notification.target.type ==
        RiderNotificationTargetTypeEnum.reservation) {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => TripDetailsPage(
            client: widget.client,
            reservationId: notification.target.id,
          ),
        ),
      );
    } else if (notification.target.type ==
        RiderNotificationTargetTypeEnum.standby) {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => StandbyPage(
            client: widget.client,
            applicationId: notification.target.id,
          ),
        ),
      );
    } else {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(
            appBar: CommuterDetailBar(title: const Text('Wallet')),
            body: WalletTab(client: widget.client),
          ),
        ),
      );
    }
    if (mounted && _unreadOnly) await _load();
  }

  void _message(String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  bool _startsDay(int index) {
    if (index == 0) return true;
    final current = _items[index].createdAt.toLocal();
    final previous = _items[index - 1].createdAt.toLocal();
    return current.year != previous.year ||
        current.month != previous.month ||
        current.day != previous.day;
  }

  String _dayLabel(DateTime value) {
    final date = value.toLocal();
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(date.year, date.month, date.day);
    final difference = today.difference(day).inDays;
    if (difference == 0) return 'Today';
    if (difference == 1) return 'Yesterday';
    return DateFormat('EEE, d MMM').format(date);
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: CommuterDetailBar(
        showInbox: false,
        title: const Text(
          'Notifications',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          IconButton(
            onPressed: _loading ? null : _markAll,
            tooltip: 'Mark all read',
            icon: const Icon(Icons.done_all_rounded),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
              children: [
                const Text('Your journeys, bookings and account updates.'),
                const SizedBox(height: 20),
                _InboxFilter(
                  unreadOnly: _unreadOnly,
                  unreadCount: _unreadCount,
                  onChanged: (value) {
                    if (value == _unreadOnly) return;
                    setState(() => _unreadOnly = value);
                    _load();
                  },
                ),
                const SizedBox(height: 16),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 12,
                  children: [
                    Text('Recent updates', style: AppTypography.label),
                    TextButton(
                      onPressed: _loading || _unreadCount == 0
                          ? null
                          : _markAll,
                      child: const Text('Mark all as read'),
                    ),
                  ],
                ),
                if (_loading)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(child: CircularProgressIndicator()),
                  ),
                if (_error != null) ...[
                  const Text('Could not load notifications.'),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
                if (!_loading && _error == null && _items.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 40),
                    child: Column(
                      children: [
                        Icon(
                          Icons.notifications_none_rounded,
                          size: 38,
                          color: colors.actionSecondary,
                        ),
                        const SizedBox(height: 16),
                        Text(
                          _unreadOnly ? 'All caught up' : 'Nothing here yet',
                          style: AppTypography.title,
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'New journey, sharing and account updates will appear here.',
                        ),
                      ],
                    ),
                  ),
                for (var index = 0; index < _items.length; index++) ...[
                  if (_startsDay(index))
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text(
                        _dayLabel(_items[index].createdAt),
                        style: AppTypography.label,
                      ),
                    ),
                  _InboxItem(
                    item: _items[index],
                    copy: notificationCopy(_items[index].kind),
                    onTap: () => _open(_items[index]),
                  ),
                  const SizedBox(height: 8),
                ],
                if (_cursor != null)
                  TextButton(
                    onPressed: _loadingMore ? null : () => _load(more: true),
                    child: Text(_loadingMore ? 'Loading…' : 'Load more'),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _InboxFilter extends StatelessWidget {
  const _InboxFilter({
    required this.unreadOnly,
    required this.unreadCount,
    required this.onChanged,
  });

  final int unreadCount;

  final bool unreadOnly;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Container(
      height: 48 + (MediaQuery.textScalerOf(context).scale(14) - 14) * 2,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final entry in [
            (false, 'All'),
            (true, unreadCount == 0 ? 'Unread' : 'Unread · $unreadCount'),
          ])
            Expanded(
              child: Semantics(
                selected: unreadOnly == entry.$1,
                button: true,
                child: InkWell(
                  onTap: () => onChanged(entry.$1),
                  borderRadius: BorderRadius.circular(10),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 160),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: unreadOnly == entry.$1
                          ? colors.actionPrimaryDefault
                          : Colors.transparent,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      entry.$2,
                      style: AppTypography.label.copyWith(
                        color: unreadOnly == entry.$1
                            ? Colors.white
                            : colors.textSecondary,
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _InboxItem extends StatelessWidget {
  const _InboxItem({
    required this.item,
    required this.copy,
    required this.onTap,
  });

  final RiderNotification item;
  final (String, String, IconData) copy;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final unread = item.readAt == null;
    return Material(
      color: colors.surfaceElevated,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: colors.borderSubtle),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  color: colors.actionPrimaryDefault.withValues(alpha: .1),
                  shape: BoxShape.circle,
                ),
                child: Icon(copy.$3, size: 21, color: colors.actionSecondary),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      notificationCategory(item.kind),
                      style: AppTypography.caption.copyWith(
                        color: colors.actionSecondary,
                      ),
                    ),
                    const SizedBox(height: 5),
                    Text(
                      copy.$1,
                      style: AppTypography.label.copyWith(
                        color: colors.textPrimary,
                        fontWeight: unread ? FontWeight.w700 : FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      copy.$2,
                      style: AppTypography.caption.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 5),
                    Text(
                      notificationRelativeTime(item.createdAt),
                      style: AppTypography.caption.copyWith(
                        color: colors.textTertiary,
                      ),
                    ),
                  ],
                ),
              ),
              if (unread) ...[
                const SizedBox(width: 8),
                Container(
                  width: 8,
                  height: 8,
                  margin: const EdgeInsets.only(top: 5),
                  decoration: BoxDecoration(
                    color: colors.actionSecondary,
                    shape: BoxShape.circle,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// No provider content or mutable route label is embedded in a push payload.
/// The first-party target is opened after this safe, local copy is shown.
(String, String, IconData) notificationCopy(
  RiderNotificationKindEnum kind,
) => switch (kind) {
  RiderNotificationKindEnum.tripSharingRequest => (
    'Someone wants to follow your trip',
    'Review this request before sharing any journey or location details.',
    Icons.person_add_outlined,
  ),
  RiderNotificationKindEnum.tripSharingApproved => (
    'Trip sharing approved',
    'You can now follow the journey. Open to check the latest status.',
    Icons.share_outlined,
  ),
  RiderNotificationKindEnum.tripSharingDeclined => (
    'Sharing request declined',
    'The rider did not approve your request. No journey details were shared.',
    Icons.person_off_outlined,
  ),
  RiderNotificationKindEnum.tripSharingRevoked => (
    'Trip sharing stopped',
    'Access to this journey has been removed.',
    Icons.link_off,
  ),
  RiderNotificationKindEnum.seatAsk => (
    'Confirm your ride',
    'Tell us whether you’re travelling.',
    Icons.event_seat_outlined,
  ),
  RiderNotificationKindEnum.seatHeld => (
    'Ride confirmed',
    'Your seat is reserved.',
    Icons.check_circle_outline,
  ),
  RiderNotificationKindEnum.seatUnseated => (
    'Seat unavailable',
    'Open your trip for the latest status.',
    Icons.info_outline,
  ),
  RiderNotificationKindEnum.rideUsed => (
    'Ride used',
    'One ride was deducted when you boarded.',
    Icons.directions_bus_outlined,
  ),
  RiderNotificationKindEnum.creditConverted => (
    'Ride Credit added',
    'Unused rides were converted to your wallet.',
    Icons.account_balance_wallet_outlined,
  ),
  RiderNotificationKindEnum.tripChanged => (
    'Trip updated',
    'Your trip details have changed.',
    Icons.update_outlined,
  ),
  RiderNotificationKindEnum.tripCancelled => (
    'Trip cancelled',
    'Open your trip for the latest status.',
    Icons.event_busy_outlined,
  ),
  RiderNotificationKindEnum.standbyOffered => (
    'A place is available',
    'Review your standby offer before it expires.',
    Icons.hourglass_bottom,
  ),
  _ => ('Trip update', 'Open for details.', Icons.notifications_outlined),
};

String notificationCategory(RiderNotificationKindEnum kind) {
  if (kind.name.startsWith('tripSharing')) return 'TRIP SHARING';
  if (kind == RiderNotificationKindEnum.creditConverted) return 'PAYMENT';
  if (kind == RiderNotificationKindEnum.seatAsk ||
      kind == RiderNotificationKindEnum.seatHeld ||
      kind == RiderNotificationKindEnum.standbyOffered) {
    return 'BOOKING';
  }
  return 'TRIP UPDATE';
}

String notificationRelativeTime(DateTime createdAt, {DateTime? now}) {
  final age = (now ?? DateTime.now()).difference(createdAt);
  if (age.inMinutes < 1) return 'Just now';
  if (age.inHours < 1) return '${age.inMinutes} min ago';
  if (age.inDays < 1) return '${age.inHours} hr ago';
  if (age.inDays == 1) return 'Yesterday';
  return DateFormat('d MMM').format(createdAt.toLocal());
}
