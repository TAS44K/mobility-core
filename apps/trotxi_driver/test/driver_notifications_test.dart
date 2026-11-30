import 'package:dio/dio.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_driver/core/state/driver_notifications.dart';
import 'support/replacement_client.dart';

class Settings implements NotificationSettings {
  Settings(this.authorizationStatus);
  @override
  final AuthorizationStatus authorizationStatus;
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class Messaging implements FirebaseMessaging {
  AuthorizationStatus permission = AuthorizationStatus.authorized;
  int deletes = 0;
  @override
  Future<void> deleteToken() async {
    deletes++;
  }

  @override
  Future<NotificationSettings> getNotificationSettings() async =>
      Settings(permission);
  @override
  Future<String?> getToken({
    String? vapidKey,
    String? serviceWorkerScriptPath,
  }) async => 'test-device-token';
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'assignment inbox is bounded, deduplicated, private to its owner and survives restart',
    () async {
      final api = replacementClient(authenticate: false);
      var refreshed = 0;
      DriverNotifications make() => DriverNotifications(
        api: api,
        refresh: () async {
          refreshed++;
        },
        messaging: Messaging()..permission = AuthorizationStatus.denied,
      );
      final alerts = make();
      alerts.setOwner('driver-a');
      await alerts.sync();
      RemoteMessage message(String id) => RemoteMessage(
        data: {
          'type': 'driver_assignment',
          'notificationId': id,
          'body': 'Do not retain remote free text',
          'route': 'Do not retain route details',
        },
      );
      for (var i = 0; i < DriverNotifications.historyLimit + 5; i++) {
        alerts.receive(message('notice-$i'));
      }
      alerts.receive(message('notice-54'));
      alerts.receive(
        const RemoteMessage(
          data: {'type': 'other', 'notificationId': 'ignored'},
        ),
      );
      expect(alerts.notices, hasLength(DriverNotifications.historyLimit));
      expect(refreshed, 55);
      expect(alerts.unreadCount, DriverNotifications.historyLimit);
      await alerts.markRead('notice-54');
      expect(alerts.unreadCount, DriverNotifications.historyLimit - 1);
      final key = '${api.store.scope.storageKey}.driver-notices.driver-a';
      final stored = await api.store.storage.read(key);
      expect(stored, isNot(contains('Do not retain')));
      alerts.dispose();

      final restored = make();
      addTearDown(restored.dispose);
      restored.setOwner('driver-a');
      // A push can arrive before secure storage has restored its read marker.
      restored.receive(message('notice-54'));
      await restored.sync();
      expect(restored.notices, hasLength(DriverNotifications.historyLimit));
      expect(restored.unreadCount, DriverNotifications.historyLimit - 1);
      await restored.markRead();
      expect(restored.unreadCount, 0);
      restored.setOwner('driver-b');
      expect(restored.notices, isEmpty);
      await restored.sync();
      expect(restored.notices, isEmpty);
      restored.setOwner(null);
      restored.receive(message('signed-out'));
      expect(restored.notices, isEmpty);
    },
  );

  test(
    'driver device registration retries and clears its token on account change and logout',
    () async {
      var fail = true;
      final posts = <Map>[];
      final api = replacementClient(
        authenticate: false,
        dio: Dio()
          ..interceptors.add(
            InterceptorsWrapper(
              onRequest: (o, h) {
                posts.add(Map.from(o.data as Map));
                if (fail) {
                  h.reject(DioException(requestOptions: o));
                  return;
                }
                h.resolve(
                  Response(
                    requestOptions: o,
                    statusCode: 200,
                    data: {
                      'data': {
                        'id': 'device',
                        'platform': 'android',
                        'updatedAt': '2026-09-19T12:00:00Z',
                      },
                    },
                  ),
                );
              },
            ),
          ),
      );
      final messaging = Messaging();
      final alerts = DriverNotifications(
        api: api,
        refresh: () async {},
        messaging: messaging,
      );
      addTearDown(alerts.dispose);
      alerts.setOwner('driver-a');
      await alerts.sync();
      expect(alerts.enabled, isFalse);
      fail = false;
      await alerts.sync();
      expect(alerts.enabled, isTrue);
      expect(posts.last, {'platform': 'android', 'token': 'test-device-token'});
      messaging.permission = AuthorizationStatus.denied;
      await alerts.sync();
      expect(alerts.enabled, isFalse);
      messaging.permission = AuthorizationStatus.authorized;
      alerts.setOwner('driver-b');
      await alerts.sync();
      expect(messaging.deletes, 1);
      expect(alerts.enabled, isTrue);
      alerts.setOwner(null);
      await alerts.sync();
      expect(messaging.deletes, greaterThanOrEqualTo(2));
      expect(alerts.enabled, isFalse);
      expect(
        await api.store.storage.read(
          '${api.store.scope.storageKey}.push-owner',
        ),
        isNull,
      );
    },
  );

  test('denied permission never registers a push device', () async {
    var posts = 0;
    final api = replacementClient(
      authenticate: false,
      dio: Dio()
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (o, h) {
              posts++;
              h.reject(DioException(requestOptions: o));
            },
          ),
        ),
    );
    final alerts = DriverNotifications(
      api: api,
      refresh: () async {},
      messaging: Messaging()..permission = AuthorizationStatus.denied,
    );
    addTearDown(alerts.dispose);
    alerts.setOwner('driver');
    await alerts.sync();
    expect(posts, 0);
    expect(alerts.enabled, isFalse);
    expect(alerts.status, contains('Alerts are off'));
  });
}
