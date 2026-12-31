import 'dart:async';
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

  test(
    'a confirm and provider invalidation detach the earlier reservation read',
    () async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      final today = wire.Date(2026, 12, 2);
      final c = ProviderContainer(
        overrides: [homeServiceDayProvider.overrideWithValue(today)],
      );
      addTearDown(c.dispose);
      final started = Completer<void>(),
          old = Completer<void>(),
          fresh = Completer<void>();
      var confirmed = false;
      var reads = 0;
      final row = {...reservation(), 'travelDate': '2026-12-02'};
      f.reply = (r) async {
        if (r.method == 'POST') {
          confirmed = true;
          return jsonResponse({
            'data': {'reservation': row, 'pass': null},
          });
        }
        final snapshot = confirmed ? row : {...row, 'status': 'pending'};
        reads++;
        if (reads == 1) {
          started.complete();
          await old.future;
        } else {
          await fresh.future;
        }
        return jsonResponse(page([snapshot]));
      };
      final provider = homeJourneyWindowProvider(f.api);
      final original = f.api.homeReservations(today);
      c.listen(provider, (_, _) {}, fireImmediately: true);
      await started.future;
      await f.api.decideReservation(
        wire.ReservationDecision(
          (b) => b
            ..travelDate = today
            ..direction = wire.ReservationDecisionDirectionEnum.outbound
            ..decision = wire.ReservationDecisionDecisionEnum.confirm,
        ),
      );
      c.invalidate(provider);
      final next = c.read(provider.future);
      final beforeRelease = f.api.homeReservations(today);
      old.complete();
      await original;
      final joined = f.api.homeReservations(today);
      fresh.complete();
      final result = await next;
      await joined;
      expect(beforeRelease, isNot(same(original)));
      expect(joined, same(beforeRelease));
      expect(result.next?.status, wire.ReservationStatusEnum.reserved);
      expect(reads, 2, reason: 'the old response must not evict the new read');
    },
  );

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
    final seat = await c.read(homeJourneyWindowProvider(f.api).future);
    expect(seat.next?.id, 'seat');
    expect(f.requests.map((o) => o.queryParameters['toDate']), [
      '2026-12-31',
      '2027-01-01',
    ]);
  });
}
