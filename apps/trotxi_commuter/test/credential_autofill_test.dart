import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' show Account, AccountRoleEnum;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/email_security_page.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';

import 'replacement_fixture.dart';

Iterable<dynamic> _finishes(WidgetTester tester) => tester.testTextInput.log
    .where((call) => call.method == 'TextInput.finishAutofillContext')
    .map((call) => call.arguments);

void main() {
  const phone = '0241234567';
  const password = 'vN4e7q';

  testWidgets('the password manager can fill both fields in one operation', (
    tester,
  ) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    f.reply = (request) => jsonResponse(tokens());
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: PhonePasswordPage(client: f.api),
      ),
    );
    await tester.showKeyboard(
      find.widgetWithText(TextFormField, 'Phone number'),
    );
    final fields = tester.testTextInput.setClientArgs!['fields'] as List;
    final tags = {
      for (final field in fields)
        field['autofill']['hints'].single:
            field['autofill']['uniqueIdentifier'],
    };
    expect(tags.keys, unorderedEquals(['username', 'password']));
    await tester.binding.defaultBinaryMessenger.handlePlatformMessage(
      SystemChannels.textInput.name,
      SystemChannels.textInput.codec.encodeMethodCall(
        MethodCall('TextInputClient.updateEditingStateWithTag', [
          0,
          {
            tags['username']: const TextEditingValue(text: phone).toJSON(),
            tags['password']: const TextEditingValue(text: password).toJSON(),
          },
        ]),
      ),
      null,
    );
    await tester.pump();
    expect(f.requests, isEmpty);
    expect(_finishes(tester), isEmpty);
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(f.requests.single.path, '/v1/auth/phone/password');
    expect(bodyOf(f.requests.single)['password'], password);
    expect(_finishes(tester), [true]);
    expect(f.storage.values.values.any((v) => v.contains(password)), isFalse);
  });

  testWidgets('rejecting a password and leaving the form never saves it', (
    tester,
  ) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    f.reply = (_) => jsonResponse({
      'error': {'code': 'invalid_credentials', 'message': 'Invalid'},
    }, 401);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: PhonePasswordPage(client: f.api),
      ),
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Phone number'),
      phone,
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      password,
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(f.requests, isNotEmpty);
    await tester.pumpWidget(const SizedBox());
    expect(_finishes(tester), isNotEmpty);
    expect(_finishes(tester), everyElement(false));
  });

  testWidgets('changing a password offers an update only after success', (
    tester,
  ) async {
    final f = Fixture();
    addTearDown(f.api.dispose);
    await f.signedIn();
    f.api.currentAccount = Account(
      (b) => b
        ..id = 'rider-Ama'
        ..displayName = 'Ama'
        ..phone = phone
        ..role = AccountRoleEnum.commuter
        ..createdAt = DateTime.utc(2026),
    );
    var attempts = 0;
    f.reply = (request) {
      if (request.path == '/v1/me/email-access') {
        return jsonResponse({
          'data': {
            'email': 'ama@example.com',
            'passwordEnabled': true,
            'emailVerified': true,
          },
        });
      }
      if (request.path != '/v1/me/password') throw StateError(request.path);
      if (++attempts == 1) {
        return jsonResponse({
          'error': {'code': 'invalid', 'message': 'Try again'},
        }, 400);
      }
      return jsonResponse(null, 204);
    };
    await tester.binding.setSurfaceSize(const Size(430, 1150));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: EmailSecurityPage(
          client: f.api,
          section: EmailSecuritySection.password,
        ),
      ),
    );
    await tester.pumpAndSettle();
    for (final label in [
      'Current password',
      'New password',
      'Confirm password',
    ]) {
      await tester.enterText(
        find.widgetWithText(TextFormField, label),
        label == 'Current password' ? 'previous' : password,
      );
      await tester.pump();
    }
    final fields = tester.testTextInput.setClientArgs!['fields'] as List;
    expect(
      fields.map((field) => field['autofill']['hints'].single),
      unorderedEquals(['username', 'password', 'newPassword', 'newPassword']),
    );
    expect(
      fields.singleWhere(
        (field) => field['autofill']['hints'].single == 'username',
      )['autofill']['editingValue']['text'],
      phone,
    );
    final submit = find.text('Save password and sign out');
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(attempts, 1);
    expect(_finishes(tester), isNot(contains(true)));
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(attempts, 2);
    expect(_finishes(tester).where((v) => v == true), hasLength(1));
  });
}
