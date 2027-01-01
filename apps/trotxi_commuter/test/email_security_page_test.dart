import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/email_security_page.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart' show CommuterStage;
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

  for (final refused in [false, true]) {
    testWidgets(
      refused
          ? 'a refused email edit offers a new sign-in'
          : 'an older session is asked to sign in before typing an email',
      (tester) async {
        final f = Fixture();
        addTearDown(f.api.dispose);
        await f.signedIn();
        final previous = f.reply;
        f.reply = (r) => switch (r.path) {
          '/v1/me/email-access' => jsonResponse({
            'data': {
              'email': 'typo@example.com',
              'passwordEnabled': true,
              'emailVerified': false,
            },
          }),
          '/v1/me/email-access/link' => jsonResponse({
            'error': {
              'code': 'recent_signin_required',
              'message': 'Sign in again before changing your sign-in methods.',
            },
          }, 403),
          '/v1/me' => jsonResponse({
            'data': {...account(), 'phone': '0241234567'},
          }),
          _ => previous(r),
        };
        final loading = f.api.load();
        await tester.pump(Duration.zero);
        await tester.pumpAndSettle();
        await loading;
        expect(f.api.signedInRecently, isFalse);
        if (refused) {
          // The app believes the sign-in is recent. The server disagrees.
          final restored = f.api.currentAccount!;
          await f.signedIn();
          f.api.currentAccount = restored;
          expect(f.api.signedInRecently, isTrue);
        }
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
        expect(
          tester.getTopLeft(find.textContaining('Verify your email')).dy,
          lessThan(100),
          reason: 'content starts under the title',
        );
        for (final label in [
          'Edit email',
          'Send email verification link',
          "I've verified my email",
        ]) {
          expect(
            tester.getTopLeft(find.text(label)).dx,
            closeTo(
              tester.getTopLeft(find.textContaining('Verify your email')).dx,
              0.5,
            ),
            reason: label,
          );
        }
        await tester.tap(find.text('Edit email'));
        await tester.pumpAndSettle();
        if (refused) {
          await tester.enterText(
            find.byType(TextFormField),
            'fixed@example.com',
          );
          await tester.tap(find.text('Save email'));
          await tester.pumpAndSettle();
        }
        expect(find.byType(TextFormField), findsNothing);
        expect(find.textContaining('within 15 minutes'), findsOneWidget);
        expect(
          f.requests.where((r) => r.path.endsWith('/link')),
          hasLength(refused ? 1 : 0),
        );

        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();
        expect(f.api.currentAccount, isNotNull, reason: 'Cancel stays in');

        await tester.tap(find.text('Edit email'));
        await tester.pumpAndSettle();
        if (refused) {
          await tester.enterText(
            find.byType(TextFormField),
            'fixed@example.com',
          );
          await tester.tap(find.text('Save email'));
          await tester.pumpAndSettle();
        }
        await tester.tap(find.widgetWithText(FilledButton, 'Sign in again'));
        await tester.pumpAndSettle();
        expect(f.api.stage.value, CommuterStage.signedOut);
        expect(f.api.authNotice, contains('edit your email in Profile'));

        await f.signedIn();
        f.api.completeSignIn(
          wire.Account(
            (b) => b
              ..id = 'ama'
              ..displayName = 'Ama'
              ..role = wire.AccountRoleEnum.commuter
              ..createdAt = DateTime.utc(2026),
          ),
        );
        expect(f.api.authNotice, isNull, reason: 'shown once');
        expect(f.api.signedInRecently, isTrue);
      },
    );
  }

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
