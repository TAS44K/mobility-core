import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/biometric_unlock.dart';
import 'package:trotxi_client/scoped_token_store.dart';

import 'replacement_fixture.dart';

void main() {
  const privateContent = 'Private itinerary';
  const scope = 'test';
  ScopedTokenStore storeFor(MemoryStorage storage) => ScopedTokenStore(
    scope: SessionScope(
      baseUrl: 'https://example.test',
      app: 'commuter',
      realm: scope,
    ),
    storage: storage,
  );

  Widget app(ScopedTokenStore store, Future<bool> Function() authenticate) =>
      MaterialApp(
        home: BiometricUnlockGate(
          store: store,
          signedIn: true,
          onSignOut: () async {},
          authenticate: authenticate,
          child: const Scaffold(
            body: Column(
              children: [Text(privateContent), BiometricUnlockSetting()],
            ),
          ),
        ),
      );

  testWidgets(
    'optional biometrics protect a restored session and re-lock on pause',
    (tester) async {
      final storage = MemoryStorage();
      final current = storeFor(storage);
      await current.saveTokens(accessToken: 'access', refreshToken: 'refresh');
      var accepted = false;
      var prompts = 0;
      Future<bool> authenticate() async {
        prompts++;
        return accepted;
      }

      await tester.pumpWidget(app(current, authenticate));
      await tester.pumpAndSettle();
      expect(find.text(privateContent), findsOneWidget);
      expect(prompts, 0);

      await tester.tap(find.byType(Switch));
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(find.byType(Switch)).value, isFalse);

      accepted = true;
      await tester.tap(find.byType(Switch));
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(find.byType(Switch)).value, isTrue);

      final restored = storeFor(storage);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpWidget(app(restored, authenticate));
      await tester.pumpAndSettle();
      expect(find.text(privateContent), findsNothing);
      expect(find.text('Unlock Trotxi'), findsOneWidget);

      accepted = false;
      await tester.tap(find.text('Use biometrics'));
      await tester.pumpAndSettle();
      expect(find.text(privateContent), findsNothing);
      expect(
        find.text('Could not unlock. Try again or sign in.'),
        findsOneWidget,
      );

      accepted = true;
      await tester.tap(find.text('Use biometrics'));
      await tester.pumpAndSettle();
      expect(find.text(privateContent), findsOneWidget);

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.text(privateContent), findsNothing);
    },
  );
}
