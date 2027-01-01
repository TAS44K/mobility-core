import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/notifications_inbox_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_notification.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';

import 'replacement_fixture.dart';

void main() {
  test('all rider event kinds have safe local inbox copy', () {
    for (final kind in RiderNotificationKindEnum.values) {
      final (title, body, icon) = notificationCopy(kind);
      expect(title, isNotEmpty);
      expect(body, isNotEmpty);
      expect(icon, isA<IconData>());
      expect('$title $body', isNot(contains('@')));
    }
  });

  test('notification labels use relative time without a refresh timer', () {
    final now = DateTime.utc(2026, 11, 28, 12);
    expect(
      notificationRelativeTime(
        now.subtract(const Duration(seconds: 30)),
        now: now,
      ),
      'Just now',
    );
    expect(
      notificationRelativeTime(
        now.subtract(const Duration(minutes: 12)),
        now: now,
      ),
      '12 min ago',
    );
    expect(
      notificationCategory(RiderNotificationKindEnum.tripSharingRequest),
      'TRIP SHARING',
    );
    expect(
      notificationCategory(RiderNotificationKindEnum.creditConverted),
      'PAYMENT',
    );
  });

  testWidgets('settings state the real reminder hour and offer no choice', (
    tester,
  ) async {
    final fixture = Fixture();
    await fixture.signedIn();
    fixture.reply = (request) => ResponseBody.fromString(
      jsonEncode({
        'data': {
          'dailyAskTime': '18:30',
          'optionalUpdatesEnabled': false,
          'updatedAt': timestamp,
          'version': 2,
        },
      }),
      200,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
        'etag': ['"notification-preferences:2"'],
      },
    );
    await tester.runAsync(() async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: ProfileNotificationsPage(client: fixture.api),
        ),
      );
      for (
        var i = 0;
        i < 100 && find.text('Daily seat reminder').evaluate().isEmpty;
        i++
      ) {
        await Future<void>.delayed(const Duration(milliseconds: 10));
        await tester.pump();
      }
    });
    // The saved time changes nothing, so showing it would be a false promise.
    expect(find.text('6:30 PM'), findsNothing);
    expect(
      find.textContaining('at about 9 PM the evening before'),
      findsOneWidget,
    );
    expect(fixture.requests.single.path, '/v1/me/notification-preferences');
    await tester.runAsync(() async {
      await tester.tap(find.byType(Switch));
      await Future<void>.delayed(const Duration(milliseconds: 50));
    });
    await tester.pump();
    expect(bodyOf(fixture.requests.last), {
      'dailyAskTime': '18:30',
      'optionalUpdatesEnabled': true,
    });
    await tester.pumpWidget(const SizedBox.shrink());
    fixture.api.dispose();
  });

  testWidgets(
    'another alert refreshes the open inbox without opening the offer',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await f.signedIn();
      final alerts = CommuterNotifications(
        api: f.api,
        openInbox: () {},
        showForegroundNotice: () {},
      )..setOwner('rider');
      addTearDown(alerts.dispose);
      await alerts.sync();
      var offered = false;
      f.reply = (request) {
        if (request.path == '/v1/me/notifications/unread-count') {
          return jsonResponse({
            'data': {'unreadCount': offered ? 1 : 0},
          });
        }
        return jsonResponse(
          page([
            if (offered)
              {
                'id': 'notification',
                'kind': 'standby_offered',
                'target': {'type': 'standby', 'id': 'application'},
                'createdAt': timestamp,
                'readAt': null,
              },
          ]),
        );
      };
      await tester.pumpWidget(
        CommuterNotificationsScope(
          notifications: alerts,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: NotificationsInboxPage(client: f.api),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('A place is available'), findsNothing);
      expect(find.byTooltip('Mark all read'), findsNothing);
      expect(find.text('Mark all as read'), findsNothing);
      offered = true;
      await alerts.sync();
      await tester.pumpAndSettle();
      expect(find.text('A place is available'), findsNothing);
      expect(alerts.refreshOpenInbox(), isTrue);
      await tester.pumpAndSettle();
      expect(find.text('A place is available'), findsOneWidget);
      expect(find.byType(NotificationsInboxPage), findsOneWidget);
      expect(
        f.requests.where((r) => r.path == '/v1/me/notifications'),
        hasLength(2),
      );
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
      await tester.pumpWidget(const SizedBox.shrink());
      expect(alerts.refreshOpenInbox(), isFalse);
    },
  );

  testWidgets('mark all remains available when the loaded page is read', (
    tester,
  ) async {
    final fixture = Fixture();
    addTearDown(fixture.api.dispose);
    await fixture.signedIn();
    final notification = {
      'id': '26a51489-63b5-4c24-9d6f-e3f16d72d807',
      'kind': 'seat_ask',
      'target': {
        'type': 'reservation',
        'id': '08ed1605-1cd0-4571-af5b-c33b1c3c719e',
      },
      'createdAt': timestamp,
      'readAt': timestamp,
    };
    fixture.reply = (request) {
      if (request.path == '/v1/me/notifications/unread-count') {
        return jsonResponse({
          'data': {'unreadCount': 1},
        });
      }
      if (request.path == '/v1/me/notifications/read') {
        return jsonResponse({
          'data': {'readCount': 1},
        });
      }
      return jsonResponse(page([notification], 'older-page'));
    };

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: NotificationsInboxPage(client: fixture.api),
      ),
    );
    await tester.pumpAndSettle();

    final actionFinder = find.ancestor(
      of: find.byIcon(Icons.done_all_rounded),
      matching: find.byType(IconButton),
    );
    final action = tester.widget<IconButton>(actionFinder);
    expect(action.onPressed, isNotNull);
    await tester.tap(find.byTooltip('Mark all read'));
    await tester.pumpAndSettle();
    expect(
      fixture.requests.where(
        (request) =>
            request.method == 'POST' &&
            request.path == '/v1/me/notifications/read',
      ),
      hasLength(1),
    );
  });
}
