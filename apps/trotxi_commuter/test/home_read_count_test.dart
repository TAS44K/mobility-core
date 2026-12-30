import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/home_overview.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'figma_home_test.dart' show homeFixture, mountHome, reservation;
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
    expect(calls.where((p) => p == '/v1/me').length, 1);
    expect(calls.where((p) => p == '/v1/me/reservations').length, 1);
    await t.pumpWidget(const SizedBox());
    await t.runAsync(() async {
      await f.store.saveTokens(
        accessToken: 'replacement',
        refreshToken: 'replacement',
      );
      expect(f.api.currentAccount, isNull);
    });
    f.api.dispose();
  });

  test('day thirty still appears when there is no earlier ride', () async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    final c = ProviderContainer(
      overrides: [
        homeServiceDayProvider.overrideWithValue(wire.Date(2026, 12, 2)),
      ],
    );
    addTearDown(c.dispose);
    f.reply = (o) => jsonResponse(
      page(
        o.queryParameters['fromDate'] == '2027-01-01'
            ? [
                {...reservation(), 'travelDate': '2027-01-01'},
              ]
            : [],
      ),
    );
    final seat = await c.read(homeUpcomingProvider(f.api).future);
    expect(seat?.id, 'seat');
    expect(f.requests.map((o) => o.queryParameters['toDate']), [
      '2026-12-31',
      '2027-01-01',
    ]);
  });
}
