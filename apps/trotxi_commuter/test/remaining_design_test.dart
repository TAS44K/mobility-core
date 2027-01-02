import 'journey_search_test.dart'
    show catalogEntry, scheduleData, settleRequests, unavailable;
import 'dart:convert';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_details_page.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/full_name_page.dart';
import 'package:trotxi_commuter/core/notifications/commuter_notifications.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/auto_renewal_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/checkout_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/commute_picker.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/commuter_preference.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/email_security_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/help_support_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/notifications_inbox_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/personal_info.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/phone_verification_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_notification.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_security.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/profile_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/reservation_trips_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/departures_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/standby_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/wallet_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'figma_home_test.dart' show mountHome;
import 'replacement_fixture.dart';

const _pages = [
  'profile',
  'security',
  'email',
  'password',
  'phone',
  'personal',
  'commute',
  'notifications',
  'inbox',
  'wallet',
  'waitlist-empty',
  'waitlist',
  'offer',
  'payments',
  'renewal',
  'renewal-empty',
  'trips',
  'departures',
  'route-picker',
  'support',
  'trip-details',
  'trip-cancelled',
  'full-name',
];

Map<String, Object?> _money(int value) => {
  'amountMinor': value,
  'currency': 'GHS',
};
Map<String, Object?> _terms() => {
  'coverageStart': '2030-10-11',
  'coverageEnd': '2030-11-10',
  'price': _money(126000),
  'legs': [
    for (final direction in ['outbound', 'return'])
      {
        'direction': direction,
        'scheduleId': '$direction-schedule',
        'patternVersionId': '$direction-version',
        'pickupOccurrenceId': '$direction-pickup',
        'dropoffOccurrenceId': '$direction-dropoff',
        'fareId': 'fare',
        'fare': _money(3000),
        'pickupName': direction == 'outbound' ? 'Circle' : 'Madina',
        'dropoffName': direction == 'outbound' ? 'Madina' : 'Circle',
        'ridesGranted': 21,
        'travelDays': [1, 2, 3, 4, 5],
        'creditPerUnusedRide': _money(500),
      },
  ],
};
Map<String, Object?> _application(String state) => {
  'id': 'application',
  'riderId': 'rider',
  'riderName': 'Ama Mensah',
  'routeName': 'Circle to Madina',
  'state': state,
  'createdAt': timestamp,
  'travelDays': [1, 2, 3, 4, 5],
  'selection': {
    'plan': 'monthly',
    'routeId': 'route',
    'useCredit': false,
    'legs': [
      for (final direction in ['outbound', 'return'])
        {
          'direction': direction,
          'scheduleId': 's-$direction',
          'patternVersionId': 'v-$direction',
          'pickupOccurrenceId': '$direction-1',
          'dropoffOccurrenceId': '$direction-2',
        },
    ],
  },
  'offer':
      state == 'offered' || state == 'completed' || state == 'checkout_open'
      ? {
          'id': 'offer',
          'state': state == 'offered' ? 'offered' : 'checkout_open',
          'expiresAt': '2030-10-10T18:00:00Z',
          'purchaseId': state == 'offered' ? null : 'purchase',
          'terms': _terms(),
        }
      : null,
};

