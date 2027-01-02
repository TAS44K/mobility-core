import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/auth_gate.dart';
import 'package:trotxi_driver/Presentations/Readiness/pages/device_readiness_page.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/data/config_repository.dart';
import 'package:trotxi_driver/data/device_readiness.dart';
import 'package:trotxi_driver/data/driver_auth_repository.dart';
import 'package:trotxi_driver/data/first_launch_store.dart';

class _Auth implements DriverAuthRepository {
  _Auth(this.operatorIssued);
  final bool operatorIssued;
  int signInCalls = 0;
  int pinChangeCalls = 0;
  String? lastPin;
  String? lastCode;

  @override
  Future<bool> hasStoredSession() async => false;

  @override
  Future<DriverSession> signIn({
    required String driverCode,
    required String pin,
    required bool rememberDevice,
  }) async {
    signInCalls++;
    lastPin = pin;
    lastCode = driverCode;
    return DriverSession(
      driverId: 'test-driver',
      fullName: 'TEST Driver',
      mustChangePin: operatorIssued && pinChangeCalls == 0,
      accountId: 'test-account',
      driverCode: driverCode,
      rememberDevice: rememberDevice,
    );
  }

  @override
  Future<DriverSession> signInWithNewPin(DriverSession previous, String pin) =>
      signIn(
        driverCode: previous.driverCode!,
        pin: pin,
        rememberDevice: previous.rememberDevice,
      );

