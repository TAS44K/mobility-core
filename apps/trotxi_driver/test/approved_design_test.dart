import 'package:trotxi_driver/Presentations/Readiness/pages/device_setup_page.dart';
import 'package:intl/intl.dart';
import 'package:built_value/serializer.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter/rendering.dart' show RenderParagraph;
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:trotxi_driver/data/device_readiness.dart';
import 'package:trotxi_driver/Presentations/Readiness/pages/device_readiness_page.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/scan_page.dart';
import 'package:trotxi_driver/Presentations/Profile/pages/driver_information_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/location_connectivity_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/sign_in_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/confirm_account_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/account_linked_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/pin_setup_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/forgot_pin_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/cant_sign_in_page.dart';
import 'package:trotxi_driver/Presentations/Completion/pages/end_run_page.dart';
import 'package:trotxi_driver/Presentations/Boarding/pages/board_by_code_page.dart';
import 'package:trotxi_driver/Presentations/Completion/pages/run_summary_page.dart';
import 'package:trotxi_driver/Presentations/Onboarding/pages/first_launch_page.dart';
import 'package:trotxi_driver/Presentations/Profile/pages/profile_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/manifest_page.dart';
import 'package:trotxi_driver/Presentations/Run/pages/run_page.dart';
import 'package:trotxi_driver/Presentations/Schedule/pages/schedule_page.dart';
import 'package:trotxi_driver/Presentations/Shell/pages/driver_shell.dart';
import 'package:trotxi_driver/Presentations/Shell/widgets/driver_nav.dart';
import 'package:trotxi_driver/Presentations/Run/widgets/run_map.dart';
import 'package:trotxi_driver/Presentations/Support/pages/incident_support_page.dart';
import 'package:trotxi_driver/Presentations/Work/pages/work_requests_page.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/config/corridor_time.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_theme_controller.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/core/state/today_controller.dart';
import 'package:trotxi_driver/Presentations/Today/widgets/next_run_card.dart';
import 'package:trotxi_driver/data/config_repository.dart';
import 'package:trotxi_driver/data/driver_auth_repository.dart';
import 'package:trotxi_driver/data/position_publisher.dart';
import 'package:trotxi_driver/data/route_map_repository.dart';
import 'package:trotxi_driver/data/trips_repository.dart';
import 'package:trotxi_driver/data/work_repository.dart';
import 'package:trotxi_driver/data/incidents_repository.dart';
import 'package:trotxi_map/trotxi_map.dart';

const _driver = DriverSession(
  driverId: 'preview',
  driverCode: 'DR-B7K9',
  fullName: 'Kwame Asare',
  mustChangePin: true,
);

class _Auth implements DriverAuthRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Api implements DriverApi {
  @override
  Future<T> get<T>(
    String path,
    Serializer<T> serializer, {
    Map<String, dynamic>? query,
  }) async => throw const OfflineException();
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
  _Maps(this.fix);

