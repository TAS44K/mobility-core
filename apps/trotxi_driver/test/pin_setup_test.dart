// Temporary-PIN setup and "Forgot PIN?" (driver email onboarding).

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/forgot_pin_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/pin_setup_page.dart';
import 'package:trotxi_driver/Presentations/Auth/pages/sign_in_page.dart';
import 'package:trotxi_driver/core/api/driver_api.dart';
import 'package:trotxi_driver/core/config/theme/app_theme.dart';
import 'package:trotxi_driver/core/state/config_controller.dart';
import 'package:trotxi_driver/core/state/session_controller.dart';
import 'package:trotxi_driver/data/config_repository.dart';
import 'package:trotxi_driver/data/driver_auth_repository.dart';

const _temporary = DriverSession(
  driverId: 'driver-1',
  accountId: 'account-1',
  fullName: 'Ama Mensah',
  mustChangePin: true,
  driverCode: 'DR-7K9Q',
);

const _private = DriverSession(
  driverId: 'driver-1',
  accountId: 'account-1',
  fullName: 'Ama Mensah',
  mustChangePin: false,
  driverCode: 'DR-7K9Q',
);

class _Auth implements DriverAuthRepository {
  _Auth({this.restored});
  DriverSession? restored;
  int signOutCalls = 0;
  int newPinSignIns = 0;
  Future<DriverSession> Function()? resume;

  @override
  Future<DriverSession> signInWithNewPin(
    DriverSession previous,
    String pin,
  ) async {
    newPinSignIns++;
    return resume == null ? _private : await resume!();
  }

  final changes = <({String current, String next, String key})>[];
  final List<Object> failures = [];

  @override
  Future<bool> hasStoredSession() async => restored != null;

  @override
  Future<DriverSession?> currentDriver() async => restored;

  @override
  Future<DriverSession> signIn({
    required String driverCode,
    required String pin,
    required bool rememberDevice,
  }) async => _temporary;

  @override
  Future<void> changePin({
    required String currentPin,
    required String newPin,
    required String idempotencyKey,
  }) async {
    changes.add((current: currentPin, next: newPin, key: idempotencyKey));
    if (failures.isNotEmpty) throw failures.removeAt(0);
  }

