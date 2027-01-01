import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Boarding/models/scan_result.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/scan_page.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/board_by_code_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/manifest_page.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

class _Trips implements TripsRepository {
  String? scannedPass;
  String? scannedRunId;
  int manifestReads = 0, boardingCalls = 0;
  String? typedCode;
  BoardingOutcome outcome = BoardingOutcome.ok;

  @override
  Future<List<ManifestRider>> manifest(String runId) async {
    manifestReads++;
    return [
      const ManifestRider(
        reservationId: 'another-reservation',
        name: 'Kojo Mensah',
        avatarUrl: null,
        boarded: false,
        direction: 'morning',
        source: 'confirmation',
        noShow: false,
      ),
      ManifestRider(
        reservationId: 'reservation-1',
        name: 'Ama Owusu',
        avatarUrl: 'https://images.example.test/riders/rider-1.jpg',
        boarded: manifestReads > 1,
        direction: 'morning',
        source: 'confirmation',
        noShow: false,
      ),
    ];
  }

  @override
  Future<List<DriverStop>> stopsFor(String routeId) async => const [
    DriverStop(seq: 0, name: 'Circle'),
    DriverStop(seq: 1, name: 'Madina'),
  ];

  @override
  Future<TripDetail> detail(String runId) async =>
      const TripDetail(stopCount: 2, vehicleRegistration: 'GT 4821-22');

  @override
  Future<BoardingResult> scan({
    required String pass,
    required String runId,
  }) async {
    boardingCalls++;
    scannedPass = pass;
    scannedRunId = runId;
    return BoardingResult(
      outcome: outcome,
      reservationId: 'reservation-1',
      deducted: outcome == BoardingOutcome.ok,
    );
  }

