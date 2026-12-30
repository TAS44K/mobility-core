import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/home_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/main.dart' show trotxiClientProvider;
import 'figma_home_test.dart' show homeFixture, membership;
import 'replacement_fixture.dart';

class FixedLifecycle extends RideLifecycleNotifier {
  FixedLifecycle(this.value);
  final RideLifecycleState? value;
  @override
  Future<RideLifecycleState?> build() async => value;
}

void main() {
  testWidgets(
    'a confirmed journey without bus allocation opens its own QR from Home',
    (tester) async {
      final fixture = Fixture();
      fixture.transport.dio.interceptors.removeWhere(
        (i) => i is wire.AuthInterceptor,
      );
      final day = DateTime.now().toUtc().toIso8601String().substring(0, 10);
      final reservation = <String, Object?>{
        'id': 'journey',
        'tripId': 'planned-run',
        'travelDate': day,
        'direction': 'outbound',
        'status': 'pending',
        'journeyConfirmed': true,
        'source': 'confirmation',
        'pickupOccurrenceId': 'pickup',
        'dropoffOccurrenceId': 'dropoff',
        'createdAt': timestamp,
        'updatedAt': timestamp,
        'version': 1,
      };
      final original = fixture.reply;
      fixture.reply = (request) {
        if (request.path == '/v1/me/reservations') {
          return jsonResponse(page([reservation]));
        }
        if (request.path == '/v1/me/reservations/journey') {
          return jsonResponse({
            'data': {
              'reservation': reservation,
              'route': null,
              'trip': null,
              'pickupStop': null,
              'dropoffStop': null,
            },
          });
        }
        if (request.path == '/v1/me/reservations/journey/pass') {
          return jsonResponse({
            'data': {
              'reservationId': 'journey',
              'tripId': 'planned-run',
              'qrToken': 'fixture-journey-proof',
              'boardingCode': 'A3BC',
              'expiresAt': DateTime.now()
                  .add(const Duration(minutes: 1))
                  .toIso8601String(),
            },
          });
        }
        return original(request);
      };
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            trotxiClientProvider.overrideWithValue(fixture.api),
            rideLifecycleProvider.overrideWith(
              () => FixedLifecycle(
                const RideReserved(
                  tripId: null,
                  reservationId: 'journey',
                  etaPhase: EtaPhase(isEstimated: true),
                ),
              ),
            ),
          ],
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: HomeTab(
              client: fixture.api,
              userData: wire.Account(
                (b) => b
                  ..id = 'rider'
                  ..displayName = 'Ama'
                  ..role = wire.AccountRoleEnum.commuter
                  ..createdAt = DateTime.utc(2026),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byTooltip('Show boarding pass'));
      await tester.tap(find.byTooltip('Show boarding pass'));
      await tester.pumpAndSettle();
      expect(find.byType(BoardingQr), findsOneWidget);
      expect(
        tester.widget<BoardingQr>(find.byType(BoardingQr)).data,
        'fixture-journey-proof',
      );
      expect(
        fixture.requests
            .where((request) => request.method == 'POST')
            .map((request) => request.path),
        ['/v1/me/reservations/journey/pass'],
      );
      await tester.pumpWidget(const SizedBox());
      fixture.api.dispose();
    },
  );
  testWidgets('home quick links fit a narrow phone', (tester) async {
    await tester.binding.setSurfaceSize(const Size(360, 640));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final fixture = homeFixture(empty: true);
    final reply = fixture.reply;
    fixture.reply = (r) => r.path == '/v1/me/membership'
        ? jsonResponse({'data': membership()})
        : reply(r);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          rideLifecycleProvider.overrideWith(() => FixedLifecycle(null)),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: HomeTab(
            client: fixture.api,
            userData: wire.Account(
              (b) => b
                ..id = 'rider'
                ..displayName = 'Ama'
                ..role = wire.AccountRoleEnum.commuter
                ..createdAt = DateTime.utc(2026, 9, 16),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Quick actions'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Routes'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Routes'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    fixture.api.dispose();
  });

  for (final boarded in [false, true]) {
    testWidgets(
      'greeting distinguishes ${boarded ? 'boarded' : 'reserved'} seat',
      (tester) async {
        final fixture = Fixture();
        final state = boarded
            ? const RideBoarded(tripId: 'trip')
            : const RideReserved(
                tripId: 'trip',
                etaPhase: EtaPhase(isEstimated: true),
              );
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              rideLifecycleProvider.overrideWith(() => FixedLifecycle(state)),
            ],
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: HomeTab(
                client: fixture.api,
                userData: wire.Account(
                  (b) => b
                    ..id = 'rider'
                    ..displayName = 'Ama'
                    ..role = wire.AccountRoleEnum.commuter
                    ..createdAt = DateTime.utc(2026, 9, 16),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.text('You are on your way.'),
          boarded ? findsOneWidget : findsNothing,
        );
        expect(
          find.text('Your journey is confirmed for this departure.'),
          boarded ? findsNothing : findsOneWidget,
        );
        await tester.pumpWidget(const SizedBox());
        fixture.api.dispose();
      },
    );
  }
}