  final VehicleFix? fix;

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
      MappedStop(
        id: 's1',
        name: 'Madina',
        seq: 1,
        position: LatLng(5.67, -0.17),
      ),
    ],
    source: RouteShapeSource.stops,
    runCount: 0,
  );
  @override
  Future<VehicleFix?> vehicleOn(String runId) async => fix;
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Work implements WorkRepository {
  @override
  Future<List<OpenRoute>> openRoutes() async => const [
    OpenRoute(id: 'route-preview', name: 'Circle → Madina'),
  ];
  @override
  Future<List<WorkRequest>> mine() async => [
    WorkRequest(
      id: 'request',
      kind: RequestKind.routeChange,
      routeName: 'Circle to Madina',
      status: RequestStatus.pending,
      createdAt: DateTime.utc(2026, 12, 1),
    ),
  ];
  final withdrawals = <String>[];
  @override
  Future<WorkRequest> withdraw(String id) async {
    withdrawals.add(id);
    return (await mine()).single;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Incidents implements IncidentsRepository {
  @override
  Future<List<DriverIncident>> mine() async => [];
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Readiness implements DeviceReadinessService {
  const _Readiness(this.allowed);
  final bool allowed;
  @override
  Future<DeviceReadiness> check() async => DeviceReadiness(
    camera: allowed ? PermissionStatus.granted : PermissionStatus.denied,
    location: allowed ? PermissionStatus.granted : PermissionStatus.denied,
    locationServices: allowed,
  );
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Trips implements TripsRepository {
  _Trips({bool active = false, DateTime? scheduledAt})
    : run = DriverRun(
        id: 'trip-preview',
        routeId: 'route-preview',
        routeName: 'Circle - Madina',
        vehicleRegistration: 'GT 4821-22',
        assignmentChangedAt: scheduledAt != null
            ? DateTime.now().toUtc()
            : null,
        scheduledAt: scheduledAt ?? DateTime.now().toUtc().add(Duration(minutes: active ? -12 : 51)),
        status: active ? RunStatus.active : RunStatus.scheduled,
      );
  bool empty = false;
  bool noRiders = false;
  bool failed = false;
  DriverRun run;
  int completions = 0;
  final arrivals = <int>[];

  @override
  Future<DriverRun> arriveAtStop(
    String runId,
    int seq, {
    String? editToken,
    bool correction = false,
  }) async {
    arrivals.add(seq);
    return run = DriverRun(
      id: run.id,
      routeId: run.routeId,
      routeName: run.routeName,
      scheduledAt: run.scheduledAt,
      vehicleRegistration: run.vehicleRegistration,
      status: run.status,
      currentStopSeq: seq,
    );
  }

  @override
  Future<List<DriverRun>> myRuns({
    String? date,
    String? from,
    String? to,
  }) async {
    if (failed) throw const OfflineException();
    return empty ? [] : [run, DriverRun(id: 'later', routeId: 'return', routeName: 'Madina → Circle', scheduledAt: run.scheduledAt.add(const Duration(hours: 3)), status: RunStatus.scheduled)];
  }
  @override
  Future<List<ManifestRider>> manifest(String runId) async => noRiders ? [] : [
    for (final (index, name) in [
      'Ama Mensah',
      'Kojo Asante',
      'Akosua Frimpong-Boateng',
    ].indexed)
      ManifestRider(
        reservationId: 'r$index',
        name: name,
        avatarUrl: null,
        boarded: index == 0 && run.isActive,
        direction: 'outbound',
        source: null,
        noShow: false,
      ),
  ];
  @override
  Future<List<DriverStop>> stopsFor(String routeId) async => const [
    DriverStop(seq: 0, name: 'Circle', occurrenceId: 's0'),
    DriverStop(seq: 1, name: 'Madina', occurrenceId: 's1'),
  ];
  @override
  Future<TripDetail> detail(String runId) async =>
      TripDetail(stopCount: 2, vehicleRegistration: run.vehicleRegistration);
  @override
  Future<RunSummary> summary(String runId) async => RunSummary(
    boarded: 3,
    notBoarded: 0,
    byQr: 2,
    byPin: 1,
    byPhoto: 0,
    stopCount: 2,
    startedAt: DateTime.utc(2026, 10, 12, 6, 30),
    completedAt: DateTime.utc(2026, 10, 12, 7, 15),
  );
  @override
  Future<DriverRun> complete(String runId) async {
    completions++;
    return run;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _frame(String title, Widget child) => Scaffold(
  appBar: AppBar(title: Text(title)),
  body: SafeArea(child: child),
);

Future<_Trips> _show(
  WidgetTester tester,
  String page, {
  bool dark = false,
  double scale = 1,
  Size size = const Size(390, 844),
  VehicleFix? fix,
  _Work? work,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.view.resetPhysicalSize);
  const location = MethodChannel('flutter.baseflow.com/geolocator');
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
    location,
    (call) async => call.method == 'checkPermission' ? 2 : true,
  );
  addTearDown(
    () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      location,
      null,
    ),
  );
  final serviceDay = CorridorTime.todayDate();
  final trips = _Trips(
    active: page != 'sync-failed' && page != 'today' && page != 'pre-trip' && page != 'schedule',
    scheduledAt: page == 'schedule'
        ? DateTime.utc(serviceDay.year, serviceDay.month, serviceDay.day, 6, 30)
        : null,
  );
  trips.empty = page.startsWith('empty-') && page != 'empty-manifest';
  trips.noRiders = page == 'empty-manifest';
  final run = RunController(trips: trips, run: trips.run);
  final today = TodayController(
    trips: trips,
    now: () => trips.run.scheduledAt,
  );
  final positions = PositionPublisher(client: _Api());
  await run.load();
  await today.load();
  addTearDown(run.dispose);
  addTearDown(today.dispose);
  addTearDown(positions.dispose);
  final child = switch (page) {
    'readiness' => DeviceReadinessPage(
      service: const _Readiness(true),
      onContinue: () {},
    ),
    'setup-intro' => DeviceSetupPage(onStart: () {}),
    'permissions' => DeviceReadinessPage(
      alertAccess: ({required bool request}) async => PermissionStatus.denied,
      service: const _Readiness(false),
      onContinue: () {},
    ),
    'scan' => _frame(
      'Scan',
      ScanPage(
        runId: trips.run.id,
        scannerBuilder: (_, _) =>
            const Center(child: Text('Camera preview on device')),
      ),
    ),
    'information' => _frame(
      'Driver information',
      const DriverInformationPage(showHeading: false),
    ),
    'connectivity' => LocationConnectivityPage(run: trips.run),
    'linked' => AccountLinkedPage(session: _driver, onContinue: () {}),
    'pin-setup' => PinSetupPage(
      temporaryPin: '000000',
      changePin:
          ({
            required currentPin,
            required newPin,
            required idempotencyKey,
          }) async {},
      onChanged: (_) async {},
      onUncertain: () async {},
      onSignOut: () async {},
    ),
    'forgot-pin' => const ForgotPinPage(),
    'cant-sign-in' => const CantSignInPage(),
    'end-trip' => const EndRunPage(),
    'report-incident' => ReportIncidentPage(activeRun: trips.run),
    'reports' => const MyReportsPage(),
    'route-request' => const RouteChangeRequestPage(),
    'leave-request' => const LeaveRequestPage(),
    'welcome' => DriverFirstLaunchPage(onContinue: () async {}),
    'sign-in' => SignInPage(auth: _Auth(), onSignedIn: (_) {}),
    'confirm' => ConfirmAccountPage(
      session: _driver,
      onConfirmed: () {},
      onRejected: () async {},
    ),
    'today' || 'today-active' || 'empty-trip' || 'empty-scan' || 'empty-riders' || 'empty-manifest' || 'sync-failed' || 'pre-trip' => const DriverShell(),
    'trip' => _frame('Trip', RunPage(run: trips.run)),
    'manifest' => _frame('Passengers', const ManifestPage()),
    'boarding' => BoardByCodePage(runId: trips.run.id),
    'summary' => const RunSummaryPage(),
    'profile' || 'trip-shell' => const DriverShell(),
    'driver-profile' => _frame(
      'Driver profile',
      const ProfilePage(initialSection: DriverProfileSection.identity),
    ),
    'preferences' => _frame(
      'App preferences',
      const ProfilePage(initialSection: DriverProfileSection.preferences),
    ),
    'notification-settings' => _frame(
      'Notifications',
      const ProfilePage(initialSection: DriverProfileSection.notifications),
    ),
    'device-settings' => _frame(
      'Device & permissions',
      const ProfilePage(initialSection: DriverProfileSection.device),
    ),
    'schedule' => _frame('Schedule', const SchedulePage(showHeading: false)),
    'requests' => _frame(
      'Work requests',
      const WorkRequestsPage(showHeading: false),
    ),
    'support' => _frame(
      'Help & support',
      const IncidentSupportPage(showHeading: false),
    ),
    _ => throw ArgumentError(page),
  };
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        Provider<ScheduleSelection>(create: (_) => ScheduleSelection()),
        Provider<DriverApi>.value(value: _Api()),
        Provider<TripsRepository>.value(value: trips),
        Provider<RouteMapRepository>.value(value: _Maps(fix)),
        Provider<WorkRepository>.value(value: work ?? _Work()),
        Provider<IncidentsRepository>.value(value: _Incidents()),
        ChangeNotifierProvider<RunController>.value(value: run),
        ChangeNotifierProvider<TodayController>.value(value: today),
        ChangeNotifierProvider<PositionPublisher>.value(value: positions),
        ChangeNotifierProvider(create: (_) => AppThemeController()),
        ChangeNotifierProvider(
          create: (_) => ConfigController(config: _Config()),
        ),
        ChangeNotifierProvider(
          create: (_) => SessionController(auth: _Auth())..onSignedIn(_driver),
        ),
      ],
      child: MaterialApp(
        theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(
            textScaler: TextScaler.linear(scale),
            disableAnimations: true,
          ),
          child: child!,
        ),
        home: RepaintBoundary(key: const ValueKey('preview'), child: child),
      ),
    ),
  );
  await tester.pumpAndSettle();
  if (page == 'profile' || page == 'trip-shell') {
    await tester.tap(find.text(page == 'profile' ? 'Me' : 'Trip').last);
    await tester.pumpAndSettle();
  }
  final target = {'empty-trip':'Trip','empty-scan':'Scan','empty-riders':'Riders','empty-manifest':'Riders','pre-trip':'Trip'}[page];
  if (target != null) {
    await tester.tap(find.text(target).last);
    await tester.pumpAndSettle();
  }
  if (page == 'sync-failed') {
    trips.failed = true;
    await today.load();
    await tester.pumpAndSettle();
  }
  return trips;
}

