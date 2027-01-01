import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';

import 'replacement_fixture.dart';

class _Settings implements NotificationSettings {
  _Settings(this.authorizationStatus);
  @override
  final AuthorizationStatus authorizationStatus;
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Messaging implements FirebaseMessaging {
  AuthorizationStatus permission = AuthorizationStatus.authorized;
  int deletes = 0;

  @override
  Future<void> deleteToken() async {
    deletes++;
  }

  @override
  Future<NotificationSettings> getNotificationSettings() async =>
      _Settings(permission);

  @override
  Future<NotificationSettings> requestPermission({
    bool alert = true,
    bool announcement = false,
    bool badge = true,
    bool carPlay = false,
    bool criticalAlert = false,
    bool provisional = false,
    bool sound = true,
    bool providesAppNotificationSettings = false,
  }) async => _Settings(permission);

  @override
  Future<String?> getToken({
    String? vapidKey,
    String? serviceWorkerScriptPath,
  }) async => 'test-commuter-token';

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('a bus alert opens the ride, never the inbox, and shows once', () async {
    final fixture = Fixture();
    addTearDown(fixture.api.dispose);
    await fixture.signedIn();
    final calls = <String>[];
    final alerts = CommuterNotifications(
      api: fixture.api,
      messagingOverride: _Messaging(),
      openInbox: () => calls.add('inbox'),
      showForegroundNotice: () => calls.add('notice'),
      openRide: () => calls.add('ride'),
      showBusNearNotice: () => calls.add('bus notice'),
    );
    addTearDown(alerts.dispose);
    RemoteMessage message(String type, String id) =>
        RemoteMessage(data: {'type': type, 'notificationId': id});

    alerts.receiveForeground(message('bus_near', 'a'));
    expect(calls, isEmpty, reason: 'nobody is signed in');
    alerts.setOwner('rider');
    await alerts.sync();
    alerts
      ..receiveForeground(message('bus_near', 'a'))
      ..receiveForeground(message('bus_near', 'a'))
      ..receiveOpened(message('bus_near', 'a'))
      ..receiveForeground(message('inbox_update', 'b'))
      ..receiveOpened(message('inbox_update', 'b'))
      ..receiveOpened(message('something_new', 'c'));
    expect(calls, ['bus notice', 'ride', 'notice', 'inbox']);
  });

  test(
    'registration requires rider consent even when OS permission is granted',
    () async {
      final fixture = Fixture();
      addTearDown(fixture.api.dispose);
      await fixture.signedIn();
      final messaging = _Messaging()..permission = AuthorizationStatus.denied;
      final alerts = CommuterNotifications(
        api: fixture.api,
        messagingOverride: messaging,
        openInbox: () {},
        showForegroundNotice: () {},
      );
      addTearDown(alerts.dispose);
      fixture.reply = (request) {
        if (request.path == '/v1/me/devices') {
          return jsonResponse({
            'data': {
              'id': 'device',
              'platform': 'android',
              'updatedAt': '2026-09-19T12:00:00Z',
            },
          });
        }
        return jsonResponse({
          'error': {'code': 'not_found', 'message': 'Unexpected route'},
        }, 404);
      };
      alerts.setOwner('rider-a');
      await alerts.sync();
      expect(
        fixture.requests.where((r) => r.path == '/v1/me/devices'),
        isEmpty,
      );
      messaging.permission = AuthorizationStatus.authorized;
      await alerts.sync();
      expect(alerts.enabled, isFalse);
      expect(
        fixture.requests.where((r) => r.path == '/v1/me/devices'),
        isEmpty,
      );
      await alerts.enable();
      expect(alerts.enabled, isTrue);
      expect(
        fixture.requests.where((r) => r.path == '/v1/me/devices'),
        hasLength(1),
      );
      alerts.setOwner('rider-b');
      await alerts.sync();
      expect(messaging.deletes, 1);
      expect(alerts.enabled, isFalse);
      expect(
        fixture.requests.where((r) => r.path == '/v1/me/devices'),
        hasLength(1),
      );
      alerts.setOwner('rider-a');
      await alerts.sync();
      expect(alerts.enabled, isTrue);
      expect(
        fixture.requests.where((r) => r.path == '/v1/me/devices'),
        hasLength(greaterThan(1)),
      );
      alerts.setOwner(null);
      await alerts.sync();
      expect(messaging.deletes, 2);
    },
  );
}
