import 'package:flutter/material.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/scan_page.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/run_map.dart';
import 'package:trotxi_map/trotxi_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/Presentations/Run/pages/run_page.dart';
import 'package:trotxi_driver/Presentations/Shell/pages/driver_shell.dart';
import 'package:trotxi_driver/Presentations/Shell/widgets/driver_nav.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_driver/core/state/loadable.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/core/state/today_controller.dart';
import 'package:trotxi_driver/data/config_repository.dart';
import 'package:trotxi_driver/data/driver_auth_repository.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_driver/data/route_map_repository.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

class _Auth implements DriverAuthRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Client implements DriverApi {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Config implements ConfigRepository {
  @override
  Future<AppConfig> load() async => AppConfig.empty;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Maps implements RouteMapRepository {
  @override
  Future<RouteShape> shapeFor(String routeId) async => const RouteShape(
    points: [],
    stops: [
      MappedStop(
        id: 's0',
        name: 'Circle',
        seq: 0,
        position: LatLng(5.57, -0.22),
      ),
    ],
    source: RouteShapeSource.stops,
    runCount: 0,
  );

  @override
  Future<VehicleFix?> vehicleOn(String runId) async =>
      throw const OfflineException();

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Trips implements TripsRepository {
  int reads = 0;
  int manifests = 0;
  int details = 0;
  bool assigned = true;
  TrotxiException? failure;
  DriverRun run = DriverRun(
    id: 'trip-1',
    routeId: 'route-1',
    routeName: 'Circle → Madina',
    scheduledAt: DateTime.utc(2026, 9, 13, 6, 30),
    status: RunStatus.scheduled,
  );

  @override
  Future<List<DriverRun>> myRuns({
    String? date,
    String? from,
    String? to,
  }) async {
    reads++;
    return assigned ? [run] : [];
  }

  @override
  Future<List<ManifestRider>> manifest(String runId) async {
    manifests++;
    if (failure case final error?) throw error;
    return [];
  }

  @override
  Future<List<DriverStop>> stopsFor(String routeId) async => const [
    DriverStop(seq: 0, name: 'Circle'),
    DriverStop(seq: 1, name: 'Madina'),
  ];

  @override
  Future<TripDetail> detail(String runId) async {
    details++;
    return const TripDetail(stopCount: 2, vehicleRegistration: 'GT 4821-22');
  }

  @override
  Future<DriverRun> start(String runId) async {
    // The roster deliberately lags the accepted transition. Timer jitter must
    // not decide whether this regression actually exercises a stale roster.
    return DriverRun(
      id: run.id,
      routeId: run.routeId,
      routeName: run.routeName,
      scheduledAt: run.scheduledAt,
      status: RunStatus.active,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets('empty tabs recover without opening a camera', (tester) async {
    final trips = _Trips()..assigned = false;
    final today = TodayController(
      trips: trips,
      now: () => DateTime.utc(2026, 9, 13, 5),
    );
    await today.load();
    addTearDown(today.dispose);
    final positions = PositionPublisher(client: _Client());
    addTearDown(positions.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<TripsRepository>.value(value: trips),
          ChangeNotifierProvider<TodayController>.value(value: today),
          ChangeNotifierProvider(create: (_) => AppThemeController()),
          ChangeNotifierProvider(
            create: (_) => ConfigController(config: _Config()),
          ),
          ChangeNotifierProvider<PositionPublisher>.value(value: positions),
          Provider<RouteMapRepository>.value(value: _Maps()),
          ChangeNotifierProvider(
            create: (_) => SessionController(auth: _Auth()),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const DriverShell(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    for (final (tab, message) in [
      ('Trip', 'No upcoming trip'),
      ('Riders', 'No rider list yet'),
      ('Scan', 'No trip to scan for'),
    ]) {
      await tester.tap(find.text(tab).last);
      await tester.pumpAndSettle();
      expect(find.text(message), findsOneWidget);
      expect(find.byType(ScanPage), findsNothing);
    }
    trips.assigned = true;
    await tester.tap(find.text('Refresh assignments'));
    await tester.pumpAndSettle();
    expect(find.text('Scanning is off'), findsOneWidget);
    expect(find.byType(ScanPage), findsNothing);
    await tester.tap(find.text('View trip'));
    await tester.pumpAndSettle();
    expect(find.byType(RunPage), findsOneWidget);
    await tester.tap(find.text('Riders').last);
    await tester.pumpAndSettle();
    expect(find.textContaining('Nobody has confirmed'), findsOneWidget);
    expect(find.text('all aboard'), findsNothing);
    expect(find.text('0 of 0 boarded'), findsNothing);
    expect(find.text('Search by name or stop'), findsNothing);
    expect(find.text('Scan pass'), findsNothing);
    expect(find.text('Enter code'), findsNothing);
    trips.failure = const OfflineException();
    await today.load();
    await tester.pumpAndSettle();
    expect(find.text('Rider list sync failed'), findsOneWidget);
    trips.failure = null;
    await tester.tap(find.text('Retry sync'));
    await tester.pumpAndSettle();
    expect(find.text('Retry sync'), findsNothing);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
  });


  testWidgets('accepted start enables Scan without waiting for Today to refresh', (
    tester,
  ) async {
    final trips = _Trips();
    final today = TodayController(
      trips: trips,
      now: () => DateTime.utc(2026, 9, 13, 5),
    );
    await today.load();
    expect(today.board.valueOrNull?.next?.status, RunStatus.scheduled);
    final positions = PositionPublisher(client: _Client());
    addTearDown(positions.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<TripsRepository>.value(value: trips),
          ChangeNotifierProvider<TodayController>.value(value: today),
          ChangeNotifierProvider(create: (_) => AppThemeController()),
          ChangeNotifierProvider(
            create: (_) => ConfigController(config: _Config()),
          ),
          ChangeNotifierProvider<PositionPublisher>.value(value: positions),
          Provider<RouteMapRepository>.value(value: _Maps()),
          ChangeNotifierProvider(
            create: (_) => SessionController(auth: _Auth()),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const DriverShell(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.byType(RunMap));
    expect(tester.widget<RunMap>(find.byType(RunMap)).isActive, isFalse);
    expect(find.text('GPS off until trip starts'), findsOneWidget);
    final idleReads = trips.reads;
    await tester.pump(const Duration(minutes: 10));
    expect(
      trips.reads,
      idleReads,
      reason: 'An idle shell does not need roster polling',
    );

    await tester.tap(find.text('Trip'));
    await tester.pumpAndSettle();
    expect(find.byType(RunPage), findsOneWidget);
    expect(tester.widget<DriverNav>(find.byType(DriverNav)).canScan, isFalse);

    final runContext = tester.element(find.byType(RunPage));
    final runController = Provider.of<RunController>(runContext, listen: false);
    await runController.start();
    await tester.pumpAndSettle();

    // The Today board deliberately remains stale to reproduce the device
    // transition that exposed this bug during the acceptance walkthrough.
    expect(today.board.valueOrNull?.next?.status, RunStatus.scheduled);
    final nav = tester.widget<DriverNav>(find.byType(DriverNav));
    expect(nav.canScan, isTrue);
    expect(nav.tripHasAlert, isTrue);
    expect(
      find.text('Navigate to stop'),
      findsOneWidget,
      reason:
          'Starting a trip should expose directions before the first GPS reading.',
    );
    expect(tester.takeException(), isNull);

    trips.run = runController.currentRun;
    final before = (trips.reads, trips.manifests, trips.details);
    await tester.pump(const Duration(seconds: 37));
    await tester.pumpAndSettle();
    final cycles = trips.reads - before.$1;
    expect(cycles, greaterThan(0));
    debugPrint(
      'PERF foreground cycles=$cycles manifests=${trips.manifests - before.$2} details=${trips.details - before.$3}',
    );
    expect(
      (trips.manifests - before.$2, trips.details - before.$3),
      (cycles, 0),
    );
    expect(tester.widget<DriverNav>(find.byType(DriverNav)).canScan, isTrue);

    final preResume = (trips.reads, trips.manifests, trips.details);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump(const Duration(minutes: 1));
    expect((trips.reads, trips.manifests, trips.details), preResume);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(
      (
        trips.reads - preResume.$1,
        trips.manifests - preResume.$2,
        trips.details - preResume.$3,
      ),
      (1, 1, 0),
    );

    // An older roster cannot overwrite an explicit boarding refresh.
    final publish = runController.captureBoardRefresh()!;
    await runController.refreshManifest();
    final current = runController.detail;
    publish(trips.run, const Loadable.failure('late'));
    expect(runController.detail, same(current));

    await tester.binding.setSurfaceSize(const Size(430, 1700));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpAndSettle();
    final visible = runController.detail.valueOrNull!;
    for (final error in const [
      ApiException(500, 'Server unavailable'),
      RateLimitException(Duration(seconds: 30)),
      ApiException(408, 'Request timed out'),
      OfflineException(),
    ]) {
      trips.failure = error;
      await today.load();
      await tester.pumpAndSettle();
      expect(find.text('Mark arrived'), findsOneWidget, reason: error.message);
      expect(find.text('End trip'), findsOneWidget, reason: error.message);
      expect(runController.detail, isA<Failure<RunDetail>>());
      expect(runController.detail.valueOrNull, same(visible));
    }

    for (final error in const [
      UnauthorizedException(),
      ApiException(403, 'Forbidden'),
      ApiException(404, 'Run unavailable'),
    ]) {
      trips.failure = error;
      await today.load();
      expect(runController.detail.valueOrNull, isNull);
      expect(today.board.valueOrNull?.headline, isNull);
      trips.failure = null;
      await today.load();
      expect(runController.detail.valueOrNull, isNotNull);
    }

    trips.run = DriverRun(
      id: trips.run.id,
      routeId: trips.run.routeId,
      routeName: trips.run.routeName,
      scheduledAt: trips.run.scheduledAt,
      status: trips.run.status,
      assignmentChangedAt: DateTime.utc(2026, 9, 13, 7),
    );
    trips.failure = const ApiException(500, 'Server unavailable');
    await today.load();
    expect(runController.detail.valueOrNull, isNull);
    expect(today.board.valueOrNull?.headline, isNull);
    trips.failure = null;
    await today.load();
    expect(runController.detail.valueOrNull, isNotNull);

    Navigator.of(runContext).push(
      MaterialPageRoute<void>(
        builder: (_) => const Scaffold(body: Text('Covered screen')),
      ),
    );
    await tester.pumpAndSettle();
    final coveredReads = trips.reads;
    await tester.pump(const Duration(minutes: 2));
    expect(
      trips.reads,
      coveredReads,
      reason: 'Covered pages must not refresh the day or manifest',
    );
    Navigator.of(runContext).pop();
    await tester.pumpAndSettle();
    trips.assigned = false;
    final previous = trips.manifests;
    await tester.pump(const Duration(seconds: 37));
    await tester.pumpAndSettle();
    expect(find.byType(RunPage), findsNothing);
    expect(
      trips.manifests,
      previous,
      reason: 'Never reload the previous trip after unassignment',
    );
    await tester.pumpWidget(const SizedBox());
  });
}