  @override
  Future<void> signOut() async => signOutCalls++;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Config implements ConfigRepository {
  @override
  Future<AppConfig> load() async => AppConfig.empty;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<void> _setup(
  WidgetTester tester,
  _Auth auth, {
  String? temporaryPin = '481205',
  String? saveForDriverCode,
  Future<void> Function(String)? onChanged,
  Future<void> Function()? onUncertain,
}) {
  // The phone size the frames are drawn at, so the actions at the foot of the
  // screen are where a driver sees them.
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  return tester.pumpWidget(
    MaterialApp(
      theme: AppTheme.lightTheme,
      home: PinSetupPage(
        temporaryPin: temporaryPin,
        saveForDriverCode: saveForDriverCode,
        changePin: auth.changePin,
        onChanged: onChanged ?? (_) async {},
        onUncertain: onUncertain ?? () async {},
        onSignOut: () async {},
      ),
    ),
  );
}

Future<void> _type(WidgetTester tester, String label, String value) async {
  await tester.enterText(find.byKey(ValueKey('pin-field:$label')), value);
  await tester.pump();
}

void main() {
  test('weak PINs are refused locally with the server\'s own rule', () {
    expect(pinProblem('12345'), isNotNull);
    expect(pinProblem('777777'), contains('repeated'));
    expect(pinProblem('123456'), contains('run'));
    expect(pinProblem('654321'), contains('run'));
    expect(pinProblem('483920'), isNull);
  });

  group('session stages', () {
    test(
      'a confirmed driver continues on the fresh session after saving',
      () async {
        final auth = _Auth();
        final session = SessionController(auth: auth);
        session.holdTemporaryPin('481205');
        session.onSignedIn(_temporary);
        expect(session.stage, SessionStage.confirming);
        session.confirm();
        expect(session.stage, SessionStage.linked);
        session.completeLinking();
        expect(session.stage, SessionStage.pinSetup);
        expect(session.temporaryPin, '481205');

        await session.onPinChanged('483920');
        expect(auth.newPinSignIns, 1);
        expect(auth.signOutCalls, 0);
        expect(session.session, same(_private));
        expect(session.stage, SessionStage.deviceSetup);
        expect(session.temporaryPin, isNull);
        expect(session.notice, isNull);
      },
    );

    test(
      'a revoked session cannot return when automatic sign-in finishes',
      () async {
        final reply = Completer<DriverSession>();
        final auth = _Auth()..resume = () => reply.future;
        final session = SessionController(auth: auth)
          ..onSignedIn(_temporary)
          ..confirm()
          ..completeLinking();
        final pending = session.onPinChanged('483920');
        session.onSessionRevoked();
        reply.complete(_private);
        await pending;
        expect(session.stage, SessionStage.signedOut);
        expect(session.session, isNull);
      },
    );

    testWidgets('failed automatic sign-in never retries a saved PIN', (
      tester,
    ) async {
      final auth = _Auth()..resume = () async => throw const OfflineException();
      final session = SessionController(auth: auth)
        ..holdTemporaryPin('481205')
        ..onSignedIn(_temporary)
        ..confirm()
        ..completeLinking();
      await _setup(tester, auth, onChanged: session.onPinChanged);
      await _type(tester, 'New PIN', '483920');
      await _type(tester, 'Confirm new PIN', '483920');
      await tester.tap(find.text('Save PIN'));
      await tester.pump();
      expect(auth.changes, hasLength(1));
      expect(auth.newPinSignIns, 1);
      expect(auth.signOutCalls, 1);
      expect(session.stage, SessionStage.signedOut);
      expect(session.temporaryPin, isNull);
      expect(session.notice, contains('new PIN was saved'));
      expect(find.text('Retry saving this PIN'), findsNothing);
    });

    test('a restored temporary-PIN session cannot skip setup', () async {
      final session = SessionController(auth: _Auth(restored: _temporary));
      await session.restore();
      expect(session.temporaryPin, isNull);
      expect(session.stage, SessionStage.confirming);
      session.confirm();
      expect(session.stage, SessionStage.linked);
      session.completeLinking();
      expect(session.stage, SessionStage.pinSetup);
      await session.onPinChanged('483920');
      expect(session.stage, SessionStage.deviceSetup);
      session.startDeviceSetup();
      expect(session.stage, SessionStage.readiness);
    });
  });

  group('PIN setup screen', () {
    testWidgets('offers only the permanent PIN after a confirmed change', (
      tester,
    ) async {
      final auth = _Auth()..failures.add(const OfflineException());
      await _setup(
        tester,
        auth,
        temporaryPin: null,
        saveForDriverCode: 'DR-7K9Q',
      );
      await _type(tester, 'Temporary PIN', '481205');
      await _type(tester, 'New PIN', '483920');
      await _type(tester, 'Confirm new PIN', '483920');
      final fields = tester.testTextInput.setClientArgs!['fields'] as List;
      expect(
        fields.map((field) => field['autofill']['hints'].single),
        unorderedEquals(['username', 'newPassword', 'newPassword']),
      );
      expect(
        fields.singleWhere(
          (field) => field['autofill']['hints'].single == 'username',
        )['autofill']['editingValue']['text'],
        'DR-7K9Q',
      );
      final saves = tester.testTextInput.log.where(
        (e) =>
            e.method == 'TextInput.finishAutofillContext' &&
            e.arguments == true,
      );
      await tester.tap(find.text('Save PIN'));
      await tester.pumpAndSettle();
      expect(auth.changes, hasLength(1));
      expect(saves, isEmpty);
      await tester.tap(find.text('Retry saving this PIN'));
      await tester.pump();
      expect(auth.changes, hasLength(2));
      expect(saves, hasLength(1));
    });

    testWidgets(
      'touching outside dismisses the PIN keypad',
      (tester) async {
        final auth = _Auth();
        await _setup(tester, auth, temporaryPin: null);
        for (final label in ['Temporary PIN', 'New PIN', 'Confirm new PIN']) {
          await _type(tester, label, '483920');
          expect(tester.testTextInput.isVisible, isTrue);
          await tester.tapAt(const Offset(12, 112));
          await tester.pumpAndSettle();
          expect(tester.testTextInput.isVisible, isFalse);
          expect(
            tester
                .widget<TextField>(find.byKey(ValueKey('pin-field:$label')))
                .controller!
                .text,
            '483920',
          );
        }
        expect(auth.changes, isEmpty);
      },
      variant: const TargetPlatformVariant({
        TargetPlatform.android,
        TargetPlatform.iOS,
      }),
    );

    testWidgets('Save PIN works with the number pad still open', (
      tester,
    ) async {
      final auth = _Auth();
      await _setup(tester, auth);
      tester.view.physicalSize = const Size(375, 667);
      await _type(tester, 'New PIN', '483920');
      tester.view.viewInsets = const FakeViewPadding(bottom: 291);
      await tester.pumpAndSettle();
      await _type(tester, 'Confirm new PIN', '483920');
      await tester.pumpAndSettle();
      expect(auth.changes, isEmpty);
      expect(tester.testTextInput.isVisible, isTrue);
      final save = find.widgetWithText(FilledButton, 'Save PIN');
      expect(tester.getBottomLeft(save).dy, lessThanOrEqualTo(667 - 291));
      expect(save.hitTestable(), findsOneWidget);
      await tester.tap(save);
      await tester.pump();
      expect(auth.changes, hasLength(1));
    });

    testWidgets('a short landscape viewport can scroll to Save PIN', (
      tester,
    ) async {
      await _setup(tester, _Auth());
      tester.view.physicalSize = const Size(667, 375);
      tester.view.viewInsets = const FakeViewPadding(bottom: 210);
      await tester.pumpAndSettle();
      final save = find.widgetWithText(FilledButton, 'Save PIN');
      await tester.ensureVisible(save);
      await tester.pumpAndSettle();
      expect(save.hitTestable(), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('drivers can reveal and hide the PIN they are choosing', (
      tester,
    ) async {
      await _setup(tester, _Auth());
      await _type(tester, 'New PIN', '483920');
      final pin = find.byKey(const ValueKey('pin-field:New PIN'));
      final confirmation = find.byKey(
        const ValueKey('pin-field:Confirm new PIN'),
      );
      expect(tester.widget<TextField>(pin).obscureText, isTrue);

      await tester.tap(find.byTooltip('Show New PIN'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(pin).obscureText, isFalse);
      expect(tester.widget<TextField>(confirmation).obscureText, isTrue);

      await tester.tap(find.byTooltip('Hide New PIN'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextField>(pin).obscureText, isTrue);
      expect(tester.widget<TextField>(pin).controller!.text, '483920');
    });

    testWidgets(
      'six digits do not submit themselves; confirmation must match',
      (tester) async {
        final auth = _Auth();
        await _setup(tester, auth);
        await _type(tester, 'New PIN', '483920');
        await _type(tester, 'Confirm new PIN', '483920');
        expect(auth.changes, isEmpty, reason: 'no automatic submission');

        await _type(tester, 'Confirm new PIN', '483921');
        await tester.tap(find.text('Save PIN'));
        await tester.pump();
        expect(find.text('The two new PINs do not match.'), findsOneWidget);
        expect(auth.changes, isEmpty);

        await _type(tester, 'New PIN', '123456');
        await _type(tester, 'Confirm new PIN', '123456');
        await tester.tap(find.text('Save PIN'));
        await tester.pump();
        expect(find.textContaining('run like 123456'), findsOneWidget);
        expect(auth.changes, isEmpty);
      },
    );

    testWidgets('an unanswered request retries with the same key', (
      tester,
    ) async {
      final auth = _Auth()..failures.add(const OfflineException());
      var changed = 0;
      await _setup(tester, auth, onChanged: (_) async => changed++);
      await _type(tester, 'New PIN', '483920');
      await _type(tester, 'Confirm new PIN', '483920');
      await tester.tap(find.text('Save PIN'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('may or may not have gone through'),
        findsOneWidget,
      );
      // Locked: the PIN that may already be set cannot be edited away.
      for (final label in ['New PIN', 'Confirm new PIN']) {
        expect(
          tester
              .widget<TextField>(find.byKey(ValueKey('pin-field:$label')))
              .enabled,
          isFalse,
        );
      }
      await tester.tap(find.text('Retry saving this PIN'));
      await tester.pump();
      await tester.pump();
      expect(auth.changes, hasLength(2));
      expect(auth.changes[1].next, '483920');
      expect(auth.changes[0].key, auth.changes[1].key);
      expect(auth.changes[0].current, '481205');
      expect(changed, 1);
      expect(
        tester.testTextInput.log
            .where((e) => e.method == 'TextInput.finishAutofillContext')
            .map((e) => e.arguments),
        [false],
      );
    });

    for (final status in [500, 502, 503, 504]) {
      testWidgets(
        'a first $status locks all PIN fields and preserves the retry',
        (tester) async {
          final auth = _Auth()
            ..failures.add(ApiException(status, 'Server error'));
          var changed = 0;
          await _setup(
            tester,
            auth,
            temporaryPin: null,
            onChanged: (_) async => changed++,
          );
          await _type(tester, 'Temporary PIN', '481205');
          await _type(tester, 'New PIN', '483920');
          await _type(tester, 'Confirm new PIN', '483920');
          await tester.tap(find.text('Save PIN'));
          await tester.pumpAndSettle();
          expect(
            find.textContaining('may or may not have gone'),
            findsOneWidget,
          );
          for (final label in ['Temporary PIN', 'New PIN', 'Confirm new PIN']) {
            expect(
              tester
                  .widget<TextField>(find.byKey(ValueKey('pin-field:$label')))
                  .enabled,
              isFalse,
            );
          }
          await tester.ensureVisible(find.text('Retry saving this PIN'));
          await tester.pump();
          await tester.tap(find.text('Retry saving this PIN'));
          await tester.pump();
          await tester.pump();
          expect(auth.changes, hasLength(2));
          expect(auth.changes[1], auth.changes[0]);
          expect(changed, 1);
        },
      );
    }

    testWidgets(
      'a 502 followed by a revoked session keeps the outcome uncertain',
      (tester) async {
        final auth = _Auth()
          ..failures.addAll([
            const ApiException(502, 'Bad gateway'),
            const UnauthorizedException(),
          ]);
        var uncertain = 0;
        await _setup(tester, auth, onUncertain: () async => uncertain++);
        await _type(tester, 'New PIN', '483920');
        await _type(tester, 'Confirm new PIN', '483920');
        await tester.tap(find.text('Save PIN'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Retry saving this PIN'));
        await tester.pump();
        await tester.pump();
        expect(auth.changes[1], auth.changes[0]);
        expect(uncertain, 1);
      },
    );

    testWidgets(
      'after a definite refusal the PIN can change, and a new PIN gets a new key',
      (tester) async {
        final auth = _Auth()
          ..failures.add(
            const ApiException(
              400,
              'Choose a different PIN that is not repeated or sequential digits.',
              code: 'weak_pin',
            ),
          );
        await _setup(tester, auth);
        await _type(tester, 'New PIN', '483920');
        await _type(tester, 'Confirm new PIN', '483920');
        await tester.tap(find.text('Save PIN'));
        await tester.pumpAndSettle();
        // A 4xx is an answer: nothing was applied, so editing is safe again.
        await _type(tester, 'New PIN', '572914');
        await _type(tester, 'Confirm new PIN', '572914');
        await tester.tap(find.text('Save PIN'));
        await tester.pump();
        await tester.pump();
        expect(auth.changes[1].next, '572914');
        expect(auth.changes[0].key, isNot(auth.changes[1].key));
      },
    );

    testWidgets(
      'a session gone after an unanswered change is treated as uncertain',
      (tester) async {
        final auth = _Auth()
          ..failures.addAll([
            const OfflineException(),
            const UnauthorizedException(),
          ]);
        var uncertain = 0;
        await _setup(tester, auth, onUncertain: () async => uncertain++);
        await _type(tester, 'New PIN', '483920');
        await _type(tester, 'Confirm new PIN', '483920');
        await tester.tap(find.text('Save PIN'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Retry saving this PIN'));
        await tester.pump();
        await tester.pump();
        expect(uncertain, 1);
      },
    );

    testWidgets(
      'restored sessions ask for the temporary PIN; lockout and limits explain the wait',
      (tester) async {
        final auth = _Auth()
          ..failures.addAll([
            const InvalidCredentialsException(),
            const CredentialLockedException(Duration(minutes: 15)),
            const RateLimitException(Duration(seconds: 30)),
          ]);
        await _setup(tester, auth, temporaryPin: null);
        expect(
          find.byKey(const ValueKey('pin-field:Temporary PIN')),
          findsOneWidget,
        );
        await tester.tap(find.text('Save PIN'));
        await tester.pump();
        expect(find.textContaining('six-digit temporary PIN'), findsOneWidget);

        await _type(tester, 'Temporary PIN', '481205');
        await _type(tester, 'New PIN', '483920');
        await _type(tester, 'Confirm new PIN', '483920');
        await tester.tap(find.text('Save PIN'));
        await tester.pumpAndSettle();
        expect(
          find.textContaining('temporary PIN is not right'),
          findsOneWidget,
        );
        await tester.tap(find.text('Save PIN'));
        await tester.pumpAndSettle();
        expect(find.textContaining('Try again in 15 minutes'), findsOneWidget);
        await tester.tap(find.text('Save PIN'));
        await tester.pumpAndSettle();
        expect(find.textContaining('Wait 30 seconds'), findsOneWidget);
      },
    );

    testWidgets('an expired temporary PIN stops the form and says who to ask', (
      tester,
    ) async {
      final auth = _Auth()
        ..failures.add(
          const ApiException(
            403,
            'Your temporary PIN has expired. Ask the Trotxi team for a new one.',
            code: 'temporary_pin_expired',
          ),
        );
      await _setup(tester, auth);
      await _type(tester, 'New PIN', '483920');
      await _type(tester, 'Confirm new PIN', '483920');
      await tester.tap(find.text('Save PIN'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Ask our team for a new one'), findsOneWidget);
      final save = tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Save PIN'),
      );
      expect(save.onPressed, isNull);
    });
  });

  testWidgets(
    'signed out: "Forgot PIN?" explains the operations-assisted reset',
    (tester) async {
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => ConfigController(config: _Config()),
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: SignInPage(auth: _Auth(), onSignedIn: (_) {}),
          ),
        ),
      );
      expect(find.text('Forgot PIN?'), findsOneWidget);
      expect(
        find.textContaining('cannot see the PIN you choose'),
        findsOneWidget,
      );
      await tester.ensureVisible(find.text('Forgot PIN?'));
      await tester.tap(find.text('Forgot PIN?'));
      await tester.pumpAndSettle();
      expect(find.byType(ForgotPinPage), findsOneWidget);
      expect(find.textContaining('Our team resets your PIN'), findsOneWidget);
      expect(find.textContaining('works for 72 hours'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.textContaining('cannot see the PIN you choose'),
        200,
      );
      expect(
        find.textContaining('cannot see the PIN you choose'),
        findsOneWidget,
      );
    },
  );

  testWidgets('sign-in hands a temporary PIN to setup, in memory only', (
    tester,
  ) async {
    String? held;
    DriverSession? signedIn;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: SignInPage(
          auth: _Auth(),
          onSignedIn: (session) => signedIn = session,
          onTemporaryPin: (pin) => held = pin,
        ),
      ),
    );
    await tester.binding.setSurfaceSize(const Size(430, 1050));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Remember this device'));
    await tester.tap(find.text('Remember this device'));
    await tester.pump();
    await tester.enterText(find.byType(TextField).first, 'DR-7K9Q');
    await tester.enterText(find.byType(TextField).last, '481205');
    await tester.pump();
    expect(signedIn, isNull);
    expect(held, isNull);
    await tester.ensureVisible(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pump();
    expect(signedIn?.mustChangePin, isTrue);
    expect(held, '481205');
    expect(
      tester.testTextInput.log
          .where((e) => e.method == 'TextInput.finishAutofillContext')
          .map((e) => e.arguments),
      [false],
    );
  });
}