Fixture _fixture(
  String pageName, {
  String purchaseState = 'fulfilled',
  String collection = 'successful',
  String purchaseId = 'purchase',
  bool linkReady = false,
  String? failureCode,
}) {
  final fixture = Fixture();
  var acceptAttempts = 0;
  // Layout tests exercise the generated contracts without an OS token queue.
  fixture.transport.dio.interceptors.removeWhere(
    (i) => i is wire.AuthInterceptor,
  );
  fixture.reply = (r) {
    if (r.path == '/v1/me/notifications/unread-count') {
      return jsonResponse({
        'data': {'unreadCount': 1},
      });
    }
    if (r.path == '/v1/me') {
      return jsonResponse({
        'data': {
          ...account('Ama Mensah'),
          'firstName': 'Ama',
          'lastName': 'Mensah',
          'phone': '+233241234567',
        },
      });
    }
    if (r.path == '/v1/me/reservations/reserved') {
      return jsonResponse({
        'data': {
          'reservation': {
            'id': 'reserved',
            'tripId': 'trip',
            'travelDate': '2026-10-11',
            'direction': 'outbound',
            'status': pageName == 'trip-cancelled'
                ? 'operator_cancelled'
                : 'reserved',
            'source': 'confirmation',
            'pickupOccurrenceId': 'pickup',
            'dropoffOccurrenceId': 'dropoff',
            'createdAt': timestamp,
            'updatedAt': timestamp,
            'version': 1,
          },
          'route': {'id': 'route', 'name': 'Circle to Madina'},
          'trip': {
            'id': 'trip',
            'scheduledAt': '2026-10-11T06:30:00Z',
            'status': 'scheduled',
            'vehicleLabel': 'Bus 1',
          },
          'pickupStop': null,
          'dropoffStop': null,
        },
      });
    }
    if (r.path == '/v1/me/email-access') {
      return jsonResponse({
        'data': {
          'email': 'ama@example.com',
          'passwordEnabled': true,
          'emailVerified': true,
        },
      });
    }
    if (r.path == '/v1/me/verification') {
      return jsonResponse({
        'data': {
          'phone': {
            'status': 'verified',
            'maskedNumber': '+233 ** *** 4567',
            'verifiedAt': timestamp,
          },
          'standbyEligible': true,
          'missing': <String>[],
        },
      });
    }
    if (r.path == '/v1/me/auto-renewal') {
      return jsonResponse({
        'data': {
          'enabled': false,
          'upcoming': null,
          'card': pageName == 'renewal-empty'
              ? null
              : {
                  'brand': 'Visa',
                  'last4': '4838',
                  'expMonth': 12,
                  'expYear': 2030,
                },
        },
      });
    }
    if (r.path == '/v1/me/notification-preferences') {
      return ResponseBody.fromString(
        jsonEncode({
          'data': {
            'dailyAskTime': '17:00',
            'optionalUpdatesEnabled': false,
            'updatedAt': timestamp,
            'version': 1,
          },
        }),
        200,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
          'etag': ['"notification-preferences:1"'],
        },
      );
    }
    if (r.path == '/v1/me/membership') {
      return jsonResponse({
        'data': {
          'membership': pageName == 'wallet'
              ? {'id': 'member', 'lifecycle': 'open'}
              : null,
          'coverage': pageName == 'wallet'
              ? {
                  'id': 'wallet-period',
                  'startsAt': '2030-10-11T00:00:00Z',
                  'endsAt': '2030-11-10T00:00:00Z',
                  'state': 'open',
                  'paused': false,
                  'renewalMode': 'manual',
                }
              : null,
          'upcomingCoverage': null,
          'lastCoverageEndedAt': null,
          'commute': pageName == 'wallet'
              ? {
                  'id': 'commute',
                  'routeId': 'route',
                  'routeName': 'Circle to Madina',
                  'effectiveFrom': '2030-10-11',
                  'effectiveTo': null,
                  'legs': [
                    {
                      'direction': 'outbound',
                      'scheduleId': 'outbound-schedule',
                      'patternVersionId': 'outbound-version',
                      'pickupOccurrenceId': 'outbound-pickup',
                      'dropoffOccurrenceId': 'outbound-dropoff',
                      'localDeparture': '06:30',
                      'timeZone': 'Africa/Accra',
                      'pickupName': 'Circle',
                      'dropoffName': 'Madina',
                    },
                    {
                      'direction': 'return',
                      'scheduleId': 'return-schedule',
                      'patternVersionId': 'return-version',
                      'pickupOccurrenceId': 'return-pickup',
                      'dropoffOccurrenceId': 'return-dropoff',
                      'localDeparture': '17:30',
                      'timeZone': 'Africa/Accra',
                      'pickupName': 'Madina',
                      'dropoffName': 'Circle',
                    },
                  ],
                }
              : null,
          'access': {'canReserve': pageName == 'wallet', 'blocks': <String>[]},
          'entitlements': {
            'remainingRides': pageName == 'wallet' ? 12 : 0,
            'credit': _money(pageName == 'wallet' ? 1800 : 0),
            'heldCredit': _money(0),
            'availableCredit': _money(pageName == 'wallet' ? 1800 : 0),
          },
        },
      });
    }
    final accepting = r.path == '/v1/me/standby/application/accept';
    if (r.path == '/v1/me/purchases/purchase' || accepting) {
      if (accepting) acceptAttempts++;
      return jsonResponse({
        'data': {
          'id': purchaseId,
          'plan': 'monthly',
          'state': purchaseState,
          'collectionState': collection,
          'price': _money(126000),
          'appliedCredit': _money(0),
          'cashDue': _money(126000),
          'checkout': !linkReady && acceptAttempts < 2
              ? null
              : {
                  'url': 'https://checkout.paystack.com/test',
                  'expiresAt': null,
                },
          'billingPeriodId': purchaseState == 'fulfilled' ? 'period' : null,
          'failureCode': failureCode,
          'createdAt': timestamp,
          'offerTerms': _terms(),
        },
      }, accepting ? 201 : 200);
    }
    if (r.path == '/v1/me/purchases') {
      return jsonResponse(
        page(
          pageName == 'payments' || pageName == 'wallet'
              ? [
                  {
                    'id': 'private-purchase-id',
                    'plan': 'monthly',
                    'state': 'fulfilled',
                    'collectionState': 'successful',
                    'price': _money(126000),
                    'appliedCredit': _money(0),
                    'cashDue': _money(126000),
                    'checkout': null,
                    'billingPeriodId': pageName == 'wallet'
                        ? 'wallet-period'
                        : 'private-period-id',
                    'failureCode': null,
                    'createdAt': timestamp,
                    'offerTerms': _terms(),
                  },
                ]
              : [],
        ),
      );
    }
    if (r.path == '/v1/me/standby') {
      return jsonResponse(
        page(
          pageName == 'waitlist'
              ? [_application('submitted')]
              : pageName == 'offer'
              ? [_application('offered')]
              : pageName == 'completed' || pageName == 'checkout_open'
              ? [_application(pageName)]
              : [],
        ),
      );
    }
    if ([
      '/v1/me/route-interests',
      '/v1/me/ride-entries',
      '/v1/me/reservations',
      '/v1/me/commute-requests',
      '/v1/routes',
      '/v1/route-catalog',
      '/v1/trips',
      '/v1/me/notifications',
    ].contains(r.path)) {
      return jsonResponse(page([]));
    }
    throw StateError('Missing design fixture: ${r.method} ${r.path}');
  };
  return fixture;
}