  @override
  Future<void> changePin({
    required String idempotencyKey,
    required String currentPin,
    required String newPin,
  }) async {
    pinChangeCalls++;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FirstLaunch implements FirstLaunchStore {
  _FirstLaunch({this.completed = true});

  bool completed;

  @override
  Future<bool> hasCompleted() async => completed;

  @override
  Future<void> complete() async => completed = true;
}

class _Readiness implements DeviceReadinessService {
  _Readiness({this.location = PermissionStatus.denied});

  final PermissionStatus location;

  @override
  Future<DeviceReadiness> check() async => DeviceReadiness(
    camera: PermissionStatus.denied,
    location: location,
    locationServices: true,
  );

  @override
  Future<void> request(DevicePermission permission) async {}

  @override
  Future<bool> openAppSettings() async => true;

  @override
  Future<bool> openLocationSettings() async => true;
}

class _Config implements ConfigRepository {
  @override
  Future<AppConfig> load() async => AppConfig.empty;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<void> _pump(
  WidgetTester tester,
  _Auth auth, {
  PermissionStatus location = PermissionStatus.denied,
}) async {
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        Provider<DriverAuthRepository>.value(value: auth),
        ChangeNotifierProvider(create: (_) => SessionController(auth: auth)),
        ChangeNotifierProvider(
          create: (_) => ConfigController(config: _Config()),
        ),
      ],
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        home: AuthGate(
          firstLaunchStore: _FirstLaunch(),
          readinessService: _Readiness(location: location),
          splashDuration: Duration.zero,
          home: (_) => const Scaffold(body: Text('Today test destination')),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'a driver whose location is already allowed goes from Account linked straight to Today',
    (tester) async {
      final auth = _Auth(false);
      await _pump(tester, auth, location: PermissionStatus.granted);
      await tester.enterText(find.byType(TextField).first, 'DR-TEST');
      await tester.enterText(find.byType(TextField).last, '482913');
      await tester.pump();
      await tester.ensureVisible(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Yes, link account'));
      await tester.pumpAndSettle();
      expect(find.text('Account linked'), findsOneWidget);
      // Nothing to set up, so the screen does not preview a setup step.
      expect(find.text('NEXT: DEVICE SETUP'), findsNothing);
      await tester.ensureVisible(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.byType(DeviceReadinessPage), findsNothing);
      expect(find.text('Today test destination'), findsOneWidget);
    },
  );

  for (final operatorIssued in [true, false]) {
    testWidgets(
      'sign-in reaches Today, through PIN setup only when operations issued the PIN, operator-issued=$operatorIssued',
      (tester) async {
        final auth = _Auth(operatorIssued);
        await _pump(
          tester,
          auth,
          location: operatorIssued ? PermissionStatus.granted : PermissionStatus.denied,
        );
        expect(find.text('Today test destination'), findsNothing);
        if (operatorIssued) {
          await tester.ensureVisible(find.text('Remember this device'));
          await tester.tap(find.text('Remember this device'));
          await tester.pumpAndSettle();
        }
        await tester.enterText(find.byType(TextField).first, 'DR-TEST');
        await tester.enterText(find.byType(TextField).last, '482913');
        await tester.pump();
        final submit = find.widgetWithText(FilledButton, 'Sign in');
        await tester.ensureVisible(submit);
        await tester.pumpAndSettle();
        await tester.tap(submit);
        await tester.pumpAndSettle();
        expect(auth.signInCalls, 1);
        expect(find.text('Confirm your account'), findsOneWidget);
        expect(find.text('Today test destination'), findsNothing);
        await tester.tap(find.text('Yes, link account'));
        await tester.pumpAndSettle();
        expect(find.text('Choose your PIN'), findsNothing);
        expect(find.text('Account linked'), findsOneWidget);
        await tester.scrollUntilVisible(
          find.text('Continue'),
          300,
          scrollable: find.byType(Scrollable).last,
        );
        await tester.ensureVisible(find.text('Continue'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Continue'));
        await tester.pumpAndSettle();
        if (operatorIssued) {
          // A temporary PIN goes to setup; the server refuses work until then.
          expect(find.text('Choose your PIN'), findsOneWidget);
          expect(find.text('Today test destination'), findsNothing);
          expect(find.text('DR-TEST'), findsOneWidget);
          await tester.enterText(
            find.byKey(const ValueKey('pin-field:New PIN')),
            '483920',
          );
          await tester.enterText(
            find.byKey(const ValueKey('pin-field:Confirm new PIN')),
            '483920',
          );
          await tester.ensureVisible(find.text('Save PIN'));
          await tester.pumpAndSettle();
          await tester.tap(find.text('Save PIN'));
          await tester.pumpAndSettle();
          expect(
            tester.testTextInput.log.where(
              (call) =>
                  call.method == 'TextInput.finishAutofillContext' &&
                  call.arguments == true,
            ),
            hasLength(1),
          );
          expect(auth.pinChangeCalls, 1);
          expect(auth.signInCalls, 2);
          expect(auth.lastCode, 'DR-TEST');
          expect(auth.lastPin, '483920');
          expect(find.text('Confirm your account'), findsNothing);
        }
        if (operatorIssued) {
          expect(find.text('Account linked'), findsNothing);
          expect(find.text('Set up this device'), findsOneWidget);
          expect(find.text('Today test destination'), findsNothing);
          await tester.ensureVisible(find.text('Start setup'));
          await tester.pumpAndSettle();
          await tester.tap(find.text('Start setup'));
          await tester.pumpAndSettle();
        }
        expect(find.byType(DeviceReadinessPage), findsOneWidget);
        expect(find.text('Camera (optional)'), findsOneWidget);
        expect(find.text('Notifications (recommended)'), findsOneWidget);
        await tester.scrollUntilVisible(
          find.text('Continue to today'),
          300,
          scrollable: find.byType(Scrollable).last,
        );
        await tester.ensureVisible(find.text('Continue to today'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Continue to today'));
        await tester.pumpAndSettle();
        expect(find.text('Today test destination'), findsOneWidget);
        expect(find.text('Choose your PIN'), findsNothing);
        expect(auth.pinChangeCalls, operatorIssued ? 1 : 0);
      },
    );
  }

  testWidgets('operator recovery remains reachable and returns to sign-in', (
    tester,
  ) async {
    final auth = _Auth(true);
    await _pump(tester, auth);
    await tester.scrollUntilVisible(
      find.text("Can't sign in?"),
      300,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text("Can't sign in?"));
    await tester.pumpAndSettle();
    expect(find.text('Ask our team for a new PIN'), findsOneWidget);
    expect(find.text('Choose your PIN'), findsNothing);
    await tester.scrollUntilVisible(
      find.text('Back to sign in'),
      300,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Back to sign in'));
    await tester.pumpAndSettle();
    expect(find.byType(TextField), findsNWidgets(2));
    expect(auth.signInCalls, 0);
    expect(auth.pinChangeCalls, 0);
  });

  testWidgets('first install shows splash and welcome once before sign-in', (
    tester,
  ) async {
    final auth = _Auth(false);
    final firstLaunch = _FirstLaunch(completed: false);
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<DriverAuthRepository>.value(value: auth),
          ChangeNotifierProvider(create: (_) => SessionController(auth: auth)),
          ChangeNotifierProvider(
            create: (_) => ConfigController(config: _Config()),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: AuthGate(
            firstLaunchStore: firstLaunch,
            splashDuration: Duration.zero,
            home: (_) => const Text('Today test destination'),
          ),
        ),
      ),
    );
    // The welcome card idles on a loop, so it never settles; pump past the
    // van's drive-in instead.
    await tester.pump();
    await tester.pump(const Duration(seconds: 3));
    expect(find.text('Ready for the road.'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);

    await tester.scrollUntilVisible(
      find.text('Continue'),
      300,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.ensureVisible(find.text('Continue'));
    await tester.pump(const Duration(milliseconds: 500));
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();

    expect(firstLaunch.completed, isTrue);
    expect(find.byType(TextField), findsNWidgets(2));
  });
}
