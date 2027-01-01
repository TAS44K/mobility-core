import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/email_security_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';

import 'replacement_fixture.dart';

void main() {
  testWidgets(
    'Profile lets a phone rider fix a pending email and keeps verified addresses read-only',
    (tester) async {
      final f = Fixture();
      addTearDown(f.api.dispose);
      await f.signedIn();
      var address = 'typo@example.com';
      var verified = false;
      f.reply = (r) {
        if (r.path == '/v1/me/email-access') {
          return jsonResponse({
            'data': {
              'email': address,
              'passwordEnabled': true,
              'emailVerified': verified,
            },
          });
        }
        if (r.path == '/v1/me/email-access/verify') {
          return jsonResponse({
            'data': {
              'message': 'Wait a minute before requesting another link.',
            },
          });
        }
        if (r.path == '/v1/me/email-access/link') {
          final next = bodyOf(r)['email'] as String;
          if (next == 'taken@example.com') {
            return jsonResponse({
              'error': {
                'code': 'email_unavailable',
                'message': 'Address already in use.',
              },
            }, 409);
          }
          address = next;
          return jsonResponse({
            'data': {'message': 'Check your inbox.'},
          });
        }
        throw StateError('Unexpected path');
      };
      f.api.currentAccount = wire.Account(
        (b) => b
          ..id = 'ama'
          ..displayName = 'Ama'
          ..phone = '0241234567'
          ..role = wire.AccountRoleEnum.commuter
          ..createdAt = DateTime.utc(2026),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: EmailSecurityPage(
            client: f.api,
            section: EmailSecuritySection.email,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Verification needed'), findsOneWidget);
      await tester.tap(find.text('Edit email'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'typo');
      await tester.tap(find.text('Save email'));
      await tester.pumpAndSettle();
      expect(find.text('Enter a valid email address.'), findsOneWidget);
      await tester.enterText(find.byType(TextFormField), 'taken@example.com');
      await tester.tap(find.text('Save email'));
      await tester.pumpAndSettle();
      expect(find.text('Address already in use.'), findsOneWidget);
      expect(address, 'typo@example.com');
      await tester.enterText(find.byType(TextFormField), 'fixed@example.com');
      await tester.tap(find.text('Save email'));
      await tester.pumpAndSettle();
      expect(find.text('fixed@example.com'), findsOneWidget);
      expect(find.text('Verification needed'), findsOneWidget);
      expect(find.textContaining('Check your inbox.'), findsOneWidget);
      expect(f.requests.where((r) => r.path.endsWith('/link')), hasLength(2));
      await tester.tap(find.text('Send email verification link'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Wait a minute'), findsOneWidget);
      expect(find.textContaining('Check your inbox.'), findsNothing);
      verified = true;
      await tester.tap(find.text("I've verified my email"));
      await tester.pumpAndSettle();
      expect(find.text('Verified'), findsOneWidget);
      expect(find.text('Edit email'), findsNothing);
      expect(find.text('Send email verification link'), findsNothing);
    },
  );

  testWidgets('contact status refreshes manually and when the app resumes', (
    tester,
  ) async {
    final fixture = Fixture();
    addTearDown(fixture.api.dispose);
    await fixture.signedIn();
    var reads = 0;
    fixture.reply = (request) {
      if (request.path == '/v1/me/email-access') {
        reads++;
        return jsonResponse({
          'data': {
            'email': 'ama@example.com',
            'passwordEnabled': true,
            'emailVerified': reads >= 3,
          },
        });
      }
      return jsonResponse({
        'error': {'code': 'not_found', 'message': 'Unexpected route'},
      }, 404);
    };

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: EmailSecurityPage(client: fixture.api),
      ),
    );
    await tester.pumpAndSettle();
    expect(reads, 1);
    expect(find.text("I've verified my email"), findsOneWidget);

    await tester.tap(find.text("I've verified my email"));
    await tester.pumpAndSettle();
    expect(reads, 2);
    expect(find.text("I've verified my email"), findsOneWidget);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(reads, 3);
    expect(
      find.text('Contact email verified. You can use it for account recovery.'),
      findsOneWidget,
    );
    expect(find.text("I've verified my email"), findsNothing);
  });
}