Future<void> _loadPreviewFonts() async {
  final fonts = FontLoader('Poppins');
  for (final weight in ['Regular', 'Medium', 'SemiBold', 'Bold']) {
    fonts.addFont(rootBundle.load('assets/fonts/Poppins-$weight.ttf'));
  }
  await fonts.load();
}

void main() {
  testWidgets('account choices match height at common phone widths', (t) async {
    await _loadPreviewFonts();
    await _show(t, 'confirm');
    for (final width in [390.0, 360.0, 412.0]) {
      t.view.physicalSize = Size(width, 844);
      await t.pumpAndSettle();
      final yes = t.getSize(find.byType(FilledButton));
      final no = t.getSize(find.byType(OutlinedButton));
      expect(yes.height, no.height, reason: 'width $width');
      expect(yes.height, greaterThanOrEqualTo(56));
    }
  });
  for (final dark in [true, false]) {
    testWidgets(
      'end trip labels contrast with their actual fills (dark $dark)',
      (t) async {
        await _show(t, 'end-trip', dark: dark);
        for (final label in ['ACTIVE TRIP', 'TAP']) {
          final text = find.text(label).first;
          final fg = t.widget<Text>(text).style!.color!;
          final bg = t
              .widgetList<DecoratedBox>(
                find.ancestor(of: text, matching: find.byType(DecoratedBox)),
              )
              .map((w) => w.decoration)
              .whereType<BoxDecoration>()
              .map((d) => d.color)
              .whereType<Color>()
              .first;
          final values = [fg.computeLuminance(), bg.computeLuminance()]..sort();
          expect(
            (values.last + .05) / (values.first + .05),
            greaterThanOrEqualTo(4.5),
            reason: label,
          );
        }
      },
    );
  }

  for (final platform in [TargetPlatform.android, TargetPlatform.iOS]) {
    testWidgets(
      'next stop launches maps directly and reports failure on $platform',
      (t) async {
        final calls = <Uri>[];
        const channel = MethodChannel('plugins.flutter.io/url_launcher');
        final messenger = t.binding.defaultBinaryMessenger;
        messenger.setMockMethodCallHandler(channel, (call) async {
          expect(call.method, 'launch');
          calls.add(Uri.parse((call.arguments as Map)['url'] as String));
          if (calls.length == 1) throw PlatformException(code: 'unavailable');
          return calls.length > 2 && calls.length != 4;
        });
        addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
        await _show(t, 'trip-shell');
        final button = find.widgetWithText(OutlinedButton, 'Navigate to stop');
        expect(button.hitTestable(), findsOneWidget);
        expect(t.getSize(button).height, greaterThanOrEqualTo(56));
        await t.tap(button);
        await t.pumpAndSettle();
        expect(calls.map((u) => u.scheme), [
          platform == TargetPlatform.iOS ? 'maps' : 'geo',
          'https',
        ]);
        expect(
          calls.last.host,
          platform == TargetPlatform.iOS ? 'maps.apple.com' : 'www.google.com',
        );
        final coords =
            calls.last.queryParameters[platform == TargetPlatform.iOS
                ? 'daddr'
                : 'destination']!;
        expect(coords.split(',').map(double.parse), [
          closeTo(5.57, 1e-7),
          closeTo(-0.22, 1e-7),
        ]);
        expect(
          find.textContaining('Could not open maps for Circle'),
          findsOneWidget,
        );
        // Let the error message clear the navigation button before retrying.
        await t.pump(const Duration(seconds: 5));
        await t.pumpAndSettle();
        await t.tap(button);
        await t.pumpAndSettle();
        expect(calls, hasLength(3));
        await t.pump(const Duration(seconds: 5));
        await t.pumpAndSettle();
        await t.tap(button);
        await t.pumpAndSettle();
        expect(calls, hasLength(5));
        expect(calls.last.scheme, 'https');
        expect(find.textContaining('Could not open maps'), findsNothing);
        await t.pumpWidget(const SizedBox());
      },
      variant: TargetPlatformVariant.only(platform),
    );
  }

  testWidgets(
    'skipping a stop needs consent, cancelling leaves progress alone',
    (t) async {
      final trips = await _show(t, 'trip');
      await t.scrollUntilVisible(find.text('Madina'), 200);
      await t.ensureVisible(find.text('Madina'));
      await t.pumpAndSettle();
      await t.tap(find.text('Madina'));
      await t.pumpAndSettle();
      expect(trips.arrivals, isEmpty);
      expect(find.text('Skip 1 stop?'), findsOneWidget);
      await t.tap(find.text('Cancel'));
      await t.pumpAndSettle();
      expect(trips.arrivals, isEmpty);
      final stop = t.getSemantics(
        find.bySemanticsLabel(RegExp('Stop 2, Madina, later')),
      );
      expect(stop.flagsCollection.isButton, isTrue);
      expect(find.text('NEXT'), findsOneWidget);
      expect(find.text('LATER'), findsOneWidget);
      expect(
        find.bySemanticsLabel(RegExp('Stop 1, Circle, next')),
        findsOneWidget,
      );
      await t.tap(find.text('Madina'));
      await t.pumpAndSettle();
      await t.tap(find.text('Skip and mark arrived'));
      await t.pumpAndSettle();
      expect(trips.arrivals, [1]);
      await t.tap(find.text('Circle').last);
      await t.pumpAndSettle();
      expect(find.text('Correct the last arrival?'), findsOneWidget);
      expect(trips.arrivals, [1]);
      await t.pumpWidget(const SizedBox());
    },
  );

  testWidgets('withdrawal only sends the confirmed request', (t) async {
    final work = _Work();
    await _show(t, 'requests', work: work);
    await t.ensureVisible(find.text('Withdraw'));
    await t.tap(find.text('Withdraw'));
    await t.pumpAndSettle();
    expect(work.withdrawals, isEmpty);
    await t.tap(find.text('Keep request'));
    await t.pumpAndSettle();
    expect(work.withdrawals, isEmpty);
    await t.tap(find.text('Withdraw'));
    await t.pumpAndSettle();
    await t.tap(find.text('Withdraw request'));
    await t.pumpAndSettle();
    expect(work.withdrawals, ['request']);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('optional start date can be cleared by its named control', (
    t,
  ) async {
    await _show(t, 'route-request');
    await t.tap(find.text('Circle → Madina'));
    await t.pumpAndSettle();
    await t.tap(find.text('As soon as our team can'));
    await t.pumpAndSettle();
    await t.tap(find.text('OK'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Clear start date'));
    await t.pumpAndSettle();
    expect(find.text('As soon as our team can'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets(
    'leaving Scan releases the native camera and unmounts the scanner',
    (t) async {
      final messenger = t.binding.defaultBinaryMessenger;
      const prefix = 'dev.steenbakker.mobile_scanner/scanner';
      const camera = MethodChannel('$prefix/method');
      final calls = <String>[];
      messenger.setMockMethodCallHandler(camera, (call) async {
        calls.add(call.method);
        if (call.method == 'state') return 1;
        if (call.method == 'start') {
          return {
            'textureId': 1,
            'cameraDirection': 1,
            'size': {'width': 640.0, 'height': 480.0},
          };
        }
        return null;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(camera, null));
      for (final name in ['event', 'deviceOrientation']) {
        final channel = MethodChannel('$prefix/$name');
        messenger.setMockMethodCallHandler(channel, (_) async => null);
        addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      }
      await _show(t, 'today-active');
      await t.tap(find.text('Scan').last);
      await t.pumpAndSettle();
      expect(calls, contains('start'));
      await t.tap(find.text('Riders').last);
      await t.pumpAndSettle();
      expect(find.byType(ScanPage, skipOffstage: false), findsNothing);
      expect(calls, containsAllInOrder(['start', 'stop']));
      await t.pumpWidget(const SizedBox());
    },
    variant: TargetPlatformVariant.only(TargetPlatform.iOS),
  );

  testWidgets('passenger search and scroll survive a tab switch', (t) async {
    final trips = await _show(t, 'today-active', size: const Size(390, 640));
    await t.tap(find.text('Riders').last);
    await t.pumpAndSettle();
    expect(find.text('Rider list'), findsOneWidget);
    await t.enterText(find.byType(TextField), 'a');
    await t.pumpAndSettle();
    final list = find.descendant(
      of: find.byType(ManifestPage),
      matching: find.byType(ListView),
    );
    await t.drag(list, const Offset(0, -175));
    await t.pumpAndSettle();
    double offset() => t
        .state<ScrollableState>(
          find.descendant(of: list, matching: find.byType(Scrollable)).first,
        )
        .position
        .pixels;
    final before = offset();
    expect(before, greaterThan(0));
    await t.tap(find.text('Today').last);
    await t.pumpAndSettle();
    expect(find.byType(ManifestPage, skipOffstage: false), findsNothing);
    await t.tap(find.text('Riders').last);
    await t.pumpAndSettle();
    expect(t.widget<TextField>(find.byType(TextField)).controller!.text, 'a');
    expect(offset(), closeTo(before, 1));

    // No passenger filter or scroll offset may follow a different assignment.
    final today = t.element(find.byType(ManifestPage)).read<TodayController>();
    trips.run = DriverRun(
      id: 'different-trip',
      routeId: 'another-route',
      routeName: 'Another trip',
      scheduledAt: trips.run.scheduledAt,
      status: RunStatus.active,
    );
    await today.load();
    await t.pumpAndSettle();
    expect(
      t.widget<TextField>(find.byType(TextField)).controller!.text,
      isEmpty,
    );
    expect(offset(), 0);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets(
    'schedule restores the viewed month and day after switching tabs',
    (t) async {
      await _show(t, 'profile');
      Future<void> schedule() async {
        await t.ensureVisible(find.text('Schedule'));
        await t.tap(find.text('Schedule'));
        await t.pumpAndSettle();
      }

      await schedule();
      await t.tap(find.byTooltip('Next month'));
      await t.pumpAndSettle();
      await t.tap(find.text('14'));
      await t.pumpAndSettle();
      final now = CorridorTime.todayDate();
      final selected = DateTime(now.year, now.month + 1, 14);
      final label = DateFormat('EEEE, d MMMM').format(selected).toUpperCase();
      expect(find.text(label), findsOneWidget);
      await t.pageBack();
      await t.pumpAndSettle();
      await t.tap(find.text('Today').last);
      await t.pumpAndSettle();
      await t.tap(find.text('Me').last);
      await t.pumpAndSettle();
      await schedule();
      expect(find.text(label), findsOneWidget);
      expect(
        find.text(DateFormat('MMMM yyyy').format(selected)),
        findsOneWidget,
      );
      await t.pumpWidget(const SizedBox());
    },
  );

  testWidgets('schedule describes changed dates and month controls', (t) async {
    await _show(t, 'schedule');
    expect(find.byTooltip('Previous month'), findsOneWidget);
    expect(find.byTooltip('Next month'), findsOneWidget);
    final day = t.getSemantics(
      find.bySemanticsLabel(RegExp(r', 1 trip, changed$')),
    );
    expect(day.flagsCollection.isButton, isTrue);
    expect(day.label, contains(CorridorTime.todayDate().year.toString()));
    expect(find.byIcon(Icons.change_circle_outlined), findsNWidgets(2));
    expect(find.text('Assignment changed'), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp(', 0 trips, unchanged')), findsWidgets);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('scan and manual code show the same assigned trip', (t) async {
    await _show(t, 'scan');
    void checkTrip() {
      expect(find.text('Circle - Madina'), findsOneWidget);
      expect(find.textContaining('6:30 AM'), findsOneWidget);
      expect(find.textContaining('GT 4821-22'), findsOneWidget);
      expect(find.textContaining('2 stops'), findsOneWidget);
    }

    checkTrip();
    await t.tap(find.text('Enter code instead'));
    await t.pumpAndSettle();
    checkTrip();
  });

  testWidgets('next trip shows each count once', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(
          body: NextRunCard(
            run: _Trips().run,
            headline: const RunHeadline(
              riders: 1,
              morning: 1,
              standby: 0,
              stops: 1,
            ),
            onPrimary: () {},
          ),
        ),
      ),
    );
    expect(find.text('1 rider'), findsNothing);
    expect(find.text('1 stop · 1 booked'), findsOneWidget);
  });
  const pages = ['setup-intro','empty-trip','empty-riders','empty-scan','empty-manifest','sync-failed',
    'readiness',
    'permissions',
    'scan',
    'information',
    'connectivity',
    'linked',
    'pin-setup',
    'forgot-pin',
    'cant-sign-in',
    'end-trip',
    'report-incident',
    'reports',
    'route-request',
    'leave-request',
    'welcome',
    'sign-in',
    'confirm',
    'today',
    'today-active',
    'pre-trip',
    'trip',
    'manifest',
    'boarding',
    'summary',
    'profile',
    'trip-shell',
    'driver-profile',
    'preferences',
    'notification-settings',
    'device-settings',
    'schedule',
    'requests',
    'support',
  ];
  testWidgets('active trip keeps the stop prominent and its labels readable', (
    tester,
  ) async {
    await _show(tester, 'trip-shell');
    expect(
      tester.widget<Text>(find.text('Circle').first).style!.fontSize,
      greaterThanOrEqualTo(22),
    );
    for (final label in ['NEXT STOP', 'BOARDED', '2 remaining', 'Riders']) {
      expect(
        tester.widget<Text>(find.text(label).first).style!.fontSize,
        greaterThanOrEqualTo(12),
        reason: label,
      );
    }
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets(
    'at 2x the driver can read the full Manifest label and rider count',
    (tester) async {
      await _loadPreviewFonts();
      await _show(tester, 'trip-shell', scale: 2);
      for (final label in ['Riders', '2 remaining']) {
        final text = tester.renderObject<RenderParagraph>(
          find.text(label).first,
        );
        expect(text.didExceedMaxLines, isFalse, reason: label);
        expect(text.size.height, lessThan(40), reason: label);
      }
      expect(find.text('Riders').hitTestable(), findsOneWidget);
      await tester.scrollUntilVisible(find.text('RIDERS'), 180);
      await tester.pumpAndSettle();
      expect(tester.getSize(find.text('RIDERS')).height, lessThan(50));
      expect(
        tester.getTopLeft(find.text('RIDERS')).dy,
        greaterThan(tester.getBottomLeft(find.text('SCAN RIDER')).dy),
      );
      await tester.pumpWidget(const SizedBox());
    },
  );
  for (final scale in [1.3, 1.6, 2.0]) {
    for (final page in pages) {
      for (final dark in [false, true]) {
        testWidgets(
          '$page fits narrow screen with large text, dark=$dark scale=$scale',
          (tester) async {
            await _show(
              tester,
              page,
              dark: dark,
              scale: scale,
              size: const Size(320, 700),
            );
            expect(tester.takeException(), isNull);
            for (final element in find.byType(Text).evaluate()) {
              final text = element.widget as Text;
              final size =
                  text.style?.fontSize ??
                  DefaultTextStyle.of(element).style.fontSize;
              if (size != null) {
                expect(size, greaterThanOrEqualTo(12), reason: text.data);
              }
            }
            for (final scrollable
                in find.byType(Scrollable).evaluate().toList()) {
              final state =
                  (scrollable as StatefulElement).state as ScrollableState;
              state.position.jumpTo(state.position.maxScrollExtent);
            }
            await tester.pumpAndSettle();
            expect(tester.takeException(), isNull);
            await tester.pumpWidget(const SizedBox());
          },
        );
      }
    }
  }
  testWidgets('Today continues active trip without completing it', (
    tester,
  ) async {
    final trips = await _show(tester, 'today-active');
    await tester.ensureVisible(find.text('Continue trip'));
    await tester.tap(find.text('Continue trip'));
    await tester.pumpAndSettle();
    expect(find.byType(RunPage), findsOneWidget);
    expect(trips.completions, 0);
    expect(
      tester.widget<DriverNav>(find.byType(DriverNav)).current,
      DriverTab.trip,
    );
    expect(find.byTooltip('Back'), findsNothing);
    await tester.scrollUntilVisible(find.byType(RunMap), 200);
    expect(find.text('Live route map'), findsOneWidget);
    expect(find.text('Tap to expand'), findsOneWidget);
    expect(trips.completions, 0);
    await tester.ensureVisible(find.text('RIDERS'));
    await tester.tap(find.text('RIDERS'));
    await tester.pumpAndSettle();
    expect(
      tester.widget<DriverNav>(find.byType(DriverNav)).current,
      DriverTab.manifest,
    );
    expect(find.byTooltip('Back'), findsNothing);
    expect(find.text('Search by name or stop'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'expanded map records the next stop even when GPS estimates a later stop',
    (tester) async {
      final trips = await _show(
        tester,
        'trip',
        scale: 1.6,
        size: const Size(320, 700),
        fix: VehicleFix(
          position: const LatLng(5.57, -0.22),
          recordedAt: DateTime.now(),
          etas: const [
            StopEta(
              seq: 1,
              name: 'Madina',
              distanceMeters: 400,
              etaSeconds: 180,
            ),
          ],
        ),
      );
      await tester.scrollUntilVisible(find.text('Tap to expand'), 180);
      await tester.ensureVisible(find.text('Tap to expand'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, 'Tap to expand'));
      await tester.pumpAndSettle();

      expect(tester.widget<RunMap>(find.byType(RunMap)).interactive, isTrue);
      expect(find.text('Circle'), findsOneWidget);
      expect(find.text('400 m · ~3 min'), findsNothing);
      expect(trips.arrivals, isEmpty);
      await tester.tap(find.text('Mark arrived'));
      await tester.pumpAndSettle();
      expect(trips.arrivals, [0]);
      expect(find.text('Madina'), findsOneWidget);
      expect(find.text('400 m · ~3 min'), findsOneWidget);
      await tester.tap(find.text('Mark arrived'));
      await tester.pumpAndSettle();
      expect(trips.arrivals, [0, 1]);
      expect(find.text('All stops reported.'), findsOneWidget);
      expect(find.text('Mark arrived'), findsNothing);
      expect(trips.completions, 0);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'schedule assignment opens pre-trip review and returns to the agenda',
    (tester) async {
      await _show(tester, 'schedule');
      await tester.ensureVisible(find.text('Circle - Madina'));
      await tester.tap(find.text('Circle - Madina'));
      await tester.pumpAndSettle();
      expect(find.byType(RunPage), findsOneWidget);
      expect(find.text('Start trip'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(SchedulePage), findsOneWidget);
      expect(find.text('Circle - Madina'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  const output = String.fromEnvironment('DESIGN_OUTPUT');
  for (final dark in [false, true]) {
    testWidgets('selected two-digit calendar date at 2x text, dark=$dark', (
      tester,
    ) async {
      if (output.isNotEmpty) {
        await _loadPreviewFonts();
        await (FontLoader(
          'MaterialIcons',
        )..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'))).load();
      }
      await _show(
        tester,
        'schedule',
        dark: dark,
        scale: 2,
        size: const Size(320, 700),
      );
      await tester.ensureVisible(find.text('28'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('28'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(
        tester.widget<Text>(find.text('28')).style?.color,
        dark ? AppColors.dark.onAction : AppColors.light.onAction,
      );
      if (output.isNotEmpty) {
        await expectLater(
          find.byKey(const ValueKey('preview')),
          matchesGoldenFile(
            '$output/calendar-large-${dark ? 'dark' : 'light'}.png',
          ),
        );
      }
      await tester.pumpWidget(const SizedBox());
    });
  }
  if (output.isNotEmpty) {
    for (final dark in [false, true]) {
      for (final page in pages) {
        testWidgets('render $page dark=$dark', (tester) async {
          await _loadPreviewFonts();
          await (FontLoader('MaterialIcons')
                ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf')))
              .load();
          await _show(tester, page, dark: dark);
          expect(tester.takeException(), isNull);
          await expectLater(
            find.byKey(const ValueKey('preview')),
            matchesGoldenFile('$output/$page-${dark ? 'dark' : 'light'}.png'),
          );
          await tester.pumpWidget(const SizedBox());
        });
      }
    }
  }
}
