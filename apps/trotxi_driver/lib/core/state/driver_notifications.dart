import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import '../api/driver_api.dart';
import 'foreground_refresh.dart';

class DriverNotice {
  const DriverNotice({
    required this.id,
    required this.receivedAt,
    this.read = false,
  });
  final String id;
  final DateTime receivedAt;
  final bool read;
}

/// Push is a hint to re-read current assignments, never an authorization source.
/// Lock-screen messages carry no route, trip, driver or rider information.
class DriverNotifications extends ChangeNotifier {
  DriverNotifications({
    required this.api,
    required this.refresh,
    this._messaging,
  });
  final DriverApi api;
  final Future<void> Function() refresh;
  final FirebaseMessaging? _messaging;
  FirebaseMessaging get messaging => _messaging ?? FirebaseMessaging.instance;
  final List<StreamSubscription<dynamic>> _subscriptions = [];
  final Set<String> _seen = {};
  static const historyLimit = 50;
  final List<DriverNotice> _notices = [];
  int _inboxRevision = 0;
  Future<void> _inboxWrites = Future.value();
  List<DriverNotice> get notices => List.unmodifiable(_notices);
  int get unreadCount => _notices.where((item) => !item.read).length;
  ForegroundRefresh? _retry;
  String? _owner;
  bool _disposed = false;
  bool _busy = false;
  bool enabled = false;
  String status = 'Enable assignment alerts on this device.';
  String? notice;
  Future<void> _tail = Future.value();

  void start() {
    unawaited(sync());
    try {
      _subscriptions.add(FirebaseMessaging.onMessage.listen(receive));
      _subscriptions.add(FirebaseMessaging.onMessageOpenedApp.listen(receive));
      _subscriptions.add(
        messaging.onTokenRefresh.listen(
          (_) => unawaited(sync()),
          onError: (Object _) {},
        ),
      );
      _retry = ForegroundRefresh(() async {
        if (_owner != null && !enabled) await sync();
      }, interval: const Duration(seconds: 30));
      messaging
          .getInitialMessage()
          .then((m) {
            if (m != null) receive(m);
          })
          .catchError((Object _) {});
    } catch (_) {
      status =
          'Notifications are unavailable. You can still refresh your schedule.';
    }
  }

  void setOwner(String? owner) {
    if (_owner == owner) return;
    _owner = owner;
    enabled = false;
    notice = null;
    _seen.clear();
    _notices.clear();
    final revision = ++_inboxRevision;
    if (owner != null) unawaited(_loadInbox(owner, revision));
    if (!_disposed) notifyListeners();
    unawaited(sync());
  }

  Future<void> enable() async {
    try {
      await messaging.requestPermission(alert: true, badge: true, sound: true);
      await sync();
    } catch (_) {
      status =
          'Notifications are unavailable. You can still refresh your schedule.';
      if (!_disposed) notifyListeners();
    }
  }

  Future<void> sync() {
    final task = _tail.then((_) => _sync());
    _tail = task.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return task;
  }

  Future<void> _sync() async {
    if (_disposed) return;
    final owner = _owner;
    final generation = api.store.generation;
    final key = '${api.store.scope.storageKey}.push-owner';
    _busy = true;
    enabled = false;
    try {
      final previous = await api.store.storage.read(key);
      if (owner == null || (previous != null && previous != owner)) {
        await messaging.deleteToken();
        await api.store.storage.delete(key);
      }
      if (_disposed || owner != _owner || owner == null) return;
      final permission = await messaging.getNotificationSettings();
      if (permission.authorizationStatus != AuthorizationStatus.authorized &&
          permission.authorizationStatus != AuthorizationStatus.provisional) {
        status = 'Alerts are off. Enable them here or in your phone settings.';
        return;
      }
      if (defaultTargetPlatform == TargetPlatform.iOS &&
          await messaging.getAPNSToken() == null) {
        status = 'Apple push setup is not available on this device yet.';
        return;
      }
      final token = await messaging.getToken();
      if (token == null || _disposed || owner != _owner) return;
      api.ensureSession(generation);
      await api.post(
        '/v1/me/devices',
        wire.DeviceResponse.serializer,
        body: {'platform': api.metadata.platform, 'token': token},
      );
      if (_disposed || owner != _owner) return;
      await api.store.storage.write(key, owner);
      enabled = true;
      status = 'Assignment alerts enabled on this device.';
    } catch (_) {
      enabled = false;
      status =
          'Could not register alerts. We will retry while the app is open.';
    } finally {
      _busy = false;
      if (!_disposed) notifyListeners();
    }
  }

