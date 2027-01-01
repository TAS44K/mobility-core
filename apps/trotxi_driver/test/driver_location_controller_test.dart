import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/location_status.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/state/driver_location_controller.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

class _Client implements DriverApi {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Publisher extends PositionPublisher {
  _Publisher() : super(client: _Client());
  String? active;
  @override
  String? get runId => active;
  @override
  Future<PositionBlock?> start(String runId) async {
    active = runId;
    return null;
  }

  @override
  Future<void> stop() async {
    active = null;
  }
}

class _Trips implements TripsRepository {
  List<DriverRun> runs = [];
  Completer<List<DriverRun>>? pending;
  int reads = 0;
  Object? error;
  bool filterDates = false;
  @override
  Future<List<DriverRun>> myRuns({
    String? date,
    String? from,
    String? to,
  }) async {
    expectSync(
      date,
      isNull,
    ); // An overnight active trip must not be filtered out.
    reads++;
    if (error != null) throw error!;
    final result = pending == null ? runs : await pending!.future;
    if (!filterDates) return result;
    return result.where((run) {
      final day = CorridorTime.day(run.scheduledAt);
      return from != null &&
          to != null &&
          day.compareTo(from) >= 0 &&
          day.compareTo(to) <= 0;
    }).toList();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

DriverRun _run([RunStatus status = RunStatus.active]) => DriverRun(
  id: 'trip-1',
  routeId: 'route-1',
  routeName: 'Circle → Madina',
  scheduledAt: DateTime.utc(2026, 9, 12),
  status: status,
);

Future<void> _tick() => Future<void>.delayed(Duration.zero);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _Trips trips;
  late _Publisher publisher;
  late DriverLocationController controller;
  setUp(() {
    trips = _Trips();
    publisher = _Publisher();
    controller = DriverLocationController(trips: trips, publisher: publisher);
    controller.didChangeAppLifecycleState(AppLifecycleState.resumed);
  });
  tearDown(() {
    controller.dispose();
    publisher.dispose();
  });

  for (final stillActive in [true, false]) {
    testWidgets(
      'Today rechecks missing location against current assignment ($stillActive)',
      (t) async {
        controller.setSessionReady(true);
        await t.pump();
        trips.runs = [
          _run(stillActive ? RunStatus.active : RunStatus.completed),
        ];
        await t.pumpWidget(
          MultiProvider(
            providers: [
              Provider<DriverLocationController>.value(value: controller),
              ChangeNotifierProvider<PositionPublisher>.value(value: publisher),
            ],
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              home: Scaffold(body: TodayLocationStatus(activeRun: _run())),
            ),
          ),
        );
        expect(
          find.text('Location is not being shared for this trip.'),
          findsOneWidget,
        );
        expect(publisher.active, isNull);
        final reads = trips.reads;
        await t.tap(find.text('Retry location sharing'));
        await t.pumpAndSettle();
        expect(trips.reads, reads + 1);
        expect(publisher.active, stillActive ? 'trip-1' : null);
        if (!stillActive) {
          expect(find.textContaining('Check your connection'), findsOneWidget);
        }
        controller.setSessionReady(false);
        await t.pumpWidget(const SizedBox());
      },
    );
  }

  test(
    'cold restore and roster refresh retain GPS for a next-day active trip',
    () async {
      final tomorrow = DateTime.now().toUtc().add(const Duration(days: 1));
      trips.filterDates = true;
      trips.runs = [
        DriverRun(
          id: 'early-trip',
          routeId: 'route',
          routeName: 'Madina - Circle',
          scheduledAt: tomorrow,
          status: RunStatus.active,
        ),
      ];
      controller.setSessionReady(true);
      await _tick();
      expect(publisher.active, 'early-trip');
      await controller.refresh();
      expect(publisher.active, 'early-trip');
    },
  );

  test('no session or only scheduled trips never starts sharing', () async {
    trips.runs = [_run(RunStatus.scheduled)];
    await controller.refresh();
    expect(trips.reads, 0);
    controller.setSessionReady(true);
    await _tick();
    expect(publisher.active, isNull);
  });

