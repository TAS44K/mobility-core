import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';

import 'commuter_fonts.dart';
import 'figma_home_test.dart' show homeFixture, mountHome;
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
  int requests = 0;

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
  }) async {
    requests++;
    return _Settings(permission);
  }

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

  for (final action in ['allow', 'skip', 'deny', 'returning', 'verified']) {
    testWidgets('Home signup reminders: $action', (tester) async {
      await loadCommuterFonts();
      final f = homeFixture(empty: true);
      addTearDown(f.api.dispose);
      final messaging = _Messaging();
      if (action == 'deny') messaging.permission = AuthorizationStatus.denied;
      final alerts = CommuterNotifications(
        api: f.api,
        messagingOverride: messaging,
        openInbox: () {},
        showForegroundNotice: () {},
      );
      addTearDown(alerts.dispose);
      final previous = f.reply;
      var verified = action == 'verified';
      var emails = 0;
      var devices = 0;
      const phone = '0241234567';
      f.reply = (r) {
        switch (r.path) {
          case '/v1/me/standby':
            return jsonResponse(page([]));
          case '/v1/me/phone-registration':
            return jsonResponse(null, 204);
          case '/v1/auth/phone/password':
            return jsonResponse({
              'data': {
                ...tokens()['data']! as Map<String, Object?>,
                'account': {
                  ...account(),
                  'phone': phone,
                  if (verified) 'email': 'ama@example.com',
                },
              },
            });
          case '/v1/me/email-access':
            return jsonResponse({
              'data': {
                'email': 'ama@example.com',
                'passwordEnabled': true,
                'emailVerified': verified,
              },
            });
          case '/v1/me/email-access/verify':
            emails++;
            return jsonResponse({
              'data': {'message': 'Check your inbox.'},
            });
          case '/v1/me/devices':
            devices++;
            return jsonResponse({
              'data': {
                'id': 'device',
                'platform': 'android',
                'updatedAt': timestamp,
              },
            });
          default:
            return previous(r);
        }
      };
      Future<void> signIn() async {
        if (action == 'returning' || verified) {
          await f.api.signInPhonePassword(phone, 'vN4e7q');
        } else {
          await f.signedIn();
          await f.api.finishPhoneRegistration(
            phone: phone,
            firstName: 'Ama',
            lastName: 'Mensah',
            email: 'ama@example.com',
            password: 'vN4e7q',
            acceptedTerms: true,
            termsVersion: '2026-11-22',
          );
        }
      }

      final signingIn = signIn();
      await tester.pump(Duration.zero);
      await tester.pumpAndSettle();
      expect(f.api.currentAccount, isNotNull);
      await signingIn;
      alerts.setOwner(f.api.currentAccount!.id);
      await alerts.sync();
      await mountHome(
        tester,
        f,
        notifications: alerts,
        dark: action == 'deny',
        scale: action == 'skip' ? 2 : 1,
      );
      const output = String.fromEnvironment('DESIGN_OUTPUT');
      if (output.isNotEmpty && (action == 'allow' || action == 'deny')) {
        await expectLater(
          find.byKey(const ValueKey('figma-home-render')),
          matchesGoldenFile(
            '$output/reminders-${action == 'allow' ? 'light' : 'dark'}.png',
          ),
        );
      }
      expect(messaging.requests, 0);
      expect(devices, 0);
      expect(emails, 0);
      if (action == 'verified') {
        expect(find.text('Resend link'), findsNothing);
        expect(
          f.requests.where((r) => r.path == '/v1/me/email-access'),
          isEmpty,
        );
      } else {
        expect(find.text('Verify your email for plan offers'), findsOneWidget);
      }
      if (action == 'returning' || action == 'verified') {
        expect(find.text('Turn on alerts'), findsNothing);
      } else {
        expect(find.textContaining('bus is close'), findsOneWidget);
        final button = find.text(
          action == 'skip' ? 'Not now' : 'Turn on alerts',
        );
        await tester.ensureVisible(button);
        await tester.pumpAndSettle();
        await tester.tap(button);
        await tester.pumpAndSettle();
        expect(messaging.requests, action == 'skip' ? 0 : 1);
        expect(devices, action == 'allow' ? 1 : 0);
        expect(find.text('Turn on alerts'), findsNothing);
        if (action == 'skip') {
          expect(find.textContaining('under Notifications'), findsOneWidget);
          // At large type the list scrolls to reach Not now. Once that
          // section collapses the email card can be above the viewport.
          await tester.drag(find.byType(ListView).first, const Offset(0, 800));
          await tester.pumpAndSettle();
          expect(find.text('Resend link'), findsOneWidget);
          expect(find.text('Turn on alerts'), findsNothing);
        }
        if (action == 'deny') {
          expect(find.textContaining('phone settings'), findsOneWidget);
        }
      }
      if (action == 'allow' || action == 'returning') {
        await tester.tap(find.text('Resend link'));
        await tester.pumpAndSettle();
        expect(emails, 1);
        expect(find.text('Check your inbox.'), findsOneWidget);
        verified = true;
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(find.text('Verify your email for plan offers'), findsNothing);
        expect(messaging.requests, action == 'allow' ? 1 : 0);
      }
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }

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
