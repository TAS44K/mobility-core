import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/standby_page.dart';
import 'replacement_fixture.dart';

void main() {
  testWidgets(
    'phone verification gates requests and offer review discloses each journey credit before acceptance',
    (tester) async {
      final f = Fixture();
      var verified = false;
      var offered = false;
      final legs = [
        for (final direction in ['outbound', 'return'])
          {
            'direction': direction,
            'scheduleId': '$direction-schedule',
            'patternVersionId': '$direction-version',
            'pickupOccurrenceId': '$direction-pickup',
            'dropoffOccurrenceId': '$direction-dropoff',
          },
      ];
      f.reply = (request) {
        if (request.path == '/v1/me/verification') {
          return jsonResponse({
            'data': {
              'phone': {
                'status': verified ? 'verified' : 'incomplete',
                'maskedNumber': null,
                'verifiedAt': null,
              },
              'standbyEligible': verified,
              'missing': verified ? <String>[] : ['phone'],
            },
          });
        }
        if (request.path == '/v1/me/route-interests') {
          return jsonResponse(page([]));
        }
        if (request.path == '/v1/me/standby') {
          return jsonResponse(
            page(
              offered
                  ? [
                      {
                        'id': 'application',
                        'riderId': 'rider',
                        'riderName': 'Ama',
                        'routeName': 'B to C',
                        'state': 'offered',
                        'createdAt': timestamp,
                        'travelDays': [1, 3, 5, 6],
                        'selection': {
                          'plan': 'monthly',
                          'routeId': 'route',
                          'useCredit': false,
                          'legs': legs,
                        },
                        'offer': {
                          'id': 'offer',
                          'state': 'offered',
                          'expiresAt': '2030-01-01T00:00:00Z',
                          'purchaseId': null,
                          'terms': {
                            'coverageStart': '2030-01-02',
                            'coverageEnd': '2030-01-30',
                            'price': {'amountMinor': 7000, 'currency': 'GHS'},
                            'legs': [
                              for (var i = 0; i < 2; i++)
                                {
                                  ...legs[i],
                                  'pickupName': i == 0 ? 'B' : 'C',
                                  'dropoffName': i == 0 ? 'C' : 'B',
                                  'fareId': 'fare-$i',
                                  'fare': {
                                    'amountMinor': 500 + i * 300,
                                    'currency': 'GHS',
                                  },
                                  'ridesGranted': 6,
                                  'travelDays': i == 0 ? [1, 3, 5] : [1, 3, 6],
                                  'creditPerUnusedRide': {
                                    'amountMinor': 100 + i * 100,
                                    'currency': 'GHS',
                                  },
                                },
                            ],
                          },
                        },
                      },
                    ]
                  : [],
            ),
          );
        }
        if (request.path == '/v1/me/standby/application/accept') {
          return jsonResponse({
            'data': {
              'id': 'purchase',
              'plan': 'monthly',
              'state': 'awaiting_payment',
              'collectionState': 'pending',
              'price': {'amountMinor': 7000, 'currency': 'GHS'},
              'appliedCredit': {'amountMinor': 0, 'currency': 'GHS'},
              'cashDue': {'amountMinor': 7000, 'currency': 'GHS'},
              'checkout': {
                'url': 'https://checkout.paystack.com/test-only',
                'expiresAt': null,
              },
              'billingPeriodId': null,
              'failureCode': null,
              'createdAt': timestamp,
            },
          });
        }
        return jsonResponse({'data': account()});
      };
      await tester.binding.setSurfaceSize(const Size(360, 640));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      Future<void> drain(Future<void> Function() action) async {
        await tester.runAsync(() async {
          await action();
          for (var i = 0; i < 20; i++) {
            await Future<void>.delayed(const Duration(milliseconds: 20));
            await tester.pump();
          }
        });
        await tester.pumpAndSettle();
      }

      await drain(() async {
        await f.signedIn();
        await tester.pumpWidget(MaterialApp(home: StandbyPage(client: f.api)));
      });
      expect(find.text('Verify phone'), findsOneWidget);
      expect(find.text('Choose a route'), findsNothing);
      verified = true;
      await drain(() => tester.tap(find.byTooltip('Refresh requests')));
      expect(find.text('Choose a route'), findsOneWidget);
      expect(find.byType(FilterChip), findsNWidgets(7));
      offered = true;
      await drain(() => tester.tap(find.byTooltip('Refresh requests')));
      expect(find.text('Your offer is here'), findsOneWidget);
      expect(
        find.text('Review the journeys, dates and price before deciding.'),
        findsOneWidget,
      );
      await tester.drag(find.byType(ListView), const Offset(0, -260));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Review your offer'));
      await tester.pumpAndSettle();
      expect(find.text('GHS 70.00'), findsOneWidget);
      expect(find.text('Credit per unused ride: GHS 1.00'), findsOneWidget);
      expect(find.text('Credit per unused ride: GHS 2.00'), findsOneWidget);
      expect(find.text('6 rides · Mon, Wed, Fri'), findsOneWidget);
      expect(find.text('6 rides · Mon, Wed, Sat'), findsOneWidget);
      expect(find.text('Going: no service on Sat.'), findsOneWidget);
      expect(find.text('Coming back: no service on Fri.'), findsOneWidget);
      expect(
        f.requests.where(
          (r) => r.method == 'POST' && r.path.endsWith('/accept'),
        ),
        isEmpty,
      );
      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Review your offer'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Accept and review payment'));
      await tester.pump(const Duration(milliseconds: 300));
      await tester.runAsync(() async {
        for (
          var i = 0;
          i < 20 && find.text('Ready for payment').evaluate().isEmpty;
          i++
        ) {
          await Future<void>.delayed(const Duration(milliseconds: 20));
          await tester.pump();
        }
      });
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('Ready for payment'), findsOneWidget);
      expect(
        find.text(
          'Pay with MoMo or card on Paystack. If you choose MoMo, approve the prompt on your phone. You are not charged until you confirm on Paystack.',
        ),
        findsOneWidget,
      );
      await tester.binding.setSurfaceSize(const Size(320, 568));
      tester.binding.platformDispatcher.textScaleFactorTestValue = 1.5;
      addTearDown(
        tester.binding.platformDispatcher.clearTextScaleFactorTestValue,
      );
      await tester.pump(const Duration(milliseconds: 300));
      expect(tester.takeException(), isNull);
      await tester.ensureVisible(find.text('Continue to Paystack'));
      await tester.ensureVisible(find.text('Later'));
      expect(tester.takeException(), isNull);
      await drain(() => tester.tap(find.text('Later')));
      await tester.pumpWidget(const SizedBox());
      f.api.dispose();
    },
  );
}
