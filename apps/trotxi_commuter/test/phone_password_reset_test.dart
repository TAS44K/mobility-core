import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';

import 'replacement_fixture.dart';

const _phone = '0241234567';
const _newPassword = 'Correct horse trotxi battery1!';
const _challenge = '11111111-1111-4111-8111-111111111111';

void main() {
  Future<Fixture> open(
    WidgetTester tester, {
    (int, Object?) reset = (204, null),
    int signIn = 200,
    Duration expiresIn = const Duration(minutes: 5),
    Size size = const Size(430, 1000),
    double scale = 1,
  }) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    f.reply = (request) => switch (request.path) {
      '/v1/auth/phone/request' => jsonResponse({
        'data': {
          'challengeId': _challenge,
          'expiresAt': DateTime.now().toUtc().add(expiresIn).toIso8601String(),
          'resendAfterSeconds': 60,
        },
      }),
      '/v1/auth/phone/reset' => jsonResponse(reset.$2, reset.$1),
      '/v1/auth/phone/password' when signIn == 200 => jsonResponse(
        tokens('Ama Mensah'),
      ),
      _ => jsonResponse({
        'error': {'code': 'unavailable', 'message': 'Try again later.'},
      }, 503),
    };
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(scale)),
          child: child!,
        ),
        home: PhonePasswordPage(client: f.api),
      ),
    );
    return f;
  }

  Future<void> enter(WidgetTester tester, String label, String value) async {
    final field = find.widgetWithText(TextFormField, label);
    await tester.ensureVisible(field);
    await tester.enterText(field, value);
    await tester.pump();
  }

  Future<void> tap(WidgetTester tester, String text) async {
    await tester.ensureVisible(find.text(text));
    await tester.tap(find.text(text));
    await tester.pumpAndSettle();
  }

  Future<void> askForCode(WidgetTester tester) async {
    await enter(tester, 'Phone number', _phone);
    await tap(tester, 'Forgot password?');
    await tap(tester, 'Send code');
    expect(find.text('Choose a new password.'), findsOneWidget);
  }

  Future<void> change(WidgetTester tester) async {
    await enter(tester, 'Six-digit code', '123456');
    await enter(tester, 'Password', _newPassword);
    await enter(tester, 'Confirm password', _newPassword);
    await tap(tester, 'Change password');
  }

  testWidgets('a texted code sets a new password and signs the rider in', (
    tester,
  ) async {
    final f = await open(tester);
    await askForCode(tester);
    expect(
      find.textContaining('Enter the code we sent to $_phone'),
      findsOneWidget,
    );
    await change(tester);
    expect(f.requests.map((r) => r.path), [
      '/v1/auth/phone/request',
      '/v1/auth/phone/reset',
      '/v1/auth/phone/password',
    ]);
    expect(bodyOf(f.requests[1]), {
      'challengeId': _challenge,
      'code': '123456',
      'password': _newPassword,
    });
    expect(bodyOf(f.requests[2]), {'phone': _phone, 'password': _newPassword});
    expect(f.api.stage.value, CommuterStage.ready);
  });

  testWidgets('a failed sign-in after the change says the password is saved', (
    tester,
  ) async {
    await open(tester, signIn: 503);
    await askForCode(tester);
    await change(tester);
    expect(find.text('Welcome back.'), findsOneWidget);
    expect(
      find.text('Password changed. Sign in with your new password.'),
      findsOneWidget,
    );
  });

  testWidgets('a wrong code keeps the rider on the code step', (tester) async {
    final f = await open(
      tester,
      reset: (
        401,
        {
          'error': {'code': 'invalid_otp', 'message': 'This code is invalid.'},
        },
      ),
    );
    await askForCode(tester);
    await change(tester);
    expect(find.text('This code is invalid.'), findsOneWidget);
    expect(find.text('Choose a new password.'), findsOneWidget);
    expect(await f.store.getAccessToken(), isNull);
  });

  testWidgets('five wrong codes ask for a new one instead of reusing it', (
    tester,
  ) async {
    final f = await open(
      tester,
      reset: (
        401,
        {
          'error': {'code': 'invalid_otp', 'message': 'This code is invalid.'},
        },
      ),
    );
    await askForCode(tester);
    for (var i = 0; i < 5; i++) {
      await change(tester);
    }
    expect(
      find.text('Too many wrong codes. Request a new one.'),
      findsOneWidget,
    );
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await tap(tester, 'Send code');
    expect(find.text('Choose a new password.'), findsNothing);
    expect(find.textContaining('before asking for another code'), findsOne);
    expect(
      f.requests.where((r) => r.path == '/v1/auth/phone/reset'),
      hasLength(5),
    );
  });

  testWidgets('a phone with a fast clock can still use its code', (
    tester,
  ) async {
    // The server's expiry already looks past to this phone.
    final f = await open(tester, expiresIn: const Duration(minutes: -3));
    await askForCode(tester);
    await change(tester);
    expect(f.api.stage.value, CommuterStage.ready);
  });

  testWidgets('a number without a password is told so', (tester) async {
    await open(
      tester,
      reset: (
        409,
        {
          'error': {
            'code': 'phone_password_not_set',
            'message': 'This number has no Trotxi password yet.',
          },
        },
      ),
    );
    await askForCode(tester);
    await change(tester);
    expect(
      find.text('This number has no Trotxi password yet.'),
      findsOneWidget,
    );
    // The code is spent, and another is refused for a minute.
    await tap(tester, 'Send code');
    expect(find.textContaining('before asking for another code'), findsOne);
  });

  testWidgets('going back reuses the code already sent', (tester) async {
    final f = await open(tester);
    await askForCode(tester);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await tap(tester, 'Send code');
    expect(find.text('Choose a new password.'), findsOneWidget);
    expect(f.requests, hasLength(1));
    // The wait for another code keeps counting down after the return.
    final waiting = find.textContaining('Resend in');
    final before = tester.widget<Text>(waiting).data;
    await tester.binding.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 1100)),
    );
    await tester.pump(const Duration(seconds: 1));
    expect(tester.widget<Text>(waiting).data, isNot(before));
  });

  testWidgets('both steps fit a small phone with large text', (tester) async {
    await open(tester, size: const Size(320, 640), scale: 2);
    await askForCode(tester);
    expect(tester.takeException(), isNull);
  });
}