  @override
  Future<BoardingResult> boardByCodeOnRun({
    required String runId,
    required String code,
  }) async {
    boardingCalls++;
    scannedRunId = runId;
    typedCode = code;
    return BoardingResult(
      outcome: outcome,
      reservationId: 'reservation-1',
      deducted: outcome == BoardingOutcome.ok,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  setUpAll(() async {
    const output = String.fromEnvironment('BOARDING_OUTPUT');
    if (output.isNotEmpty) {
      final fonts = FontLoader('Poppins');
      for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
        fonts.addFont(rootBundle.load('assets/fonts/Poppins-$weight.ttf'));
      }
      await fonts.load();
      await (FontLoader(
        'MaterialIcons',
      )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
    }
  });
  testWidgets('decoded QR boards its rider and refreshes the manifest', (
    tester,
  ) async {
    final feedback = <MethodCall>[];
    final messenger = tester.binding.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'HapticFeedback.vibrate' ||
          call.method == 'SystemSound.play') {
        feedback.add(call);
      }
      return null;
    });
    addTearDown(
      () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
    );
    final trips = _Trips();
    final controller = RunController(
      trips: trips,
      run: DriverRun(
        id: 'trip-1',
        routeId: 'route-1',
        routeName: 'Circle → Madina',
        scheduledAt: DateTime.utc(2026, 9, 13, 6, 30),
        status: RunStatus.active,
        currentStopSeq: 0,
      ),
    );
    await controller.load();

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<TripsRepository>.value(value: trips),
          ChangeNotifierProvider<RunController>.value(value: controller),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: ScanPage(
              runId: 'trip-1',
              scannerBuilder: (_, onCode) => Center(
                child: ElevatedButton(
                  // The fake emitter is a camera frame, not a button click.
                  style: ElevatedButton.styleFrom(enableFeedback: false),
                  onPressed: () {
                    onCode('signed-pass-123');
                    onCode('signed-pass-123');
                  },
                  child: const Text('Emit QR'),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.tap(find.text('Emit QR'));
    await tester.pumpAndSettle();

    expect(trips.scannedPass, 'signed-pass-123');
    expect(trips.boardingCalls, 1);
    expect(trips.scannedRunId, 'trip-1');
    expect(trips.manifestReads, 2);
    expect(controller.detail.valueOrNull?.boarded, 1);
    expect(find.text('Ama Owusu'), findsOneWidget);
    expect(find.text('PASS ACCEPTED · BOARDED'), findsOneWidget);
    expect(find.text('Boarded at Circle · Stop 1 of 2'), findsOneWidget);
    void verdict(String label) {
      final node = tester.getSemantics(find.bySemanticsLabel(label));
      expect(node.flagsCollection.isLiveRegion, isTrue);
    }

    verdict('Boarded. One ride deducted.');
    expect(
      feedback.map((c) => c.arguments),
      unorderedEquals([
        'SystemSoundType.click',
        'HapticFeedbackType.lightImpact',
      ]),
    );
    trips.outcome = BoardingOutcome.invalid;
    await tester.ensureVisible(find.text('SCAN NEXT RIDER'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('SCAN NEXT RIDER'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Emit QR'));
    await tester.pumpAndSettle();
    feedback.clear();
    await tester.tap(find.text('Emit QR'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(milliseconds: 300));
    verdict('Pass not accepted. No ride deducted.');
    expect(
      feedback.map((c) => c.arguments),
      unorderedEquals([
        'SystemSoundType.click',
        'HapticFeedbackType.heavyImpact',
        'SystemSoundType.click',
        'HapticFeedbackType.heavyImpact',
      ]),
    );
    expect(trips.boardingCalls, 2);
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });
  for (final outcome in [BoardingOutcome.ok, BoardingOutcome.alreadyBoarded]) {
    testWidgets(
      'code identifies the returned rider without selecting a row: $outcome',
      (tester) async {
        final trips = _Trips()..outcome = outcome;
        final controller = RunController(
          trips: trips,
          run: DriverRun(
            id: 'trip-1',
            routeId: 'route-1',
            routeName: 'Circle to Madina',
            scheduledAt: DateTime.utc(2026, 9, 13),
            status: RunStatus.active,
          ),
        );
        await controller.load();
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          MultiProvider(
            providers: [
              Provider<TripsRepository>.value(value: trips),
              ChangeNotifierProvider<RunController>.value(value: controller),
            ],
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: const Scaffold(body: ManifestPage()),
            ),
          ),
        );
        expect(find.text('Scan pass').hitTestable(), findsOneWidget);
        await tester.tap(find.text('Enter code'));
        await tester.pumpAndSettle();
        expect(find.byType(BoardByCodePage), findsOneWidget);
        const output = String.fromEnvironment('BOARDING_OUTPUT');
        if (output.isNotEmpty && outcome == BoardingOutcome.ok) {
          await tester.pumpAndSettle();
          await expectLater(
            find.byType(BoardByCodePage),
            matchesGoldenFile('$output/driver-code.png'),
          );
        }

        for (final key in ['B', '7', 'K', 'Q']) {
          final button = find.widgetWithText(InkWell, key).first;
          await tester.ensureVisible(button);
          await tester.tap(button);
          await tester.pump();
        }
        await tester.ensureVisible(
          find.bySemanticsLabel('Delete last character'),
        );
        await tester.tap(find.bySemanticsLabel('Delete last character'));
        await tester.tap(find.widgetWithText(InkWell, '3').first);
        await tester.ensureVisible(find.text('BOARD'));
        await tester.tap(find.text('BOARD'));
        await tester.pumpAndSettle();
        expect(trips.typedCode, 'B7K3');
        expect(trips.scannedRunId, 'trip-1');
        expect(trips.boardingCalls, 1);
        expect(trips.manifestReads, 2);
        if (output.isNotEmpty && outcome == BoardingOutcome.ok) {
          await tester.pumpAndSettle();
          await expectLater(
            find.byType(BoardByCodePage),
            matchesGoldenFile('$output/driver-identified.png'),
          );
        }

        expect(find.text('Ama Owusu'), findsWidgets);
        expect(
          find.text(
            outcome == BoardingOutcome.ok
                ? 'PASS ACCEPTED · BOARDED'
                : 'ALREADY BOARDED',
          ),
          findsOneWidget,
        );
        expect(
          find.text(
            outcome == BoardingOutcome.ok ? '1 deducted' : 'None deducted',
          ),
          findsOneWidget,
        );
        await tester.ensureVisible(find.text('Board next rider'));
        await tester.tap(find.text('Board next rider'));
        await tester.pump();
        expect(find.text('B   7   K   3'), findsNothing);
        expect(trips.boardingCalls, 1);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller.dispose();
      },
    );
  }
}
