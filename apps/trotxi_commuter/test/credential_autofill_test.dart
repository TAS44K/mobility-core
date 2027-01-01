import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/mobile_build_config.dart';
import 'package:trotxi_client/scoped_token_store.dart';
import 'package:trotxi_client/trotxi_client.dart' show Account, AccountRoleEnum;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/email_security_page.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';

import 'commuter_fonts.dart';
import 'replacement_fixture.dart';

Iterable<dynamic> _finishes(WidgetTester tester) => tester.testTextInput.log
    .where((call) => call.method == 'TextInput.finishAutofillContext')
    .map((call) => call.arguments);

void main() {
  const phone = '0241234567';
  const password = 'vN4e7q';

  group('rider iPhone password saving', () {
    const channel = MethodChannel('trotxi/rider_password');
    const choice = 'Save password on this iPhone';
    final calls = <MethodCall>[];
    late Fixture f;
    late TestDefaultBinaryMessenger messenger;

    setUpAll(loadCommuterFonts);

    Future<void> signInForm(
      WidgetTester tester, {
      bool invalid = false,
      String environment = 'production',
    }) async {
      final policy = mobileEnvironmentPolicies[environment]!;
      f = Fixture(
        scope: SessionScope(
          app: 'commuter',
          baseUrl: policy.apiOrigin,
          realm: policy.realm,
        ),
      );
      f.reply = (_) => invalid
          ? jsonResponse({
              'error': {'code': 'invalid_credentials', 'message': 'Invalid'},
            }, 401)
          : jsonResponse(tokens());
      calls.clear();
      messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call);
        return null;
      });
      addTearDown(() {
        f.api.dispose();
        messenger.setMockMethodCallHandler(channel, null);
      });
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: ValueListenableBuilder(
            valueListenable: f.api.stage,
            builder: (_, stage, _) => stage == CommuterStage.ready
                ? const Text('Home')
                : PhonePasswordPage(client: f.api),
          ),
        ),
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Phone number'),
        phone,
      );
      await tester.pump();
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Password'),
        password,
      );
      await tester.pumpAndSettle();
    }

    Future<void> tap(WidgetTester tester, String label) async {
      final target = label == choice
          ? find.text(choice)
          : find.widgetWithText(FilledButton, label);
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    testWidgets(
      'requests one native save only after successful sign-in, even when the form disappears',
      (tester) async {
        await signInForm(tester);
        await tap(tester, choice);
        final pending = Completer<void>();
        f.reply = (_) async {
          await pending.future;
          return jsonResponse(tokens());
        };
        await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
        await tester.pump();
        expect(calls, isEmpty);
        pending.complete();
        await tester.pumpAndSettle();
        expect(find.text('Home'), findsOneWidget);
        expect(calls.single.method, 'save');
        expect(calls.single.arguments, {
          'username': phone,
          'password': password,
        });
        expect(_finishes(tester), isNot(contains(true)));
        expect(
          f.storage.values.values.any((v) => v.contains(password)),
          isFalse,
        );
      },
      variant: TargetPlatformVariant.only(TargetPlatform.iOS),
    );

    testWidgets(
      'declining does not ask either password saver',
      (tester) async {
        await signInForm(tester);
        expect(find.text(choice).hitTestable(), findsOneWidget);
        await tap(tester, 'Sign in');
        expect(find.text('Home'), findsOneWidget);
        expect(calls, isEmpty);
        expect(_finishes(tester), isNot(contains(true)));
      },
      variant: TargetPlatformVariant.only(TargetPlatform.iOS),
    );

    testWidgets(
      'Android and staging keep their own autofill path',
      (tester) async {
        final ios = defaultTargetPlatform == TargetPlatform.iOS;
        await signInForm(tester, environment: ios ? 'staging' : 'production');
        expect(find.text(choice), findsNothing);
        await tap(tester, 'Sign in');
        expect(find.text('Home'), findsOneWidget);
        expect(_finishes(tester).where((value) => value == true), hasLength(1));
        expect(calls, isEmpty);
      },
      variant: const TargetPlatformVariant({
        TargetPlatform.iOS,
        TargetPlatform.android,
      }),
    );

    testWidgets(
      'an invalid login never reaches Passwords even with consent',
      (tester) async {
        await signInForm(tester, invalid: true);
        await tap(tester, choice);
        await tap(tester, 'Sign in');
        expect(f.requests, isNotEmpty);
        expect(calls, isEmpty);
        expect(_finishes(tester), isNot(contains(true)));
      },
      variant: TargetPlatformVariant.only(TargetPlatform.iOS),
    );

    testWidgets(
      'a cancelled save cannot undo or retry a valid login',
      (tester) async {
        await signInForm(tester);
        messenger.setMockMethodCallHandler(channel, (call) async {
          calls.add(call);
          throw PlatformException(code: 'cancelled');
        });
        await tap(tester, choice);
        await tap(tester, 'Sign in');
        expect(find.text('Home'), findsOneWidget);
        expect(calls, hasLength(1));
        expect(f.requests, hasLength(1));
        expect(tester.takeException(), isNull);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.iOS),
    );
  });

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
