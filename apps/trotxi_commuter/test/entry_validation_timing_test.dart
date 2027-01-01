import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'replacement_fixture.dart';

const phoneError =
    'Enter a Ghana mobile number, such as 0241234567 or +233241234567.';

Finder field(String label) => find.widgetWithText(TextFormField, label);
String? error(WidgetTester tester, String label) =>
    tester.state<FormFieldState<String>>(field(label)).errorText;

Future<void> enter(WidgetTester tester, String label, String text) async {
  await tester.ensureVisible(field(label));
  await tester.enterText(field(label), text);
  await tester.pump();
}

Future<Fixture> mount(WidgetTester tester, {bool signup = false}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(430, 1000);
  addTearDown(tester.view.reset);
  final f = Fixture();
  addTearDown(f.api.dispose);
  await tester.pumpWidget(
    MaterialApp(
      theme: AppTheme.darkTheme,
      home: PhonePasswordPage(client: f.api, signup: signup),
    ),
  );
  return f;
}

void main() {
  for (final number in ['0241234567', '+233241234567']) {
    testWidgets(
      'sign-in errors wait for submit and clear while correcting $number',
      (tester) async {
        final f = await mount(tester);
        for (final prefix in ['0', '024']) {
          await enter(tester, 'Phone number', prefix);
          expect(error(tester, 'Phone number'), isNull);
          expect(error(tester, 'Password'), isNull);
        }
        await tester.tap(field('Password'));
        await tester.pump();
        expect(
          error(tester, 'Phone number'),
          isNull,
          reason: 'Leaving the phone field is not submission',
        );
        await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
        await tester.pump();
        expect(error(tester, 'Phone number'), phoneError);
        expect(error(tester, 'Password'), 'Required');
        expect(f.requests, isEmpty);
        await enter(tester, 'Phone number', number);
        expect(error(tester, 'Phone number'), isNull);
        expect(error(tester, 'Password'), 'Required');
        await enter(tester, 'Password', 'A password');
        expect(error(tester, 'Password'), isNull);
        await enter(tester, 'Phone number', '024');
        expect(
          error(tester, 'Phone number'),
          isNull,
          reason: 'A cleared error waits for another submission',
        );
        await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
        await tester.pump();
        expect(error(tester, 'Phone number'), phoneError);
        expect(f.requests, isEmpty);
      },
    );
  }

  testWidgets('signup keeps untouched details neutral until Continue', (
    tester,
  ) async {
    final f = await mount(tester, signup: true);
    await enter(tester, 'First name', 'G');
    expect(error(tester, 'Last name'), isNull);
    expect(error(tester, 'Phone number'), isNull);
    expect(error(tester, 'Email'), isNull);
    await enter(tester, 'Phone number', '024');
    await enter(tester, 'Email', 'a');
    expect(find.text('Required'), findsNothing);
    expect(find.text(phoneError), findsNothing);
    await tester.tap(find.widgetWithText(FilledButton, 'Continue'));
    await tester.pump();
    expect(error(tester, 'Last name'), 'Required');
    expect(error(tester, 'Phone number'), phoneError);
    expect(error(tester, 'Email'), 'Enter a valid email address.');
    await enter(tester, 'Phone number', '0241234567');
    expect(error(tester, 'Phone number'), isNull);
    expect(error(tester, 'Last name'), 'Required');
    await enter(tester, 'Last name', 'Awuku');
    await enter(tester, 'Email', 'g@example.com');
    expect(error(tester, 'Last name'), isNull);
    expect(error(tester, 'Email'), isNull);
    expect(f.requests, isEmpty);
  });

  testWidgets(
    'switching login, reset and signup clears old errors and retains entered phone',
    (tester) async {
      final f = await mount(tester);
      await enter(tester, 'Phone number', '024');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pump();
      expect(error(tester, 'Phone number'), phoneError);
      await tester.tap(find.text('Forgot password?'));
      await tester.pumpAndSettle();
      expect(error(tester, 'Phone number'), isNull);
      await tester.tap(find.text('Use my verified email instead'));
      await tester.pumpAndSettle();
      expect(error(tester, 'Email'), isNull);
      await enter(tester, 'Email', 'a');
      expect(error(tester, 'Email'), isNull);
      await tester.tap(find.widgetWithText(FilledButton, 'Send reset link'));
      await tester.pump();
      expect(error(tester, 'Email'), 'Enter a valid email address.');
      await tester.tap(find.text('Back to sign in'));
      await tester.pumpAndSettle();
      expect(error(tester, 'Phone number'), isNull);
      expect(error(tester, 'Password'), isNull);
      expect(
        tester.widget<TextFormField>(field('Phone number')).controller!.text,
        '024',
      );
      await tester.tap(find.text('New to Trotxi? Create an account'));
      await tester.pumpAndSettle();
      for (final label in [
        'First name',
        'Last name',
        'Phone number',
        'Email',
      ]) {
        expect(error(tester, label), isNull);
      }
      expect(f.requests, isEmpty);
    },
  );

  testWidgets(
    'credentials start neutral and preserve details when navigating back',
    (tester) async {
      final f = await mount(tester, signup: true);
      for (final entry in {
        'First name': 'Ama',
        'Last name': 'Mensah',
        'Phone number': '0241234567',
        'Email': 'ama@example.com',
      }.entries) {
        await enter(tester, entry.key, entry.value);
      }
      await tester.tap(find.widgetWithText(FilledButton, 'Continue'));
      await tester.pumpAndSettle();
      expect(error(tester, 'Password'), isNull);
      expect(error(tester, 'Confirm password'), isNull);
      await enter(tester, 'Password', 'short');
      await enter(tester, 'Confirm password', 'sh');
      expect(error(tester, 'Password'), isNull);
      expect(error(tester, 'Confirm password'), isNull);
      final guidance = tester.widget<Text>(
        find.text('Passwords do not match yet'),
      );
      expect(guidance.style!.color, AppSemanticColors.dark.textSecondary);
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextFormField>(field('First name')).controller!.text,
        'Ama',
      );
      expect(
        tester.widget<TextFormField>(field('Phone number')).controller!.text,
        '0241234567',
      );
      for (final label in [
        'First name',
        'Last name',
        'Phone number',
        'Email',
      ]) {
        expect(error(tester, label), isNull);
      }
      expect(f.requests, isEmpty);
    },
  );

  testWidgets('a complete login still reaches the server only after Sign in', (
    tester,
  ) async {
    final f = await mount(tester);
    await enter(tester, 'Phone number', '0241234567');
    await enter(tester, 'Password', 'A password');
    expect(f.requests, isEmpty);
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(f.requests, hasLength(1));
    expect(f.requests.single.path, '/v1/auth/phone/password');
  });
}
