import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_sharing_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/shared_trip_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'replacement_fixture.dart';
import 'home_parity_test.dart' show parityLive, parityDetail;

const shareId = '56e437b5-ff93-4ed9-a57e-307a5f26e1bb';
const accessId = '26a51489-63b5-4c24-9d6f-e3f16d72d807';
Map<String, Object?> request([String state = 'pending']) => {
  'id': accessId,
  'recipientName': 'Ama Mensah',
  'recipientHint': 'Account 123456',
  'editToken': '"access:1"',
  'state': state,
  'approvedAt': state == 'approved' ? timestamp : null,
  'decidedAt': state == 'pending' ? null : timestamp,
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
Map<String, Object?> share([String state = 'pending']) => {
  'id': shareId,
  'reservationId': 'seat',
  'shareUrl': 'https://ops.trotxi.test/shared-trip/#share=${'x' * 43}',
  'editToken': '"share:1"',
  'state': 'active',
  'expiresAt': '2026-11-29T12:00:00Z',
  'revokedAt': null,
  'requests': [request(state)],
  'createdAt': timestamp,
  'updatedAt': timestamp,
  'version': 1,
};
Map<String, Object?> followed(String state, {String phase = 'approaching'}) => {
  'id': accessId,
  'state': state,
  'ownerName': state == 'approved' || state == 'pending' ? 'Kofi' : null,
  'createdAt': timestamp,
  'expiresAt': '2026-11-29T12:00:00Z',
  'journey': state == 'approved'
      ? {
          'routeName': 'Private route',
          'ownerName': 'Kofi',
          'vehiclePlate': 'GT 1234-20',
          'pickupStop': parityDetail(phase)['pickupStop'],
          'dropoffStop': parityDetail(phase)['dropoffStop'],
          'live': phase == 'confirmed'
              ? {
                  ...parityLive(phase),
                  'state': 'not_started',
                  'position': null,
                  'etas': [],
                }
              : parityLive(phase),
        }
      : null,
};
void main() {
  testWidgets('approval sends the current edit token and reloads requests', (
    tester,
  ) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    await f.signedIn();
    var state = 'pending';
    f.reply = (r) {
      if (r.path.endsWith('/decision')) {
        expect(r.headers['If-Match'] ?? r.headers['if-match'], '"access:1"');
        expect(bodyOf(r)['decision'], 'approve');
        state = 'approved';
        return jsonResponse({'data': request(state)});
      }
      return jsonResponse({
        'data': {'share': share(state)},
      });
    };
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: TripSharingPage(client: f.api, reservationId: 'seat'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Ama Mensah'), findsOneWidget);
    await tester.ensureVisible(find.text('Approve'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Approve'));
    await tester.pumpAndSettle();
    expect(state, 'approved');
    await tester.scrollUntilVisible(
      find.text('Remove access'),
      100,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Remove access'), findsOneWidget);
    expect(find.text('Approve'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });
  for (final phase in ['pending', 'not_started']) {
    testWidgets(
      '$phase recipient does not poll or show unapproved route details',
      (tester) async {
        final f = Fixture();
        addTearDown(f.api.dispose);
        await f.signedIn();
        f.reply = (_) => jsonResponse({
          'data': phase == 'pending'
              ? followed('pending')
              : followed('approved', phase: 'confirmed'),
        });
        await tester.pumpWidget(
          MaterialApp(
            home: SharedTripPage(
              client: f.api,
              accessId: accessId,
              mapBuilder: (_, _) => const SizedBox(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        final reads = f.requests.length;
        await tester.pump(const Duration(minutes: 2));
        expect(f.requests.length, reads);
        if (phase == 'pending') {
          expect(find.textContaining('Private route'), findsNothing);
        } else {
          expect(find.text('Trip has not started.'), findsOneWidget);
        }
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
  testWidgets(
    'active sharing pauses in background and clears revoked details',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await f.signedIn();
      var state = 'approved';
      f.reply = (_) => jsonResponse({'data': followed(state)});
      await tester.pumpWidget(
        MaterialApp(
          home: SharedTripPage(
            client: f.api,
            accessId: accessId,
            mapBuilder: (_, _) => const SizedBox(key: ValueKey('shared-map')),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('shared-map')), findsOneWidget);
      final reads = f.requests.length;
      await tester.pump(const Duration(seconds: 20));
      await tester.pumpAndSettle();
      expect(f.requests.length, greaterThan(reads));
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      final pausedReads = f.requests.length;
      await tester.pump(const Duration(minutes: 1));
      expect(f.requests.length, pausedReads);
      state = 'revoked';
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.text('Access removed'), findsOneWidget);
      expect(find.byKey(const ValueKey('shared-map')), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );
  testWidgets(
    'resuming while withdrawal is pending waits for the mutation before rechecking',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await f.signedIn();
      final gate = Completer<void>();
      var withdrawn = false;
      var reads = 0;
      f.reply = (r) {
        if (r.path.endsWith('/withdraw')) {
          return gate.future.then((_) {
            withdrawn = true;
            return jsonResponse({'data': followed('withdrawn')});
          });
        }
        reads++;
        return jsonResponse({
          'data': followed(
            withdrawn ? 'withdrawn' : 'approved',
            phase: 'confirmed',
          ),
        });
      };
      await tester.pumpWidget(
        MaterialApp(
          home: SharedTripPage(
            client: f.api,
            accessId: accessId,
            mapBuilder: (_, _) => const SizedBox(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Stop following'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Stop following'));
      await tester.pump();
      final before = reads;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(reads, before);
      gate.complete();
      await tester.pumpAndSettle();
      expect(find.text('You stopped following'), findsOneWidget);
      expect(find.textContaining('Private route'), findsNothing);
      expect(reads, before + 1);
      await tester.pumpWidget(const SizedBox());
    },
  );

  const output = String.fromEnvironment('SHARING_PREVIEW_OUTPUT');
  if (output.isNotEmpty) {
    for (final dark in [false, true]) {
      testWidgets('render sharing ${dark ? 'dark' : 'light'}', (tester) async {
        final f = Fixture();
        addTearDown(f.api.dispose);
        await f.signedIn();
        f.reply = (_) => jsonResponse({
          'data': {'share': share()},
        });
        await (FontLoader(
          'Poppins',
        )..addFont(rootBundle.load('assets/fonts/Poppins-Regular.ttf'))).load();
        await (FontLoader(
          'MaterialIcons',
        )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          MaterialApp(
            theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
            home: RepaintBoundary(
              key: const ValueKey('sharing-preview'),
              child: TripSharingPage(client: f.api, reservationId: 'seat'),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await expectLater(
          find.byKey(const ValueKey('sharing-preview')),
          matchesGoldenFile('$output/sharing-${dark ? 'dark' : 'light'}.png'),
        );
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
