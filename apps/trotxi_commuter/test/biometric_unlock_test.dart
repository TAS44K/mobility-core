import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/biometric_unlock.dart';
import 'package:trotxi_client/scoped_token_store.dart';

import 'replacement_fixture.dart';

class _SettingsReadFailureStorage extends MemoryStorage {
  bool failSettingsRead = true;

  @override
  Future<String?> read(String key) async {
    if (failSettingsRead && key.endsWith('.biometric-unlock')) {
      throw StateError('Secure storage is temporarily unavailable');
    }
    return super.read(key);
  }
}

void main() {
  const privateContent = 'Private itinerary';
  const scope = 'test';
  ScopedTokenStore storeFor(MemoryStorage storage, String app) =>
      ScopedTokenStore(
        scope: SessionScope(
          baseUrl: 'https://example.test',
          app: app,
          realm: scope,
        ),
        storage: storage,
      );

  const privacy = MethodChannel('trotxi/session_privacy');
  late Duration elapsed;
  late int deviceVersion;
  late Future<int> Function() readVersion;
  late bool splitScreen;

  Widget app(ScopedTokenStore store, Future<bool> Function() authenticate) =>
      MaterialApp(
        home: BiometricUnlockGate(
          store: store,
          signedIn: true,
          onSignOut: () async {},
          authenticate: authenticate,
          elapsed: () => elapsed,
          child: const Scaffold(
            body: Column(
              children: [Text(privateContent), BiometricUnlockSetting()],
            ),
          ),
        ),
      );

  setUp(() {
    elapsed = Duration.zero;
    deviceVersion = 0;
    readVersion = () async => deviceVersion;
    splitScreen = false;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(privacy, (call) async {
          if (call.method == 'inSplitScreen') return splitScreen;
          expect(call.method, 'lockVersion');
          return readVersion();
        });
    TestWidgetsFlutterBinding.ensureInitialized()
        .handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  });

  for (final application in ['commuter', 'driver']) {
    testWidgets(
      '$application: notification shade and a brief app switch keep the session unlocked',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        await tester.pumpWidget(app(current, () async => ++prompts == 1));
        await tester.pumpAndSettle();
        expect(prompts, 1);

        final lifecycle = tester.binding.handleAppLifecycleStateChanged;
        lifecycle(AppLifecycleState.inactive);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsNothing);
        elapsed += const Duration(minutes: 2);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
        expect(prompts, 1);

        lifecycle(AppLifecycleState.inactive);
        lifecycle(AppLifecycleState.hidden);
        lifecycle(AppLifecycleState.paused);
        elapsed += const Duration(milliseconds: 200);
        await tester.pump(const Duration(milliseconds: 200));
        lifecycle(AppLifecycleState.hidden);
        lifecycle(AppLifecycleState.inactive);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsOneWidget);
      },
    );

    testWidgets(
      '$application: split screen keeps the trip on show until the app is left',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        await tester.pumpWidget(app(current, () async => ++prompts == 1));
        await tester.pumpAndSettle();
        final lifecycle = tester.binding.handleAppLifecycleStateChanged;
        splitScreen = true;

        // Touching Maps takes the focus but leaves Trotxi on the screen.
        lifecycle(AppLifecycleState.inactive);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
        elapsed += const Duration(minutes: 5);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
        expect(prompts, 1);

        // Leaving both apps still hides the trip and asks for an unlock.
        lifecycle(AppLifecycleState.inactive);
        await tester.pump();
        lifecycle(AppLifecycleState.hidden);
        lifecycle(AppLifecycleState.paused);
        elapsed += const Duration(minutes: 1);
        lifecycle(AppLifecycleState.hidden);
        lifecycle(AppLifecycleState.inactive);
        await tester.pump();
        expect(find.text(privateContent), findsNothing);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsNothing);
        expect(find.text('Unlock Trotxi'), findsOneWidget);
        expect(prompts, 2);
      },
    );

    testWidgets(
      '$application: a slow split-screen answer never covers a resumed app',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        await tester.pumpWidget(app(current, () async => true));
        await tester.pumpAndSettle();
        final answer = Completer<bool>();
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(
              privacy,
              (call) => call.method == 'inSplitScreen'
                  ? answer.future
                  : readVersion(),
            );
        final lifecycle = tester.binding.handleAppLifecycleStateChanged;
        lifecycle(AppLifecycleState.inactive);
        await tester.pump();
        lifecycle(AppLifecycleState.resumed);
        answer.complete(false);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
      },
    );

    testWidgets(
      '$application: 59.999 seconds is allowed, 60 seconds requires one unlock',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        await tester.pumpWidget(app(current, () async => ++prompts == 1));
        await tester.pumpAndSettle();
        final lifecycle = tester.binding.handleAppLifecycleStateChanged;
        lifecycle(AppLifecycleState.paused);
        elapsed += const Duration(milliseconds: 59999);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsOneWidget);

        lifecycle(AppLifecycleState.paused);
        elapsed += const Duration(seconds: 50);
        lifecycle(AppLifecycleState.paused);
        elapsed += const Duration(seconds: 10);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(prompts, 2);
        expect(find.text(privateContent), findsNothing);
        expect(find.text('Unlock Trotxi'), findsOneWidget);
      },
    );

    testWidgets(
      '$application: locking the phone overrides a brief absence just once',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        await tester.pumpWidget(
          app(current, () async {
            prompts++;
            return true;
          }),
        );
        await tester.pumpAndSettle();
        final lifecycle = tester.binding.handleAppLifecycleStateChanged;
        lifecycle(AppLifecycleState.paused);
        elapsed += const Duration(seconds: 1);
        deviceVersion++;
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(prompts, 2);
        expect(find.text(privateContent), findsOneWidget);
        lifecycle(AppLifecycleState.inactive);
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(prompts, 2);
      },
    );

    testWidgets(
      '$application: a late check never reveals content after another interruption',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        await tester.pumpWidget(app(current, () async => ++prompts == 1));
        await tester.pumpAndSettle();
        final lifecycle = tester.binding.handleAppLifecycleStateChanged;
        final first = Completer<int>();
        readVersion = () => first.future;
        lifecycle(AppLifecycleState.inactive);
        await tester.pumpAndSettle();
        lifecycle(AppLifecycleState.resumed);
        await tester.pump();
        expect(find.text(privateContent), findsNothing);
        lifecycle(AppLifecycleState.paused);
        first.complete(0);
        await tester.pump();
        readVersion = () async => 1;
        lifecycle(AppLifecycleState.resumed);
        await tester.pumpAndSettle();
        expect(prompts, 2);
        expect(find.text(privateContent), findsNothing);
      },
    );

    testWidgets('$application: unavailable device state fails closed', (
      tester,
    ) async {
      final storage = MemoryStorage();
      final current = storeFor(storage, application);
      await storage.write(
        '${current.scope.storageKey}.biometric-unlock',
        'enabled',
      );
      var prompts = 0;
      await tester.pumpWidget(app(current, () async => ++prompts == 1));
      await tester.pumpAndSettle();
      readVersion = () async => throw PlatformException(code: 'unavailable');
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(prompts, 2);
      expect(find.text(privateContent), findsNothing);
    });

    testWidgets(
      '$application: an unlock result from before a pause is discarded',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        final result = Completer<bool>();
        await tester.pumpWidget(app(current, () => result.future));
        await tester.pumpAndSettle();
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        result.complete(true);
        await tester.pump();
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsNothing);
        expect(find.text('Use biometrics'), findsOneWidget);
      },
    );

    testWidgets(
      '$application: retries settings after a storage failure without bypassing biometrics',
      (tester) async {
        final storage = _SettingsReadFailureStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        var accepted = false;
        await tester.pumpWidget(
          app(current, () async {
            prompts++;
            return accepted;
          }),
        );
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsNothing);
        expect(
          find.text('Could not read your device unlock settings.'),
          findsOneWidget,
        );

        await tester.tap(find.text('Retry unlock settings'));
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsNothing);
        expect(find.text('Retry unlock settings'), findsOneWidget);

        storage.failSettingsRead = false;
        await tester.tap(find.text('Retry unlock settings'));
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsNothing);
        expect(
          find.text('Could not unlock. Try again or sign in.'),
          findsOneWidget,
        );

        accepted = true;
        await tester.tap(find.text('Use biometrics'));
        await tester.pumpAndSettle();
        expect(prompts, 2);
        expect(find.text(privateContent), findsOneWidget);
      },
    );

    testWidgets(
      '$application: settings retry respects a previously disabled biometric preference',
      (tester) async {
        final storage = _SettingsReadFailureStorage();
        var prompts = 0;
        await tester.pumpWidget(
          app(storeFor(storage, application), () async {
            prompts++;
            return true;
          }),
        );
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsNothing);
        expect(prompts, 0);

        storage.failSettingsRead = false;
        await tester.tap(find.text('Retry unlock settings'));
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsOneWidget);
        expect(tester.widget<Switch>(find.byType(Switch)).value, isFalse);
      },
    );

    testWidgets(
      '$application: optional biometrics automatically protect restart and resume',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await current.saveTokens(
          accessToken: 'access',
          refreshToken: 'refresh',
        );
        var accepted = false;
        var prompts = 0;
        Future<bool> authenticate() async {
          prompts++;
          return accepted;
        }

        await tester.pumpWidget(app(current, authenticate));
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
        expect(prompts, 0);

        await tester.tap(find.byType(Switch));
        await tester.pumpAndSettle();
        expect(tester.widget<Switch>(find.byType(Switch)).value, isFalse);

        accepted = true;
        await tester.tap(find.byType(Switch));
        await tester.pumpAndSettle();
        expect(tester.widget<Switch>(find.byType(Switch)).value, isTrue);

        final restored = storeFor(storage, application);
        accepted = false;
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pumpWidget(app(restored, authenticate));
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsNothing);
        expect(find.text('Unlock Trotxi'), findsOneWidget);
        expect(prompts, 3);

        accepted = false;
        await tester.tap(find.text('Use biometrics'));
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsNothing);
        expect(
          find.text('Could not unlock. Try again or sign in.'),
          findsOneWidget,
        );

        accepted = true;
        await tester.tap(find.text('Use biometrics'));
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);

        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        elapsed += const Duration(minutes: 1);
        await tester.pump();
        expect(prompts, 5);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
        expect(prompts, 6);
      },
    );

    testWidgets(
      '$application: keeps content hidden during automatic authentication without overlapping prompts',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        final result = Completer<bool>();
        var prompts = 0;
        await tester.pumpWidget(
          app(current, () {
            prompts++;
            return result.future;
          }),
        );
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsNothing);

        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsNothing);

        result.complete(true);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
        expect(prompts, 1);
      },
    );

    testWidgets(
      '$application: waits for the foreground before automatically authenticating',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        await tester.pumpWidget(
          app(current, () async {
            prompts++;
            return true;
          }),
        );
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsNothing);

        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsOneWidget);
      },
    );

    testWidgets(
      '$application: cancellation or failure stays locked until retry or a new background cycle',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        var prompts = 0;
        var accepted = false;
        Future<bool> authenticate() async {
          prompts++;
          if (prompts == 2) {
            throw StateError('Device authentication unavailable');
          }
          return accepted;
        }

        await tester.pumpWidget(app(current, authenticate));
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsNothing);

        // Closing the OS dialog emits resumed, but must not open it again.
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        await tester.pumpWidget(app(current, authenticate));
        await tester.pumpAndSettle();
        expect(prompts, 1);

        await tester.tap(find.text('Use biometrics'));
        await tester.pumpAndSettle();
        expect(prompts, 2);
        expect(find.text(privateContent), findsNothing);
        expect(
          find.text('Could not unlock. Try again or sign in.'),
          findsOneWidget,
        );

        // A separate visit to the app gets one fresh automatic attempt.
        accepted = true;
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        await tester.pump();
        expect(prompts, 2);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(prompts, 3);
        expect(find.text(privateContent), findsOneWidget);
      },
    );

    testWidgets(
      '$application: disabled biometrics never prompt on restart or resume',
      (tester) async {
        var prompts = 0;
        await tester.pumpWidget(
          app(storeFor(MemoryStorage(), application), () async {
            prompts++;
            return true;
          }),
        );
        await tester.pumpAndSettle();
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsOneWidget);
      },
    );

    testWidgets(
      '$application: fresh credential sign-in only prompts after a long absence',
      (tester) async {
        final storage = MemoryStorage();
        final current = storeFor(storage, application);
        await current.saveTokens(
          accessToken: 'access',
          refreshToken: 'refresh',
        );
        await storage.write(
          '${current.scope.storageKey}.biometric-unlock',
          'enabled',
        );
        deviceVersion = 3;
        var prompts = 0;
        final result = Completer<bool>();
        await tester.pumpWidget(
          app(current, () async {
            prompts++;
            return result.future;
          }),
        );
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsOneWidget);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(prompts, 0);
        expect(find.text(privateContent), findsOneWidget);
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        elapsed += const Duration(minutes: 2);
        await tester.pump();
        expect(prompts, 0);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(prompts, 1);
        expect(find.text(privateContent), findsNothing);
        result.complete(true);
        await tester.pumpAndSettle();
        expect(find.text(privateContent), findsOneWidget);
      },
    );
  }
}