  /// Save only an allowlisted assignment notice, never provider free text.
  void receive(RemoteMessage message) {
    if (_disposed ||
        _owner == null ||
        message.data['type'] != 'driver_assignment') {
      return;
    }
    final id = message.data['notificationId'];
    if (id is! String || !_validId(id) || !_seen.add(id)) return;
    if (_seen.length > 100) _seen.remove(_seen.first);
    _notices.insert(
      0,
      DriverNotice(id: id, receivedAt: DateTime.now().toUtc()),
    );
    if (_notices.length > historyLimit) _notices.removeLast();
    unawaited(_saveInbox());
    notice = 'Operations updated your schedule. Check your assignments.';
    notifyListeners();
    unawaited(refresh());
  }

  bool get busy => _busy;

  static bool _validId(String id) =>
      RegExp(r'^[A-Za-z0-9_-]{1,128}$').hasMatch(id);
  String _inboxKey(String owner) =>
      '${api.store.scope.storageKey}.driver-notices.$owner';

  Future<void> _loadInbox(String owner, int revision) async {
    try {
      final raw = await api.store.storage.read(_inboxKey(owner));
      if (_disposed ||
          owner != _owner ||
          revision != _inboxRevision ||
          raw == null) {
        return;
      }
      final decoded = jsonDecode(raw);
      if (decoded is! List) return;
      final saved = <String, DriverNotice>{};
      for (final row in decoded.take(historyLimit)) {
        if (row is! Map ||
            row['id'] is! String ||
            row['receivedAt'] is! String) {
          continue;
        }
        final id = row['id'] as String;
        final at = DateTime.tryParse(row['receivedAt'] as String);
        if (!_validId(id) || at == null) continue;
        saved[id] = DriverNotice(
          id: id,
          receivedAt: at,
          read: row['read'] == true,
        );
      }
      // Reading is monotonic, including a duplicate push during restoration.
      for (final item in _notices) {
        final previous = saved[item.id];
        saved[item.id] = DriverNotice(
          id: item.id,
          receivedAt:
              previous != null && previous.receivedAt.isBefore(item.receivedAt)
              ? previous.receivedAt
              : item.receivedAt,
          read: item.read || previous?.read == true,
        );
      }
      final merged = saved.values.toList()
        ..sort((a, b) => b.receivedAt.compareTo(a.receivedAt));
      _notices
        ..clear()
        ..addAll(merged.take(historyLimit));
      _seen.addAll(_notices.map((item) => item.id));
      notifyListeners();
      await _saveInbox();
    } catch (_) {
      /* A missing history must not block assignments or push. */
    }
  }

  Future<void> _saveInbox() {
    final owner = _owner;
    if (owner == null) return Future.value();
    final value = jsonEncode(
      _notices
          .map(
            (item) => {
              'id': item.id,
              'receivedAt': item.receivedAt.toIso8601String(),
              'read': item.read,
            },
          )
          .toList(),
    );
    final key = _inboxKey(owner);
    _inboxWrites = _inboxWrites
        .then((_) => api.store.storage.write(key, value))
        .catchError((Object _) {});
    return _inboxWrites;
  }

  Future<void> markRead([String? id]) {
    for (var i = 0; i < _notices.length; i++) {
      final item = _notices[i];
      if (id == null || item.id == id) {
        _notices[i] = DriverNotice(
          id: item.id,
          receivedAt: item.receivedAt,
          read: true,
        );
      }
    }
    if (!_disposed) notifyListeners();
    return _saveInbox();
  }

  void dismiss() {
    notice = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _inboxRevision++;
    _retry?.dispose();
    for (final subscription in _subscriptions) {
      unawaited(subscription.cancel());
    }
    super.dispose();
  }
}
