import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'replacement_fixture.dart';

void main() {
  testWidgets(
    'registration requires phone and email, verifies once and saves all name parts',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await tester.binding.setSurfaceSize(const Size(430, 1150));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      const phone = '0241234567';
      const password = 'vN4e7q';
      const id = '00000000-0000-4000-8000-000000000001';
      final saves = tester.testTextInput.log.where(
        (call) =>
            call.method == 'TextInput.finishAutofillContext' &&
            call.arguments == true,
      );
      var savedBeforeAutomaticSignIn = false;
      f.reply = (request) {
        switch (request.path) {
          case '/v1/auth/phone/request':
            return jsonResponse({
              'data': {
                'challengeId': id,
                'expiresAt': DateTime.now()
                    .toUtc()
                    .add(const Duration(minutes: 5))
                    .toIso8601String(),
                'resendAfterSeconds': 60,
              },
            });
          case '/v1/auth/phone/verify':
            return jsonResponse({
              'data': {
                ...tokens()['data']! as Map<String, Object?>,
                'account': {
                  ...account(),
                  'phoneRegistrationPending': true,
                  'phone': phone,
                },
              },
            });
          case '/v1/me/phone-registration':
            return jsonResponse(null, 204);
          case '/v1/auth/phone/password':
            savedBeforeAutomaticSignIn = saves.length == 1;
            return jsonResponse(tokens('Registered'));
          default:
            throw StateError('Unexpected request');
        }
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: PhonePasswordPage(client: f.api, signup: true),
        ),
      );
      Future<void> enter(String label, String value) async {
        final field = find.widgetWithText(TextFormField, label);
        await tester.ensureVisible(field);
        await tester.enterText(field, value);
        await tester.pump();
      }

      Future<void> tap(String label) async {
        final button = find.text(label);
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
      }

      await enter('First name', 'Ama');
      await enter('Last name', 'Mensah');
      await enter('Other names (optional)', 'Akua');
      await enter('Phone number', '024');
      await tap('Continue');
      expect(
        find.textContaining('Enter a Ghana mobile number'),
        findsOneWidget,
      );
      await enter('Phone number', phone);
      await tap('Continue');
      expect(find.text('Enter a valid email address.'), findsOneWidget);
      expect(f.requests, isEmpty);
      await enter('Email', 'ama@outlook.com');
      await tap('Continue');
      await enter('Password', password);
      await enter('Confirm password', password);
      await tester.tap(find.byType(Checkbox));
      await tester.pump();
      final fields = tester.testTextInput.setClientArgs!['fields'] as List;
      expect(
        fields.map((field) => field['autofill']['hints'].single),
        unorderedEquals(['username', 'newPassword', 'newPassword']),
      );
      await tap('Send verification code');
      expect(saves, isEmpty);
      expect(bodyOf(f.requests.single), {'phone': phone});
      final resend = find.ancestor(
        of: find.textContaining('Resend in'),
        matching: find.byType(TextButton),
      );
      expect(tester.widget<TextButton>(resend).onPressed, isNull);
      await tap('Verify and create account');
      expect(find.text('Enter the six-digit code.'), findsOneWidget);
      expect(f.requests, hasLength(1));
      await enter('Six-digit code', '123456');
      final verificationFields =
          tester.testTextInput.setClientArgs!['fields'] as List;
      expect(
        verificationFields.map(
          (field) => field['autofill']['uniqueIdentifier'],
        ),
        containsAll(
          fields.map((field) => field['autofill']['uniqueIdentifier']),
        ),
      );
      await tap('Verify and create account');
      expect(f.requests.map((r) => r.path), [
        '/v1/auth/phone/request',
        '/v1/auth/phone/verify',
        '/v1/me/phone-registration',
        '/v1/auth/phone/password',
      ]);
      expect(bodyOf(f.requests[1]), {'challengeId': id, 'code': '123456'});
      expect(bodyOf(f.requests[2]), {
        'firstName': 'Ama',
        'lastName': 'Mensah',
        'otherNames': 'Akua',
        'email': 'ama@outlook.com',
        'acceptedTerms': true,
        'termsVersion': '2026-11-22',
        'password': password,
      });
      expect(f.api.stage.value, CommuterStage.ready);
      expect(savedBeforeAutomaticSignIn, isTrue);
      expect(saves, hasLength(1));
      await tester.pumpWidget(const SizedBox());
    },
  );
}
