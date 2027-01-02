import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Search/route_interest_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/Features/Search/journey_search_page.dart';
import 'journey_search_test.dart' show catalogReplies, settleRequests;
import 'replacement_fixture.dart';

void main() {
  final preferences = {
    'origin': 'Okponglo',
    'destination': 'Circle',
    'travelDays': [1, 2, 3, 4, 5],
    'outboundTime': '07:00',
    'returnTime': '17:00',
    'plan': 'monthly',
    'notes': '',
  };
  final request = {
    'id': 'req',
    'riderId': 'rider',
    'riderName': 'Ama',
    'preferences': preferences,
    'state': 'pending',
    'createdAt': timestamp,
  };
  late Fixture f;
  setUp(() {
    f = Fixture();
    f.transport.dio.interceptors.removeWhere((i) => i is wire.AuthInterceptor);
    f.reply = (r) {
      if (r.path == '/v1/me/verification') {
        return jsonResponse({
          'data': {
            'phone': {
              'status': 'verified',
              'maskedNumber': null,
              'verifiedAt': timestamp,
            },
            'standbyEligible': true,
            'missing': <String>[],
          },
        });
      }
      if (r.method == 'GET') return jsonResponse(page([]));
      if (r.path.endsWith('/withdraw')) {
        return jsonResponse({
          'data': {...request, 'state': 'withdrawn'},
        });
      }
      return jsonResponse({'data': request}, 201);
    };
  });
  tearDown(() => f.api.dispose());
  Future<void> open(
    WidgetTester t, {
    String origin = '',
    String destination = '',
  }) async {
    await t.binding.setSurfaceSize(const Size(360, 850));
    addTearDown(() => t.binding.setSurfaceSize(null));
    await t.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: RouteInterestPage(
          client: f.api,
          origin: origin,
          destination: destination,
        ),
      ),
    );
    await t.pumpAndSettle();
  }

  Future<void> tap(WidgetTester t, String label) async {
    await t.ensureVisible(find.text(label));
    await t.pumpAndSettle();
    await t.tap(find.text(label));
    await t.pumpAndSettle();
  }

  testWidgets('wrapped departure buttons have a gap', (t) async {
    await open(t);
    final times = find.byWidgetPredicate((w) => w is OutlinedButton);
    expect(times, findsNWidgets(2));
    expect(t.getTopLeft(times.first).dx, 16);
    expect(
      t.getTopLeft(times.last).dy - t.getBottomLeft(times.first).dy,
      greaterThanOrEqualTo(8),
    );
  });

  testWidgets(
    'a route search with no matches carries both areas to a request',
    (t) async {
      final requests = f.reply;
      catalogReplies(f);
      final source = f.reply;
      f.reply = (r) => r.path.startsWith('/v1/me/') ? requests(r) : source(r);
      await t.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: JourneySearchPage(client: f.api),
        ),
      );
      await settleRequests(t);
      await t.enterText(find.widgetWithText(TextField, 'From'), 'Okponglo');
      await t.enterText(find.widgetWithText(TextField, 'To'), 'Kasoa');
      FocusManager.instance.primaryFocus?.unfocus();
      await t.pumpAndSettle();
      expect(find.text('No direct route found'), findsOneWidget);
      await t.scrollUntilVisible(
        find.text('Request a new route'),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tap(t, 'Request a new route');
      expect(find.byType(RouteInterestPage), findsOneWidget);
      expect(find.text('Okponglo'), findsOneWidget);
      expect(find.text('Kasoa'), findsOneWidget);
    },
  );

  testWidgets('submit two unlisted areas without a route ID or payment', (
    t,
  ) async {
    await open(t, origin: 'Okponglo', destination: 'Circle');
    expect(find.text('Okponglo'), findsOneWidget);
    expect(find.text('Going · 7:00 AM'), findsOneWidget);
    expect(find.text('Coming back · 5:00 PM'), findsOneWidget);
    await tap(t, 'Send route request');
    final post = f.requests.singleWhere((r) => r.method == 'POST');
    expect(post.path, '/v1/me/route-interests');
    expect(bodyOf(post), preferences);
    expect(find.text('Under review'), findsOneWidget);
    expect(find.text('Okponglo to Circle'), findsOneWidget);
    expect(find.text('Going 7:00 AM · Coming back 5:00 PM'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
  testWidgets('validate pickup and destination only after send', (t) async {
    await open(t, origin: 'Okponglo', destination: 'okponglo');
    expect(find.text('Choose a different destination.'), findsNothing);
    await tap(t, 'Send route request');
    await t.scrollUntilVisible(
      find.text('Choose a different destination.'),
      -100,
      scrollable: find.byType(Scrollable).first,
    );
    expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
  });
  testWidgets(
    'withdraw a previously saved route request only after confirming',
    (t) async {
      final respond = f.reply;
      f.reply = (r) => r.path == '/v1/me/route-interests'
          ? jsonResponse(page([request]))
          : respond(r);
      await open(t);
      await tap(t, 'Withdraw route request');
      await tap(t, 'Keep request');
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await tap(t, 'Withdraw route request');
      await tap(t, 'Withdraw');
      expect(f.requests.last.path, '/v1/me/route-interests/req/withdraw');
      expect(find.text('Under review'), findsNothing);
      expect(find.text('Request a new route'), findsOneWidget);
    },
  );
}
