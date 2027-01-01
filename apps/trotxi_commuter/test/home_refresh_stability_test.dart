import 'dart:async';
import 'package:trotxi_commuter/Features/Home/widgets/commuter_skeleton.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/home_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/trip_tracking_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/home_overview.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/main.dart' show trotxiClientProvider;
import 'figma_home_test.dart'
    show homeFixture, mountHome, reservation, returnReservation;
import 'commuter_fonts.dart';
import 'replacement_fixture.dart';

void main() {
  ProviderContainer container(WidgetTester tester) =>
      ProviderScope.containerOf(tester.element(find.byType(HomeTab)));

  Future<void> settle(WidgetTester tester) async {
    await tester.pump();
    await tester.pumpAndSettle();
  }

  for (final allocated in [true, false]) {
    testWidgets(
      'scheduled journey does not poll while idle, allocated=$allocated',
      (tester) async {
        final f = homeFixture();
        addTearDown(f.api.dispose);
        if (!allocated) {
          final original = f.reply;
          f.reply = (r) {
            if (r.path == '/v1/me/reservations') {
              return jsonResponse(
                page([
                  {...reservation(status: 'pending'), 'journeyConfirmed': true},
                ]),
              );
            }
            return original(r);
          };
        }
        await mountHome(tester, f);
        final count = f.requests.length;
        final bounds = tester.getRect(
          find.byKey(const ValueKey('home-journey-status')),
        );
        await tester.pump(const Duration(minutes: 10));
        await settle(tester);
        expect(f.requests, hasLength(count));
        expect(
          tester.getRect(find.byKey(const ValueKey('home-journey-status'))),
          bounds,
        );
        expect(find.byTooltip('Show boarding pass'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final failure in ['timeout', '503']) {
    testWidgets(
      'active reservation recovers initial $failure details without navigation',
      (tester) async {
        final f = homeFixture();
        addTearDown(f.api.dispose);
        final original = f.reply;
        var failing = true;
        f.reply = (r) {
          if (r.path == '/v1/me/reservations') {
            return jsonResponse(
              page([
                {...reservation(), 'tripStatus': 'active'},
              ]),
            );
          }
          if (r.path == '/v1/me/reservations/seat') {
            if (failing) {
              if (failure == 'timeout') {
                throw DioException(
                  requestOptions: r,
                  type: DioExceptionType.receiveTimeout,
                );
              }
              return jsonResponse({
                'error': {'code': 'unavailable', 'message': 'Retry'},
              }, 503);
            }
            return jsonResponse({
              'data': {
                'reservation': {...reservation(), 'tripStatus': 'active'},
                'route': {'id': 'route', 'name': 'Adenta to Airport City'},
                'trip': {
                  'id': 'trip',
                  'scheduledAt': '${reservation()['travelDate']}T06:30:00Z',
                  'status': 'active',
                },
              },
            });
          }
          return original(r);
        };
        await mountHome(tester, f);
        // Exhaust the one bounded transport retry before measuring the
        // separate Home refresh interval. A 503 has no transport retry.
        final mountedAt = tester.binding.clock.now();
        if (failure == 'timeout') {
          await tester.pump(const Duration(milliseconds: 601));
          await settle(tester);
        }
        expect(find.byType(TripTrackingPage), findsNothing);
        final initialDetails = f.requests
            .where((r) => r.path == '/v1/me/reservations/seat')
            .length;
        expect(initialDetails, failure == 'timeout' ? 2 : 1);
        final initialStatus = f.requests
            .where((r) => r.path == '/v1/me/reservations')
            .length;
        failing = false;
        await tester.pump(
          const Duration(seconds: 29) -
              tester.binding.clock.now().difference(mountedAt),
        );
        await settle(tester);
        expect(
          f.requests.where((r) => r.path == '/v1/me/reservations/seat'),
          hasLength(initialDetails),
        );
        await tester.pump(const Duration(seconds: 8));
        await settle(tester);
        expect(
          f.requests.where((r) => r.path == '/v1/me/reservations/seat'),
          hasLength(initialDetails + 1),
        );
        expect(
          f.requests.where((r) => r.path == '/v1/me/reservations'),
          hasLength(initialStatus + 1),
        );
        expect(find.byType(TripTrackingPage), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets('active reservation does not overlap unresolved detail reads', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    final original = f.reply;
    // Keep this fake adapter pending beyond a Home interval, independently
    // of Dio's transport timeout. Production timeout settings are unchanged.
    f.transport.dio.options.receiveTimeout = null;
    final delayed = Completer<ResponseBody>();
    f.reply = (r) {
      if (r.path == '/v1/me/reservations') {
        return jsonResponse(
          page([
            {...reservation(), 'tripStatus': 'active'},
          ]),
        );
      }
      if (r.path == '/v1/me/reservations/seat') return delayed.future;
      return original(r);
    };
    await mountHome(tester, f);
    final count = f.requests.length;
    await tester.pump(const Duration(minutes: 2));
    await settle(tester);
    expect(f.requests, hasLength(count));
    delayed.complete(
      jsonResponse({
        'error': {'code': 'unavailable', 'message': 'Retry'},
      }, 503),
    );
    await settle(tester);
    await tester.pump(const Duration(seconds: 36));
    await settle(tester);
    expect(
      f.requests.where((r) => r.path == '/v1/me/reservations/seat'),
      // The 36-second window can cross one or two jittered boundaries.
      hasLength(inInclusiveRange(2, 3)),
    );
    await tester.pumpWidget(const SizedBox());
  });

  for (final status in [403, 404]) {
    testWidgets('active reservation does not retry detail refusal $status', (
      tester,
    ) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      final original = f.reply;
      f.reply = (r) {
        if (r.path == '/v1/me/reservations') {
          return jsonResponse(
            page([
              {...reservation(), 'tripStatus': 'active'},
            ]),
          );
        }
        if (r.path == '/v1/me/reservations/seat') {
          return jsonResponse({
            'error': {'code': 'forbidden', 'message': 'Access refused'},
          }, status);
        }
        return original(r);
      };
      await mountHome(tester, f);
      final count = f.requests.length;
      await tester.pump(const Duration(minutes: 2));
      await settle(tester);
      expect(f.requests, hasLength(count));
      expect(find.byType(TripTrackingPage), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });
  }

  testWidgets('active detail recovery pauses while Home is hidden', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    final original = f.reply;
    f.reply = (r) {
      if (r.path == '/v1/me/reservations') {
        return jsonResponse(
          page([
            {...reservation(), 'tripStatus': 'active'},
          ]),
        );
      }
      if (r.path == '/v1/me/reservations/seat') {
        return jsonResponse({
          'error': {'code': 'unavailable', 'message': 'Retry'},
        }, 503);
      }
      return original(r);
    };
    await mountHome(tester, f);
    await tester.tap(find.byKey(const ValueKey('dock-profile')));
    await settle(tester);
    final count = f.requests.length;
    await tester.pump(const Duration(minutes: 2));
    await settle(tester);
    expect(f.requests, hasLength(count));
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'a slow manual refresh preserves the complete card and its layout',
    (tester) async {
      await loadCommuterFonts();
      final f = homeFixture(returning: true);
      addTearDown(f.api.dispose);
      await mountHome(tester, f);
      final bounds = tester.getRect(
        find.byKey(const ValueKey('home-journey-status')),
      );
      final delayed = Completer<void>();
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/reservations'
          ? delayed.future.then(
              (_) => jsonResponse(page([reservation(), returnReservation()])),
            )
          : original(r);
      final refresh = tester
          .widget<RefreshIndicator>(find.byType(RefreshIndicator))
          .onRefresh();
      await settle(tester);
      expect(
        tester.getRect(find.byKey(const ValueKey('home-journey-status'))),
        bounds,
      );
      expect(find.text('Airport City → Adenta'), findsWidgets);
      expect(find.text('Pickup · Adenta'), findsWidgets);
      expect(find.text('Drop-off · Airport City'), findsWidgets);
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(find.byType(CommuterSkeleton), findsNothing);
      expect(find.byTooltip('Show boarding pass'), findsOneWidget);
      // A second pull shares the running reservation read instead of restarting it.
      final count = f.requests.length;
      final second = tester
          .widget<RefreshIndicator>(find.byType(RefreshIndicator))
          .onRefresh();
      await settle(tester);
      expect(f.requests, hasLength(count));
      delayed.complete();
      await settle(tester);
      await Future.wait([refresh, second]);
      expect(
        tester.getRect(find.byKey(const ValueKey('home-journey-status'))),
        bounds,
      );
      expect(
        f.requests.where((r) => r.path == '/v1/me/reservations/seat'),
        hasLength(2),
      );
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'exhausted refresh keeps the last journey, shows a notice and stops retrying',
    (tester) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      await mountHome(tester, f);
      final original = f.reply;
      f.reply = (r) {
        if (r.path == '/v1/me/reservations') {
          throw DioException(
            requestOptions: r,
            type: DioExceptionType.receiveTimeout,
          );
        }
        return original(r);
      };
      final refresh = tester
          .widget<RefreshIndicator>(find.byType(RefreshIndicator))
          .onRefresh();
      await settle(tester);
      // Advance the fake clock through the GET backoff before awaiting it.
      await tester.pump(const Duration(milliseconds: 601));
      await settle(tester);
      await refresh;
      expect(find.byKey(const ValueKey('home-journey-status')), findsOneWidget);
      expect(find.text('Pickup · Adenta'), findsWidgets);
      expect(find.byTooltip('Show boarding pass'), findsOneWidget);
      expect(
        find.text(
          'Showing your last ride update. Refresh to check for changes.',
        ),
        findsOneWidget,
      );
      final count = f.requests.length;
      await tester.pump(const Duration(minutes: 2));
      await settle(tester);
      expect(f.requests, hasLength(count));
      f.reply = original;
      await tester.ensureVisible(find.text('Refresh'));
      await tester.tap(find.text('Refresh'));
      await settle(tester);
      expect(
        find.text(
          'Showing your last ride update. Refresh to check for changes.',
        ),
        findsNothing,
      );
      expect(find.byKey(const ValueKey('home-journey-status')), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final status in ['declined', 'unseated', 'empty']) {
    testWidgets(
      'a successful $status refresh removes the old confirmed action',
      (tester) async {
        final f = homeFixture();
        addTearDown(f.api.dispose);
        await mountHome(tester, f);
        final original = f.reply;
        f.reply = (r) => r.path == '/v1/me/reservations'
            ? jsonResponse(
                page(status == 'empty' ? [] : [reservation(status: status)]),
              )
            : original(r);
        final refresh = tester
            .widget<RefreshIndicator>(find.byType(RefreshIndicator))
            .onRefresh();
        await settle(tester);
        await refresh;
        expect(find.byKey(const ValueKey('home-journey-status')), findsNothing);
        expect(find.byTooltip('Show boarding pass'), findsNothing);
        expect(
          find.text(
            'Showing your last ride update. Refresh to check for changes.',
          ),
          findsNothing,
        );
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets(
    'an access refusal clears the cached journey instead of presenting it as confirmed',
    (tester) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      await mountHome(tester, f);
      final original = f.reply;
      f.reply = (r) => r.path == '/v1/me/reservations'
          ? jsonResponse({
              'error': {'code': 'forbidden', 'message': 'Access refused.'},
            }, 403)
          : original(r);
      final refresh = tester
          .widget<RefreshIndicator>(find.byType(RefreshIndicator))
          .onRefresh();
      await settle(tester);
      await refresh;
      expect(find.byKey(const ValueKey('home-journey-status')), findsNothing);
      expect(find.byTooltip('Show boarding pass'), findsNothing);
      expect(find.text("Couldn't load your ride status"), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('access refusal also clears cached upcoming card', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await mountHome(tester, f);
    final original = f.reply;
    f.reply = (r) => r.path == '/v1/me/reservations'
        ? jsonResponse({
            'error': {'code': 'forbidden', 'message': 'Access refused.'},
          }, 403)
        : original(r);
    final refresh = tester
        .widget<RefreshIndicator>(find.byType(RefreshIndicator))
        .onRefresh();
    await settle(tester);
    await refresh;
    expect(find.byKey(const ValueKey('home-journey-status')), findsNothing);
    await tester.scrollUntilVisible(
      find.text('Upcoming'),
      300,
      scrollable: find
          .descendant(
            of: find.byType(HomeTab),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await settle(tester);
    expect(
      find.text('Journey confirmed'),
      findsNothing,
      reason: 'A cached upcoming journey must clear after an explicit 403',
    );
    expect(find.text('Adenta to Airport City'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('detail access refusal clears cached route details', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await mountHome(tester, f);
    final original = f.reply;
    f.reply = (r) => r.path == '/v1/me/reservations/seat'
        ? jsonResponse({
            'error': {'code': 'forbidden', 'message': 'Access refused.'},
          }, 403)
        : original(r);
    final refresh = tester
        .widget<RefreshIndicator>(find.byType(RefreshIndicator))
        .onRefresh();
    await settle(tester);
    await refresh;
    expect(
      find.text('Adenta to Airport City'),
      findsNothing,
      reason: '403 is not a transient detail transport failure',
    );
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'same reservation reallocation drops previous upcoming trip details',
    (tester) async {
      final f = homeFixture(returning: true);
      addTearDown(f.api.dispose);
      await mountHome(tester, f);
      final oldStops = find.descendant(
        of: find.byType(HomeUpcoming),
        matching: find.text('Airport City → Adenta'),
        skipOffstage: false,
      );
      await tester.scrollUntilVisible(
        oldStops,
        300,
        scrollable: find.byType(Scrollable).first,
      );
      expect(oldStops, findsOneWidget);
      final original = f.reply;
      final delayed = Completer<void>();
      f.reply = (r) {
        if (r.path == '/v1/me/reservations') {
          return jsonResponse(
            page([
              reservation(),
              {...returnReservation(), 'tripId': 'new-trip'},
            ]),
          );
        }
        if (r.path == '/v1/me/reservations/back') {
          return delayed.future.then((_) => original(r));
        }
        return original(r);
      };
      final refresh = tester
          .widget<RefreshIndicator>(find.byType(RefreshIndicator))
          .onRefresh();
      await settle(tester);
      await refresh;
      await tester.scrollUntilVisible(
        find.text('Upcoming'),
        300,
        scrollable: find
            .descendant(
              of: find.byType(HomeTab),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      await settle(tester);
      final found = oldStops.evaluate().length;
      delayed.complete();
      await settle(tester);
      await tester.pumpWidget(const SizedBox());
      expect(
        found,
        0,
        reason:
            'The current list points to new-trip, but old-trip details must not survive just because reservation ID matches',
      );
    },
  );

  testWidgets('released allocation drops old hero departure details', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    await mountHome(tester, f);
    final original = f.reply;
    final delayed = Completer<void>();
    f.reply = (r) {
      if (r.path == '/v1/me/reservations') {
        return jsonResponse(
          page([
            {
              ...reservation(status: 'pending'),
              'tripId': 'new-planned-trip',
              'journeyConfirmed': true,
            },
          ]),
        );
      }
      if (r.path == '/v1/me/reservations/seat') {
        return delayed.future.then((_) => original(r));
      }
      return original(r);
    };
    final refresh = tester
        .widget<RefreshIndicator>(find.byType(RefreshIndicator))
        .onRefresh();
    await settle(tester);
    await refresh;
    final oldDepartureCount = find.text('Departs 6:30 AM').evaluate().length;
    delayed.complete();
    await settle(tester);
    await tester.pumpWidget(const SizedBox());
    expect(
      oldDepartureCount,
      0,
      reason:
          'The old allocated trip is no longer the current confirmed planned journey',
    );
  });

  testWidgets(
    'brief focus changes and returning to Home do not refetch fresh data',
    (tester) async {
      final f = homeFixture();
      addTearDown(f.api.dispose);
      await mountHome(tester, f);
      final reads = f.requests
          .where((r) => r.path == '/v1/me/reservations')
          .length;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await settle(tester);
      await tester.tap(find.byKey(const ValueKey('dock-profile')));
      await settle(tester);
      await tester.tap(find.byKey(const ValueKey('dock-home')));
      await settle(tester);
      expect(
        f.requests.where((r) => r.path == '/v1/me/reservations'),
        hasLength(reads),
      );
      expect(find.byKey(const ValueKey('home-journey-status')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('viewing and closing the QR does not reload the home journey', (
    tester,
  ) async {
    final f = homeFixture();
    addTearDown(f.api.dispose);
    final original = f.reply;
    f.reply = (r) {
      if (r.path == '/v1/me/reservations/seat/pass') {
        return jsonResponse({
          'data': {
            'reservationId': 'seat',
            'tripId': 'trip',
            'qrToken': 'synthetic-proof',
            'boardingCode': 'ABCD',
            'expiresAt': DateTime.now()
                .add(const Duration(minutes: 1))
                .toIso8601String(),
          },
        });
      }
      return original(r);
    };
    await mountHome(tester, f);
    await tester.ensureVisible(find.byTooltip('Show boarding pass'));
    await tester.tap(find.byTooltip('Show boarding pass'));
    await settle(tester);
    expect(find.byType(BoardingQr), findsOneWidget);
    final count = f.requests.length;
    await tester.pageBack();
    await settle(tester);
    expect(f.requests, hasLength(count));
    expect(find.byKey(const ValueKey('home-journey-status')), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  for (final dayChange in [false, true]) {
    testWidgets(
      'old journey is cleared when ${dayChange ? 'service day' : 'direction'} changes, even if the new read fails',
      (tester) async {
        final f = homeFixture();
        addTearDown(f.api.dispose);
        var day = wire.Date.now(utc: true);
        if (dayChange) {
          await tester.pumpWidget(
            ProviderScope(
              overrides: [
                trotxiClientProvider.overrideWithValue(f.api),
                homeServiceDayProvider.overrideWith((ref) => day),
              ],
              child: MaterialApp(
                theme: AppTheme.lightTheme,
                home: HomeTab(
                  client: f.api,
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
          await settle(tester);
        } else {
          await mountHome(tester, f);
        }
        final c = container(tester);
        final original = f.reply;
        final delayed = Completer<void>();
        f.reply = (r) => r.path == '/v1/me/reservations'
            ? delayed.future.then(
                (_) => jsonResponse({
                  'error': {'code': 'unavailable', 'message': 'Retry'},
                }, 503),
              )
            : original(r);
        if (dayChange) {
          final next = day.toDateTime().add(const Duration(days: 1));
          day = wire.Date(next.year, next.month, next.day);
          c.invalidate(homeServiceDayProvider);
        } else {
          c
              .read(selectedDirectionProvider.notifier)
              .select(CommuteDirection.returning);
        }
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));
        expect(find.byKey(const ValueKey('home-journey-status')), findsNothing);
        expect(
          find.text('Your journey is confirmed for this departure.'),
          findsNothing,
        );
        delayed.complete();
        await settle(tester);
        expect(find.byKey(const ValueKey('home-journey-status')), findsNothing);
        expect(find.byTooltip('Show boarding pass'), findsNothing);
        expect(find.text("Couldn't load your ride status"), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
}
