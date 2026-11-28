import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/public_information.dart';
import 'package:trotxi_commuter/core/auth/password_requirements.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/core/widgets/terms_acceptance.dart';

void main() {
  for (final dark in [false, true]) {
    for (final (width, scale) in [(320.0, 1.0), (390.0, 1.0), (320.0, 2.0)]) {
      testWidgets(
        'signup guidance fits phones width=$width dark=$dark scale=$scale',
        (tester) async {
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = Size(width, 844);
          addTearDown(tester.view.reset);
          final opened = <Uri>[];
          var accepted = false;
          await tester.pumpWidget(
            MaterialApp(
              theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
              home: MediaQuery(
                data: MediaQueryData(textScaler: TextScaler.linear(scale)),
                child: Scaffold(
                  body: SingleChildScrollView(
                    padding: const EdgeInsets.all(24),
                    child: StatefulBuilder(
                      builder: (context, setState) => Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const PasswordRequirements(
                            password: 'MorningTrip!8392',
                          ),
                          TermsAcceptance(
                            accepted: accepted,
                            onChanged: (value) =>
                                setState(() => accepted = value),
                            open: (uri) async {
                              opened.add(uri);
                              return true;
                            },
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
          expect(tester.takeException(), isNull);
          expect(find.byIcon(Icons.check_circle_rounded), findsNWidgets(5));
          for (final label in [
            'I agree to the Terms and Conditions',
            'Read our Privacy Notice.',
          ]) {
            final button = find.widgetWithText(TextButton, label);
            await tester.ensureVisible(button);
            expect(tester.getSize(button).height, greaterThanOrEqualTo(48));
            await tester.tap(button);
            await tester.pumpAndSettle();
            expect(
              accepted,
              isFalse,
              reason: 'Reading a policy is not consent',
            );
          }
          expect(opened, [
            TrotxiPublicInformation.terms,
            TrotxiPublicInformation.privacy,
          ]);
          await tester.ensureVisible(find.byType(Checkbox));
          await tester.tap(find.byType(Checkbox));
          await tester.pump();
          expect(accepted, isTrue);
          expect(tester.takeException(), isNull);
        },
      );
    }
  }
}