  testWidgets(
    'failed restoration retries so an active trip resumes GPS after connectivity recovers',
    (tester) async {
      trips.error = const OfflineException();
      controller.setSessionReady(true);
      await tester.pump();
      expect(trips.reads, 1);
      expect(publisher.active, isNull);
      trips.error = null;
      trips.runs = [_run()];
      await tester.pump(const Duration(seconds: 30));
      expect(trips.reads, 2);
      expect(publisher.active, 'trip-1');
      controller.dispose();
    },
  );

  testWidgets(
    'idle GPS coordinator stops roster polling but monitors an active trip',
    (tester) async {
      trips.runs = [_run(RunStatus.scheduled)];
      controller.setSessionReady(true);
      await tester.pump();
      expect(trips.reads, 1);
      await tester.pump(const Duration(minutes: 10));
      expect(trips.reads, 1);
      expect(publisher.active, isNull);

      trips.runs = [_run()];
      controller.observeRun(_run());
      await tester.pump(const Duration(seconds: 30));
      expect(trips.reads, 2);
      expect(publisher.active, 'trip-1');
      controller.observeRun(_run(RunStatus.completed));
      await tester.pump(const Duration(minutes: 2));
      expect(trips.reads, 2);
      expect(publisher.active, isNull);
      controller.dispose();
    },
  );

  test(
    'restored active trip shares without constructing a Trip page',
    () async {
      trips.runs = [_run()];
      controller.setSessionReady(true);
      await _tick();
      expect(publisher.active, 'trip-1');
      // Screen navigation has no ownership of this publisher.
      await controller.refresh();
      expect(publisher.active, 'trip-1');
      controller.observeRun(_run(RunStatus.completed));
      expect(publisher.active, isNull);
    },
  );

  test('background keeps active tracking, sign-out stops it', () async {
    trips.runs = [_run()];
    controller.setSessionReady(true);
    await _tick();
    controller.didChangeAppLifecycleState(AppLifecycleState.paused);
    expect(publisher.active, 'trip-1');
    controller.didChangeAppLifecycleState(AppLifecycleState.resumed);
    expect(publisher.active, 'trip-1');
    await _tick();
    controller.setSessionReady(false);
    expect(publisher.active, isNull);
    controller.didChangeAppLifecycleState(AppLifecycleState.paused);
    controller.didChangeAppLifecycleState(AppLifecycleState.resumed);
    expect(publisher.active, isNull);
  });

  test('stale roster response cannot revive a completed trip', () async {
    controller.setSessionReady(true);
    await _tick();
    controller.observeRun(_run());
    trips.pending = Completer<List<DriverRun>>();
    final refresh = controller.refresh();
    controller.observeRun(_run(RunStatus.completed));
    trips.pending!.complete([_run()]);
    await refresh;
    expect(publisher.active, isNull);
  });

  test('background roster removal stops tracking', () async {
    trips.runs = [_run()];
    controller.setSessionReady(true);
    await _tick();
    controller.didChangeAppLifecycleState(AppLifecycleState.paused);
    trips.runs = [];
    await controller.refresh();
    expect(publisher.active, isNull);
  });

  test('background discovery never starts a native service', () async {
    controller.setSessionReady(true);
    await _tick();
    controller.didChangeAppLifecycleState(AppLifecycleState.paused);
    controller.observeRun(_run());
    expect(publisher.active, isNull);
    controller.didChangeAppLifecycleState(AppLifecycleState.resumed);
    expect(publisher.active, 'trip-1');
  });

  test(
    'old account lifecycle response cannot start sharing for a new session',
    () async {
      controller.setSessionReady(true);
      await _tick();
      final report = controller.captureRunObserver();
      controller.setSessionReady(false);
      controller.setSessionReady(true);
      await _tick();
      report(_run());
      expect(publisher.active, isNull);
    },
  );

  test(
    'roster removal stops sharing, but a network error alone does not',
    () async {
      trips.runs = [_run()];
      controller.setSessionReady(true);
      await _tick();
      trips.error = const OfflineException();
      await controller.refresh();
      expect(publisher.active, 'trip-1');
      trips.error = null;
      trips.runs = [];
      await controller.refresh();
      expect(publisher.active, isNull);
    },
  );
}
