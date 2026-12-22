import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_map/trotxi_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:dio/dio.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/auth_gate.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/data/driver_auth_repository.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/main.dart';
import 'support/replacement_client.dart';

void main() {
  late DriverApi client;

  Future<void> pumpApp(WidgetTester tester) async {
    FlutterSecureStorage.setMockInitialValues({
      'driver_first_launch_completed_v1': '1',
    });
    // The real serialized session queue and Dio futures live in the same
    // asynchronous zone. Native keystore behavior is not claimed by this test.
    await tester.runAsync(() async {
      client = replacementClient(
        dio: Dio()
          ..interceptors.add(
            InterceptorsWrapper(
              onRequest: (o, h) => h.reject(
                DioException(
                  requestOptions: o,
                  type: DioExceptionType.connectionError,
                ),
              ),
            ),
          ),
      );
      await tester.pumpWidget(TrotxiDriverApp(client: client));
      await Future<void>.delayed(const Duration(milliseconds: 20));
    });
    await tester.pumpAndSettle();
  }

  testWidgets(
    'upgrade admission replaces the navigator and cannot be dismissed with Back',
    (tester) async {
      await pumpApp(tester);
      client.upgradeRequired.value = true;
      await tester.pump();
      expect(find.text('Update required'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pump();
      expect(find.text('Update required'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'real app composition prepares bundled maps even when every API request fails',
    (tester) async {
      final directory = (await tester.runAsync(
        () => Directory.systemTemp.createTemp('trotxi-root-map-'),
      ))!;
      const channel = MethodChannel('plugins.flutter.io/path_provider');
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        channel,
        (call) async => call.method == 'getApplicationSupportDirectory'
            ? directory.path
            : null,
      );
      addTearDown(() async {
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          channel,
          null,
        );
        await directory.delete(recursive: true);
      });
      await pumpApp(tester);
      final controller = tester
          .element(find.byType(AuthGate))
          .read<ConfigController>();
      await tester.runAsync(() async {
        bool ready() =>
            controller
                .mapStyleFor([const LatLng(5.67, -.16)])
                .lightUrl
                ?.startsWith('{') ==
            true;
        if (ready()) return;
        final prepared = Completer<void>();
        void changed() {
          if (ready() && !prepared.isCompleted) prepared.complete();
        }

        controller.addListener(changed);
        try {
          await prepared.future.timeout(const Duration(seconds: 5));
        } finally {
          controller.removeListener(changed);
        }
      });
      await tester.pump();
      expect(
        controller.mapStyleFor([const LatLng(5.67, -.16)]).lightUrl,
        startsWith('{'),
      );
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('App renders without crashing', (tester) async {
    await pumpApp(tester);
    expect(find.byType(MaterialApp), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'a session clear removes pushed routes from the previous driver',
    (tester) async {
      await pumpApp(tester);
      final context = tester.element(find.byType(AuthGate));
      context.read<SessionController>().onSignedIn(
        const DriverSession(
          driverId: 'driver-old',
          fullName: 'Old driver',
          mustChangePin: false,
        ),
      );
      await tester.pump();
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) =>
              const Scaffold(body: Text('Previous driver manifest')),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Previous driver manifest'), findsOneWidget);
      await tester.runAsync(client.store.clearTokens);
      await tester.pumpAndSettle();
      expect(find.text('Previous driver manifest'), findsNothing);
      expect(context.read<SessionController>().stage, SessionStage.signedOut);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets('Material3 theme follows live device appearance', (tester) async {
    final platform = tester.platformDispatcher;
    addTearDown(platform.clearPlatformBrightnessTestValue);
    platform.platformBrightnessTestValue = Brightness.dark;
    await pumpApp(tester);
    final context = tester.element(find.byType(AuthGate));
    expect(Theme.of(context).useMaterial3, isTrue);
    expect(Theme.of(context).brightness, Brightness.dark);

    platform.platformBrightnessTestValue = Brightness.light;
    await tester.pumpAndSettle();
    expect(Theme.of(context).brightness, Brightness.light);
    await tester.pumpWidget(const SizedBox());
  });
}