Widget _screen(String name, Fixture f) => switch (name) {
  'profile' => Scaffold(body: ProfileTab(client: f.api)),
  'security' => ProfileSecurityPage(client: f.api),
  'trip-details' ||
  'trip-cancelled' => TripDetailsPage(client: f.api, reservationId: 'reserved'),
  'full-name' => FullNamePage(client: f.api, requiredForSignup: true),
  'email' => EmailSecurityPage(
    client: f.api,
    section: EmailSecuritySection.email,
  ),
  'password' => EmailSecurityPage(
    client: f.api,
    section: EmailSecuritySection.password,
  ),
  'phone' => PhoneVerificationPage(client: f.api),
  'personal' => PersonalInfoPage(
    client: f.api,
    initialUser: wire.Account(
      (b) => b
        ..id = 'rider'
        ..displayName = 'Ama Mensah'
        ..firstName = 'Ama'
        ..lastName = 'Mensah'
        ..role = wire.AccountRoleEnum.commuter
        ..createdAt = DateTime.utc(2026),
    ),
  ),
  'commute' => CommutePreferencesPage(client: f.api),
  'notifications' => ProfileNotificationsPage(client: f.api),
  'inbox' => NotificationsInboxPage(client: f.api),
  'wallet' => Scaffold(body: WalletTab(client: f.api)),
  'waitlist-empty' || 'waitlist' || 'offer' => StandbyPage(client: f.api),
  'payments' => CheckoutPage(client: f.api),
  'renewal' || 'renewal-empty' => AutoRenewalPage(client: f.api),
  'trips' => ReservationTripsTab(client: f.api),
  'departures' => DeparturesPage(client: f.api),
  'route-picker' => CommutePickerPage(client: f.api),
  _ => HelpSupportPage(client: f.api),
};

