import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Trips/ride_journey_cards.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'home_parity_test.dart'
    show parityFixture, parityStops, parityTrip, parityLive, parityDetail;

void main() {
  for (final dark in [false, true]) {
    testWidgets('rider progress stays complete beyond drop-off, dark=$dark', (
      tester,
    ) async {
      final fixture = parityFixture('in-trip');
      addTearDown(fixture.api.dispose);
      final serializer = fixture.transport.serializers;
      final maps = [
        {...parityStops().first, 'id': 'before', 'ordinal': 10},
        {...parityStops().first, 'ordinal': 20},
        {...parityStops()[1], 'ordinal': 30},
        {...parityStops().last, 'ordinal': 40},
        {...parityStops().first, 'id': 'after', 'ordinal': 50},
      ];
      final stops = maps
          .map(
            (s) =>
                serializer.deserializeWith(wire.StopOccurrence.serializer, s)!,
          )
          .toList();
      final json = parityDetail('in-trip');
      final detail = serializer.deserializeWith(
        wire.ReservationDetail.serializer,
        {
          ...json,
          'reservation': {
            ...(json['reservation']! as Map),
            'dropoffOccurrenceId': 'middle',
          },
          'dropoffStop': {...parityStops()[1], 'occurrenceId': 'middle'},
        },
      )!;
      final trip = serializer.deserializeWith(
        wire.Trip.serializer,
        parityTrip('in-trip'),
      )!;
      Future<void> show(
        String? arrival, {
        int age = 1,
        bool missingStops = false,
        bool missingDetail = false,
      }) async {
        final snapshot = CommuterTripSnapshot(
          trip: trip,
          live: serializer.deserializeWith(wire.LiveTrip.serializer, {
            ...parityLive('in-trip', age: age),
            'lastReachedStopOccurrenceId': arrival,
          })!,
          elapsed: () => Duration.zero,
          stops: missingStops ? [] : stops,
        );
        await tester.pumpWidget(
          MaterialApp(
            theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
            home: Scaffold(
              body: JourneyProgress(
                snapshot: snapshot,
                detail: missingDetail ? null : detail,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
      }

      int reachedDots() {
        final colors = tester.element(find.byType(JourneyProgress)).appColors;
        return tester.widgetList<Container>(find.byType(Container)).where((
          widget,
        ) {
          final decoration = widget.decoration;
          return decoration is BoxDecoration &&
              decoration.shape == BoxShape.circle &&
              decoration.color == colors.actionSecondary;
        }).length;
      }

      // Repeated physical stop names and non-contiguous ordinals cannot stand
      // in for the occurrence's position in the published route.
      await show('before');
      expect(reachedDots(), 0);
      expect(find.text('Waiting for a recorded stop arrival.'), findsOneWidget);
      await show('pickup');
      expect(reachedDots(), 1);
      expect(find.text('Last arrival · Adenta · Stop 1 of 2'), findsOneWidget);
      await show('middle');
      expect(reachedDots(), 2);
      expect(find.text('Last arrival · 37 · Stop 2 of 2'), findsOneWidget);
      for (final arrival in ['dropoff', 'after']) {
        await show(arrival);
        expect(reachedDots(), 2);
        expect(
          find.text('Bus passed your drop-off · 37 · Stop 2 of 2'),
          findsOneWidget,
        );
        expect(find.text('Waiting for a recorded stop arrival.'), findsNothing);
        expect(find.textContaining('Last arrival'), findsNothing);
      }
      // GPS freshness does not undo durable recorded arrival progress.
      await show('after', age: 121);
      expect(reachedDots(), 2);
      for (final arrival in [null, 'unknown-occurrence']) {
        await show(arrival);
        expect(reachedDots(), 0);
        expect(
          find.text('Waiting for a recorded stop arrival.'),
          findsOneWidget,
        );
      }
      await show('dropoff', missingDetail: true);
      expect(reachedDots(), 4);
      expect(
        find.text('Last arrival · Airport City · Stop 4 of 5'),
        findsOneWidget,
      );
      await show('dropoff', missingStops: true);
      expect(reachedDots(), 0);
      expect(find.text('Waiting for a recorded stop arrival.'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }
}
