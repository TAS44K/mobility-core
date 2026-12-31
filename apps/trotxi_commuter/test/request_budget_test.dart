import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Search/journey_search_page.dart';
import 'figma_home_test.dart' show homeFixture, mountHome;
import 'journey_search_test.dart' show catalogEntry, settleRequests;
import 'replacement_fixture.dart';

void main() {
  testWidgets('request budget from session restore to Home', (t) async {
    late Fixture f;
    await t.runAsync(() async {
      f = homeFixture();
      final reply = f.reply;
      f.reply = (o) =>
          o.path == '/bootstrap' ? jsonResponse(bootstrap()) : reply(o);
      await f.signedIn();
      await f.api.load();
    });
    expect(f.api.currentAccount, isNotNull);
    await mountHome(t, f);
    final calls = f.requests.map((o) => o.path).toList();
    debugPrint('PERF home $calls');
    expect(calls, contains('/v1/me/membership'));
    expect(calls.where((p) => p == '/v1/me').length, inInclusiveRange(1, 2));
    expect(
      calls.where((p) => p == '/v1/me/reservations').length,
      inInclusiveRange(1, 2),
    );
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('request budget from Home search to every route', (t) async {
    final f = Fixture();
    await f.signedIn();
    f.reply = (_) => jsonResponse(
      page([for (var i = 0; i < 12; i++) catalogEntry(id: 'route-$i')]),
    );
    await t.pumpWidget(MaterialApp(home: JourneySearchPage(client: f.api)));
    await settleRequests(t);
    final calls = f.requests.map((o) => o.path).toList();
    debugPrint('PERF search $calls');
    expect(calls, ['/v1/route-catalog']);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('request budget to the requested boarding code', (t) async {
    final f = homeFixture();
    final reply = f.reply;
    final now = DateTime.now().toUtc();
    f.reply = (o) => o.path.endsWith('/pass')
        ? jsonResponse({
            'data': {
              'reservationId': 'seat',
              'tripId': 'trip',
              'qrToken': 'example',
              'boardingCode': 'A3BC',
              'expiresAt': now
                  .add(const Duration(minutes: 2))
                  .toIso8601String(),
            },
          })
        : reply(o);
    await t.pumpWidget(
      MaterialApp(
        home: PassTab(
          client: f.api,
          initialReservationId: 'seat',
          now: () => now,
        ),
      ),
    );
    await t.pumpAndSettle();
    final calls = f.requests.map((o) => o.path).toList();
    debugPrint('PERF pass $calls');
    expect(find.byType(QrImageView), findsOneWidget);
    expect(calls.where((p) => p.endsWith('/pass')), hasLength(1));
    expect(calls.length, lessThanOrEqualTo(3));
    await t.pumpWidget(const SizedBox());
  });
}