void main() {
  testWidgets('offer and wallet group cedis consistently', (t) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(390, 900);
    addTearDown(t.view.reset);
    for (final name in ['offer', 'wallet']) {
      final f = _fixture(name);
      addTearDown(f.api.dispose);
      await t.pumpWidget(
        MaterialApp(theme: AppTheme.lightTheme, home: _screen(name, f)),
      );
      await t.pumpAndSettle();
      await t.scrollUntilVisible(
        find.textContaining('GHS 1,260.00'),
        250,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.textContaining('GHS 1,260.00'), findsOneWidget, reason: name);
    }
  });
  testWidgets('profile and route forms have breathing room between actions', (
    t,
  ) async {
    t.view.devicePixelRatio = 1;
    t.view.physicalSize = const Size(390, 860);
    addTearDown(t.view.reset);
    final f = _fixture('wallet');
    addTearDown(f.api.dispose);
    await t.pumpWidget(
      MaterialApp(theme: AppTheme.lightTheme, home: _screen('full-name', f)),
    );
    await t.pumpAndSettle();
    final last = t.getRect(find.byType(TextFormField).last);
    final save = t.getRect(
      find.widgetWithText(FilledButton, 'Save and continue'),
    );
    final title = t.widget<Text>(find.text('Let’s make it personal.'));
    expect(title.style!.fontSize, 22);
    expect(last.left, 16);
    expect(save.top - last.bottom, greaterThanOrEqualTo(12));
    expect(
      t.getTopLeft(find.widgetWithText(TextButton, 'Sign out')).dy -
          save.bottom,
      greaterThanOrEqualTo(8),
    );
    await t.pumpWidget(
      MaterialApp(theme: AppTheme.lightTheme, home: _screen('commute', f)),
    );
    await t.pumpAndSettle();
    await t.ensureVisible(find.text('Request a commute change'));
    await t.pumpAndSettle();
    await t.tap(find.text('Request a commute change'));
    await t.pumpAndSettle();
    await t.drag(find.byType(Scrollable).first, const Offset(0, -950));
    await t.pumpAndSettle();
    final send = find
        .ancestor(
          of: find.text('Send request to our team'),
          matching: find.byType(InkWell),
        )
        .first;
    expect(t.getTopLeft(send).dx, 16);
    expect(
      t.getTopLeft(find.widgetWithText(TextButton, 'Cancel')).dy -
          t.getBottomLeft(send).dy,
      greaterThanOrEqualTo(8),
    );
  });

  testWidgets(
    'view payment opens only the linked purchase without starting checkout',
    (tester) async {
      final f = _fixture('checkout_open', purchaseState: 'review_required');
      addTearDown(f.api.dispose);
      await mountHome(tester, f);
      await tester.tap(find.text('View payment'));
      await tester.pumpAndSettle();
      expect(find.text('Payment reference for support'), findsOneWidget);
      expect(find.text('My requests'), findsNothing);
      expect(find.textContaining('Please do not pay again'), findsWidgets);
      expect(find.text('Continue to payment'), findsNothing);
      expect(
        f.requests.where((r) => r.path == '/v1/me/purchases/purchase'),
        hasLength(2),
      );
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    },
  );
  for (final dark in [false, true]) {
    for (final scale in [1.0, 2.0]) {
      for (final name in _pages) {
        testWidgets('$name fits 320px with scale=$scale dark=$dark', (
          tester,
        ) async {
          final f = _fixture(name);
          addTearDown(f.api.dispose);
          final alerts = CommuterNotifications(
            api: f.api,
            openInbox: () {},
            showForegroundNotice: () {},
          );
          addTearDown(alerts.dispose);
          await tester.binding.setSurfaceSize(const Size(320, 640));
          addTearDown(() => tester.binding.setSurfaceSize(null));
          await tester.pumpWidget(
            MaterialApp(
              theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
              builder: (context, child) => MediaQuery(
                data: MediaQuery.of(
                  context,
                ).copyWith(textScaler: TextScaler.linear(scale)),
                child: CommuterNotificationsScope(
                  notifications: alerts,
                  child: child!,
                ),
              ),
              home: _screen(name, f),
            ),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          if (name == 'trip-details' || name == 'trip-cancelled') {
            expect(find.textContaining('Circle to Madina'), findsWidgets);
          }
          for (final scroll in find.byType(Scrollable).evaluate().toList()) {
            final state = (scroll as StatefulElement).state as ScrollableState;
            state.position.jumpTo(state.position.maxScrollExtent);
          }
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          expect(f.requests.every((r) => r.method == 'GET'), isTrue);
          expect(find.textContaining('private-period-id'), findsNothing);
          expect(find.textContaining('private-purchase-id'), findsNothing);
        });
      }
    }
  }

  testWidgets(
    'verified phone starts with status, not an unsolicited change form',
    (tester) async {
      final f = _fixture('phone');
      addTearDown(f.api.dispose);
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: PhoneVerificationPage(client: f.api),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsNothing);
      await tester.tap(find.text('Change phone number'));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsOneWidget);
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    },
  );

  Future<void> openWaitlist(WidgetTester tester, Fixture f) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: StandbyPage(client: f.api),
      ),
    );
    await tester.pumpAndSettle();
  }

  final pendingRoute = {
    'id': 'new-route',
    'riderId': 'rider',
    'riderName': 'Ama Mensah',
    'state': 'pending',
    'createdAt': timestamp,
    'preferences': {
      'origin': 'Ablekuma',
      'destination': 'Mile 7',
      'travelDays': [1, 3, 5],
      'outboundTime': '07:00',
      'returnTime': '17:00',
      'plan': 'weekly',
      'notes': '',
    },
  };

  testWidgets(
    'a pending route comes before a blank plan and planning keeps it visible',
    (t) async {
      final f = _fixture('waitlist-empty');
      addTearDown(f.api.dispose);
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/route-interests'
          ? jsonResponse(page([pendingRoute]))
          : original(r);
      await openWaitlist(t, f);
      expect(find.text('My requests'), findsOneWidget);
      expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
      expect(find.text('Choose a route'), findsNothing);
      await t.tap(find.text('Plan on an existing route'));
      await t.pumpAndSettle();
      expect(find.text('Choose a route'), findsOneWidget);
      expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
      await t.ensureVisible(find.text('Request another route'));
      await t.pumpAndSettle();
      await t.tap(find.text('Request another route'));
      await t.pumpAndSettle();
      expect(find.text('Choose a route'), findsNothing);
      expect(find.text('Send route request'), findsOneWidget);
      await t.ensureVisible(find.text('Cancel new route request'));
      await t.pumpAndSettle();
      await t.tap(find.text('Cancel new route request'));
      await t.pumpAndSettle();
      expect(find.text('Choose a route'), findsOneWidget);
      expect(find.byType(StandbyPage), findsOneWidget);
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    },
  );

  testWidgets('Wallet opens the same requests screen at the five route limit', (
    t,
  ) async {
    final f = _fixture('wallet');
    addTearDown(f.api.dispose);
    final original = f.reply;
    f.reply = (r) => r.path == '/v1/me/route-interests'
        ? jsonResponse(
            page([
              for (var i = 0; i < 5; i++) {...pendingRoute, 'id': 'route-$i'},
            ]),
          )
        : original(r);
    await t.binding.setSurfaceSize(const Size(320, 640));
    addTearDown(() => t.binding.setSurfaceSize(null));
    await t.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: const TextScaler.linear(2)),
          child: child!,
        ),
        home: _screen('wallet', f),
      ),
    );
    await t.pumpAndSettle();
    await t.scrollUntilVisible(
      find.text('My requests'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await t.pumpAndSettle();
    await t.tap(find.text('My requests'));
    await t.pumpAndSettle();
    expect(find.byType(StandbyPage), findsOneWidget);
    expect(find.text('Under review'), findsNWidgets(5));
    expect(find.text('Request another route'), findsNothing);
    expect(find.text('Plan on an existing route'), findsOneWidget);
    expect(t.takeException(), isNull);
  });

  testWidgets(
    'one page shows the waitlist and new routes with separate actions',
    (t) async {
      final f = _fixture('waitlist');
      addTearDown(f.api.dispose);
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/route-interests'
          ? jsonResponse(page([pendingRoute]))
          : original(r);
      await openWaitlist(t, f);
      await settleRequests(t);
      expect(find.text('On the waitlist'), findsOneWidget);
      expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
      expect(find.text('Withdraw waitlist request'), findsOneWidget);
      expect(find.text('Under review'), findsOneWidget);
      expect(find.text('Weekly · Mon, Wed, Fri'), findsOneWidget);
      await t.ensureVisible(find.text('Withdraw route request'));
      await t.pumpAndSettle();
      await t.tap(find.text('Withdraw route request'));
      await t.pumpAndSettle();
      expect(find.textContaining('Ablekuma to Mile 7.'), findsOneWidget);
      await t.tap(find.text('Keep request'));
      await t.pumpAndSettle();
      await t.ensureVisible(find.text('Request another route'));
      await t.pumpAndSettle();
      await t.tap(find.text('Request another route'));
      await t.pumpAndSettle();
      await t.enterText(find.widgetWithText(TextField, 'Pickup area'), 'Tema');
      await t.tap(find.byTooltip('Refresh requests'));
      await t.pumpAndSettle();
      expect(find.text('Tema'), findsOneWidget);
      expect(find.text('On the waitlist'), findsOneWidget);
      for (final path in ['/v1/me/standby', '/v1/me/route-interests']) {
        expect(f.requests.where((r) => r.path == path), hasLength(2));
      }
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    },
  );

  testWidgets('a failed route list never hides an offer and can be retried', (
    t,
  ) async {
    final f = _fixture('offer');
    addTearDown(f.api.dispose);
    final original = f.reply;
    var failed = true;
    f.reply = (r) => r.path == '/v1/me/route-interests'
        ? failed
              ? unavailable()
              : jsonResponse(page([pendingRoute]))
        : original(r);
    await openWaitlist(t, f);
    expect(find.text('Review your offer'), findsOneWidget);
    expect(find.text('Could not refresh route requests.'), findsOneWidget);
    failed = false;
    await t.tap(find.byTooltip('Refresh requests'));
    await t.pumpAndSettle();
    expect(find.text('Review your offer'), findsOneWidget);
    expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
    expect(find.text('Could not refresh route requests.'), findsNothing);
  });

  testWidgets(
    'route request survives a failed waitlist read and refreshes into an offer',
    (t) async {
      final f = _fixture('offer');
      addTearDown(f.api.dispose);
      final original = f.reply;
      var converted = false;
      f.reply = (r) {
        if (r.path == '/v1/me/route-interests') {
          return jsonResponse(page([if (!converted) pendingRoute]));
        }
        if (r.path.endsWith('/new-route/withdraw')) {
          converted = true;
          return jsonResponse({
            'error': {'code': 'already_offered', 'message': 'Already offered.'},
          }, 409);
        }
        if (!converted && r.path == '/v1/me/standby') return unavailable();
        return original(r);
      };
      await openWaitlist(t, f);
      expect(find.text('Ablekuma to Mile 7'), findsOneWidget);
      await t.tap(find.text('Withdraw route request'));
      await t.pumpAndSettle();
      await t.tap(find.text('Withdraw'));
      await t.pumpAndSettle();
      expect(find.text('Review your offer'), findsOneWidget);
      expect(find.text('Ablekuma to Mile 7'), findsNothing);
      expect(
        f.requests.where((r) => r.method == 'POST').single.path,
        '/v1/me/route-interests/new-route/withdraw',
      );
    },
  );

  testWidgets(
    'expired offer keeps the request and refresh shows only the new price',
    (t) async {
      final f = _fixture('offer');
      addTearDown(f.api.dispose);
      final original = f.reply;
      final old = _application('offered');
      final offer = old['offer']! as Map<String, Object?>;
      offer['expiresAt'] = '2020-01-01T00:00:00Z';
      final rows = [old];
      f.reply = (r) =>
          r.path == '/v1/me/standby' ? jsonResponse(page(rows)) : original(r);
      await openWaitlist(t, f);
      expect(
        find.textContaining('Our team can send a new offer'),
        findsOneWidget,
      );
      expect(find.text('Withdraw waitlist request'), findsOneWidget);
      expect(find.text('Start a new request'), findsNothing);
      expect(find.text('Review your offer'), findsNothing);
      old['state'] = 'withdrawn';
      offer['state'] = 'cancelled';
      final replacement = _application('offered');
      replacement['id'] = offer['id'];
      (replacement['offer']! as Map<String, Object?>)['id'] = 'replacement';
      rows.insert(0, replacement);
      await t.tap(find.byTooltip('Refresh requests'));
      await t.pumpAndSettle();
      expect(find.text('Review your offer'), findsOneWidget);
      expect(find.textContaining('Offer price'), findsOneWidget);
      expect(find.text('Offer expired'), findsNothing);
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    },
  );

  testWidgets('unavailable catalogue leaves request status visible', (t) async {
    final f = _fixture('waitlist');
    addTearDown(f.api.dispose);
    final reply = f.reply;
    f.reply = (r) => r.path == '/v1/route-catalog' ? unavailable() : reply(r);
    await openWaitlist(t, f);
    await settleRequests(t);
    expect(find.text('On the waitlist'), findsOneWidget);
    expect(find.textContaining('Details unavailable'), findsNWidgets(2));
    expect(find.text('Loading journey details…'), findsNothing);
  });

  for (final retired in [false, true]) {
    testWidgets(
      retired
          ? 'retired schedule never substitutes another bus'
          : 'requested stops and departure times appear on the waitlist',
      (t) async {
        final f = _fixture('waitlist');
        addTearDown(f.api.dispose);
        final reply = f.reply;
        f.reply = (r) => r.path == '/v1/route-catalog'
            ? jsonResponse(
                page([
                  catalogEntry(
                    schedules: [
                      scheduleData('outbound'),
                      {...scheduleData('return'), if (retired) 'id': 'another'},
                    ],
                  ),
                ]),
              )
            : reply(r);
        await openWaitlist(t, f);
        await settleRequests(t);
        expect(find.text('On the waitlist'), findsOneWidget);
        expect(find.textContaining('Going · 6:30 AM'), findsOneWidget);
        expect(find.text('37 Military Hospital to Madina'), findsOneWidget);
        expect(
          find.text('37 Military Hospital to Circle'),
          retired ? findsNothing : findsOneWidget,
        );
        expect(
          find.textContaining('Coming back · 5:30 PM'),
          retired ? findsNothing : findsOneWidget,
        );
        if (retired) {
          expect(
            find.text('Coming back · Details unavailable'),
            findsOneWidget,
          );
        }
        expect(
          f.requests.where((r) => r.path == '/v1/route-catalog'),
          hasLength(1),
        );
      },
    );
  }

  testWidgets('a mismatched payment details read never offers checkout', (
    tester,
  ) async {
    final f = _fixture(
      'checkout_open',
      purchaseState: 'awaiting_payment',
      collection: 'pending',
      linkReady: true,
    );
    final other = _fixture(
      'checkout_open',
      purchaseId: 'different',
      purchaseState: 'awaiting_payment',
      collection: 'pending',
      linkReady: true,
    );
    addTearDown(f.api.dispose);
    addTearDown(other.api.dispose);
    await mountHome(tester, f);
    f.reply = other.reply;
    await tester.tap(find.text('View payment'));
    await tester.pumpAndSettle();
    expect(find.text('Try again'), findsOneWidget);
    expect(find.textContaining('Continue to Paystack'), findsNothing);
    expect(f.requests.every((r) => r.method == 'GET'), isTrue);
  });
  for (final (state, collection, id, expected) in [
    ('awaiting_payment', 'successful', 'purchase', 'Payment received'),
    ('processing', 'successful', 'purchase', 'Payment received'),
    (
      'review_required',
      'successful',
      'purchase',
      'Payment received · Under review',
    ),
    ('review_required', 'pending', 'purchase', 'Under review'),
    ('awaiting_payment', 'pending', 'purchase', 'Awaiting payment'),
    ('fulfilled', 'successful', 'unrelated', 'Payment status unavailable'),
    ('awaiting_payment', 'pending', 'offline', 'Payment status unavailable'),
  ]) {
    testWidgets(
      'open checkout $state / $collection / $id agrees on Home and waitlist',
      (tester) async {
        final f = _fixture(
          'checkout_open',
          purchaseState: state,
          collection: collection,
          purchaseId: id,
          linkReady: true,
        );
        addTearDown(f.api.dispose);
        if (id == 'offline') {
          final reply = f.reply;
          f.reply = (r) => r.path == '/v1/me/purchases/purchase'
              ? jsonResponse({
                  'error': {'code': 'unavailable', 'message': 'Try later'},
                }, 503)
              : reply(r);
        }
        final payable = expected == 'Awaiting payment';
        void checkStatus() {
          expect(find.text(expected), findsOneWidget);
          expect(find.text('Payment pending'), findsNothing);
          expect(find.text('Your payment is ready'), findsNothing);
          if (expected.startsWith('Payment received')) {
            expect(
              find.textContaining('Please do not pay again'),
              findsOneWidget,
            );
          }
        }

        await mountHome(tester, f);
        checkStatus();
        expect(
          find.text(
            expected == 'Payment status unavailable'
                ? 'View payments'
                : 'View payment',
          ),
          findsOneWidget,
        );
        await openWaitlist(tester, f);
        checkStatus();
        expect(
          find.text('Continue to payment'),
          payable ? findsOneWidget : findsNothing,
        );
        expect(
          find.text('View payments'),
          payable ? findsNothing : findsOneWidget,
        );
        expect(
          f.requests.where((r) => r.path == '/v1/me/purchases/purchase'),
          hasLength(2),
        );
        expect(f.requests.every((r) => r.method == 'GET'), isTrue);
      },
    );
  }

  testWidgets('returning to Home picks up collection during an open checkout', (
    tester,
  ) async {
    final f = _fixture(
      'checkout_open',
      purchaseState: 'awaiting_payment',
      collection: 'pending',
      linkReady: true,
    );
    final paid = _fixture('checkout_open', purchaseState: 'review_required');
    addTearDown(f.api.dispose);
    addTearDown(paid.api.dispose);
    await mountHome(tester, f);
    await tester.tap(find.text('View payment'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Continue to Paystack'), findsOneWidget);
    f.reply = paid.reply;
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Payment received · Under review'), findsOneWidget);
  });

  testWidgets(
    'open checkout cannot suggest paying on a failed application refresh',
    (tester) async {
      final f = _fixture(
        'checkout_open',
        purchaseState: 'awaiting_payment',
        collection: 'pending',
        linkReady: true,
      );
      addTearDown(f.api.dispose);
      await openWaitlist(tester, f);
      expect(find.text('Continue to payment'), findsOneWidget);
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/standby'
          ? jsonResponse({
              'error': {'code': 'unavailable', 'message': 'Try later'},
            }, 503)
          : original(r);
      await tester.tap(find.byTooltip('Refresh requests'));
      await tester.pumpAndSettle();
      expect(find.text('Continue to payment'), findsNothing);
      expect(find.text('Payment status unavailable'), findsOneWidget);
    },
  );

  Future<void> openCompletedOffer(WidgetTester tester, Fixture f) async {
    addTearDown(f.api.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: StandbyPage(client: f.api, applicationId: 'application'),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets(
    'reopening a paid offer from the inbox shows it as paid, not a blank form',
    (tester) async {
      final f = _fixture('completed');
      await openCompletedOffer(tester, f);
      expect(find.text('Your subscription is paid'), findsOneWidget);
      expect(
        f.requests.where((r) => r.path == '/v1/me/purchases/purchase'),
        hasLength(1),
      );
      expect(find.text('View my subscription'), findsOneWidget);
      expect(find.text('Choose a route'), findsNothing);
      // The rider can still start a new request from here.
      await tester.ensureVisible(find.text('Request another commute'));
      await tester.tap(find.text('Request another commute'));
      await tester.pumpAndSettle();
      expect(find.text('Your subscription is paid'), findsNothing);
      expect(find.text('Choose a route'), findsOneWidget);
    },
  );

  for (final (state, collection, failureCode, message) in [
    ('failed', 'failed', null, 'Payment failed'),
    ('cancelled', 'failed', null, 'Cancelled'),
    (
      'failed',
      'pending',
      'offer_expired',
      'This offer expired before payment was confirmed.',
    ),
    (
      'failed',
      'successful',
      'offer_expired',
      'Payment received. Please do not pay again while we check it.',
    ),
  ]) {
    testWidgets('closed offer with $state / $collection is not a paid plan', (
      tester,
    ) async {
      final f = _fixture(
        'completed',
        purchaseState: state,
        collection: collection,
        failureCode: failureCode,
      );
      await openCompletedOffer(tester, f);
      expect(find.text(message), findsOneWidget);
      expect(find.text('View payments'), findsOneWidget);
      expect(find.text('Your subscription is paid'), findsNothing);
      expect(find.text('View my subscription'), findsNothing);
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    });
  }

  testWidgets('a different paid purchase cannot confirm the offer', (
    tester,
  ) async {
    final f = _fixture('completed', purchaseId: 'another-purchase');
    await openCompletedOffer(tester, f);
    expect(find.textContaining('Payment status unavailable'), findsOneWidget);
    expect(find.text('Your subscription is paid'), findsNothing);
  });

  testWidgets(
    'unavailable purchase status can be refreshed without accepting again',
    (tester) async {
      final f = _fixture('completed');
      final reply = f.reply;
      f.reply = (request) => request.path == '/v1/me/purchases/purchase'
          ? jsonResponse({
              'error': {'code': 'unavailable', 'message': 'Try again.'},
            }, 503)
          : reply(request);
      await openCompletedOffer(tester, f);
      expect(find.textContaining('Payment status unavailable'), findsOneWidget);
      expect(find.text('Your subscription is paid'), findsNothing);
      expect(find.text('Choose a route'), findsNothing);
      f.reply = reply;
      await tester.tap(find.byTooltip('Refresh requests'));
      await tester.pumpAndSettle();
      expect(find.text('Your subscription is paid'), findsOneWidget);
      expect(f.requests.every((r) => r.method == 'GET'), isTrue);
    },
  );

  testWidgets('an accepted offer with no link has a manual retry in Payments', (
    tester,
  ) async {
    final f = _fixture(
      'offer',
      purchaseState: 'awaiting_payment',
      collection: 'pending',
    );
    addTearDown(f.api.dispose);
    final keys = f.requests
        .where((r) => r.path == '/v1/me/standby/application/accept')
        .map((r) => r.headers['Idempotency-Key']);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: StandbyPage(client: f.api),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Review your offer'));
    await tester.tap(find.text('Review your offer'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Accept and review payment'));
    await tester.tap(find.text('Accept and review payment'));
    await tester.pumpAndSettle();
    expect(find.text('Retry payment link'), findsOneWidget);
    expect(find.textContaining('Continue to Paystack'), findsNothing);
    await tester.ensureVisible(find.text('Refresh payment status'));
    await tester.tap(find.text('Refresh payment status'));
    await tester.pumpAndSettle();
    expect(keys, hasLength(1));
    expect(keys.single, isNotNull);
    await tester.ensureVisible(find.text('Retry payment link'));
    await tester.tap(find.text('Retry payment link'));
    await tester.pumpAndSettle();
    expect(keys, [keys.first, keys.first]);
    expect(f.requests.where((r) => r.method == 'POST'), hasLength(2));
    expect(find.text('Retry payment link'), findsNothing);
    expect(find.textContaining('Continue to Paystack'), findsOneWidget);
  });

  testWidgets('manual commute plans do not imply automatic renewal', (
    tester,
  ) async {
    final f = _fixture('wallet');
    addTearDown(f.api.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(body: WalletTab(client: f.api)),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Manual renewal'), findsOneWidget);
    expect(find.textContaining('Coverage ends'), findsOneWidget);
    expect(find.text('Renews monthly'), findsNothing);
    expect(find.text('Next renewal'), findsNothing);
  });

  testWidgets('profile content starts below the system top inset', (
    tester,
  ) async {
    final f = _fixture('profile');
    addTearDown(f.api.dispose);
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(
            padding: const EdgeInsets.only(top: 59),
            viewPadding: const EdgeInsets.only(top: 59),
          ),
          child: child!,
        ),
        home: Scaffold(body: ProfileTab(client: f.api)),
      ),
    );
    await tester.pumpAndSettle();

    expect(tester.getTopLeft(find.text('Profile')).dy, greaterThan(59));
  });

  testWidgets('waitlist withdrawal can be cancelled without a write', (
    tester,
  ) async {
    final f = _fixture('waitlist');
    addTearDown(f.api.dispose);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: StandbyPage(client: f.api),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Withdraw waitlist request'));
    await tester.tap(find.text('Withdraw waitlist request'));
    await tester.pumpAndSettle();
    expect(find.text('Withdraw your request?'), findsOneWidget);
    await tester.tap(find.text('Keep request'));
    await tester.pumpAndSettle();
    expect(f.requests.every((r) => r.method == 'GET'), isTrue);
  });

  // Real Flutter renders, opt-in only. The fixture never calls staging.
  const output = String.fromEnvironment('DESIGN_OUTPUT');
  if (output.isNotEmpty) {
    for (final dark in [false, true]) {
      for (final name in _pages) {
        testWidgets('render $name ${dark ? 'dark' : 'light'}', (tester) async {
          final f = _fixture(name);
          addTearDown(f.api.dispose);
          if (name == 'inbox') {
            final original = f.reply;
            final now = DateTime.now().toUtc();
            f.reply = (r) {
              if (r.path == '/v1/me/notifications/unread-count') {
                return jsonResponse({
                  'data': {'unreadCount': 2},
                });
              }
              if (r.path == '/v1/me/notifications') {
                return jsonResponse(
                  page([
                    for (final (index, kind) in [
                      'trip_sharing_request',
                      'seat_held',
                      'trip_changed',
                    ].indexed)
                      {
                        'id': '00000000-0000-4000-8000-00000000000$index',
                        'kind': kind,
                        'target': {
                          'type': 'reservation',
                          'id': '00000000-0000-4000-8000-000000000010',
                        },
                        'createdAt': now
                            .subtract(Duration(minutes: 3 + index * 20))
                            .toIso8601String(),
                        'readAt': index == 2 ? now.toIso8601String() : null,
                      },
                  ]),
                );
              }
              return original(r);
            };
          }

          final alerts = CommuterNotifications(
            api: f.api,
            openInbox: () {},
            showForegroundNotice: () {},
          );
          addTearDown(alerts.dispose);
          await (FontLoader('Poppins')
                ..addFont(rootBundle.load('assets/fonts/Poppins-Regular.ttf')))
              .load();
          await (FontLoader('MaterialIcons')
                ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf')))
              .load();
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = const Size(390, 844);
          addTearDown(tester.view.reset);
          Widget boundary() => RepaintBoundary(
            key: const ValueKey('render'),
            child: CommuterNotificationsScope(
              notifications: alerts,
              child: _screen(name, f),
            ),
          );
          final isTab = [
            'profile',
            'wallet',
            'trips',
            'full-name',
          ].contains(name);
          await tester.pumpWidget(
            MaterialApp(
              theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
              initialRoute: isTab ? '/' : '/preview',
              routes: {
                '/': (_) => isTab ? boundary() : const Scaffold(),
                '/preview': (_) => boundary(),
              },
            ),
          );
          await tester.pumpAndSettle();
          await expectLater(
            find.byKey(const ValueKey('render')),
            matchesGoldenFile('$output/$name-${dark ? 'dark' : 'light'}.png'),
          );
        });
      }
    }
  }
}
