import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/phone_password_page.dart';
import 'package:trotxi_commuter/Features/Onboarding/pages/full_name_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/personal_info.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart' show Account;
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'replacement_fixture.dart';

void main() {
  testWidgets(
    'personal information saves all name parts and updates displayName',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await f.signedIn();
      final initial = {
        ...account('Ama Mensah'),
        'firstName': 'Ama',
        'lastName': 'Mensah',
        'otherNames': 'Akua',
      };
      final user = f.transport.serializers.deserializeWith(
        Account.serializer,
        initial,
      )!;
      f.reply = (request) {
        expect(request.path, '/v1/me');
        expect(request.method, 'PATCH');
        expect(bodyOf(request), {
          'firstName': 'Afia',
          'lastName': 'Mensah',
          'otherNames': 'Akua',
        });
        return jsonResponse({
          'data': {
            ...initial,
            'firstName': 'Afia',
            'displayName': 'Afia Akua Mensah',
          },
        });
      };
      await tester.binding.setSurfaceSize(const Size(430, 1200));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: PersonalInfoPage(client: f.api, initialUser: user),
        ),
      );
      expect(
        tester
            .widget<TextField>(
              find.byKey(const ValueKey('Other names (optional)')),
            )
            .controller!
            .text,
        'Akua',
      );
      FilledButton save() => tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Save changes'),
      );
      expect(save().onPressed, isNull);
      await tester.enterText(find.byKey(const ValueKey('First name')), '');
      await tester.pump();
      expect(save().onPressed, isNull);
      expect(find.text('Enter your first and last names.'), findsOneWidget);
      expect(f.requests, isEmpty);
      await tester.enterText(find.byKey(const ValueKey('First name')), 'Afia');
      await tester.pump();
      expect(save().onPressed, isNotNull);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('Discard name changes?'), findsOneWidget);
      await tester.tap(find.text('Keep editing'));
      await tester.pumpAndSettle();
      expect(f.requests, isEmpty);
      await tester.tap(find.text('Save changes'));
      await tester.pumpAndSettle();
      expect(f.requests, hasLength(1));
      expect(f.api.currentAccount!.displayName, 'Afia Akua Mensah');
    },
  );
  testWidgets(
    'forgot password requests a generic email and keeps the rider signed out',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      f.reply = (request) {
        expect(request.path, '/v1/auth/email/reset');
        expect(bodyOf(request), {'email': 'ama@example.com'});
        return jsonResponse({
          'data': {
            'message':
                'If a Trotxi account uses this email, we\u2019ve sent it a link to reset your password. Check your inbox and spam folder.',
          },
        });
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: PhonePasswordPage(client: f.api),
        ),
      );
      await tester.ensureVisible(find.text('Forgot password?'));
      await tester.tap(find.text('Forgot password?'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Use my verified email instead'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('only email an address you have verified'),
        findsOneWidget,
      );
      await tester.enterText(
        find.byType(TextFormField).first,
        'ama@example.com',
      );
      await tester.tap(find.text('Send reset link'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('If a Trotxi account uses this email'),
        findsOneWidget,
      );
      expect(f.requests.single.path, '/v1/auth/email/reset');
      expect(await f.store.getAccessToken(), isNull);
    },
  );
  testWidgets(
    'full-name entry requires first and last names rather than an alias',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await tester.binding.setSurfaceSize(const Size(430, 1000));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: FullNamePage(client: f.api, requiredForSignup: true),
        ),
      );
      await tester.tap(find.text('Save and continue'));
      await tester.pump();
      expect(find.text('Enter your first name'), findsOneWidget);
      expect(find.text('Enter your last name'), findsOneWidget);
      expect(f.requests, isEmpty);
    },
  );
}
