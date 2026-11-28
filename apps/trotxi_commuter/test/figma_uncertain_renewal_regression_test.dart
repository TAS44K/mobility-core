import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/wallet_tab.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'figma_home_test.dart' show membership;
import 'replacement_fixture.dart';

void main() {
  testWidgets(
    'review: authoritative recovery after uncertain save refreshes wallet',
    (tester) async {
      final f = Fixture();
      f.transport.dio.interceptors.removeWhere(
        (i) => i is wire.AuthInterceptor,
      );
      addTearDown(f.api.dispose);
      bool enabled = true;
      f.reply = (r) {
        if (r.path == '/v1/me/membership') {
          final m = membership();
          final coverage = Map<String, Object?>.from(m['coverage']! as Map);
          coverage['renewalMode'] = enabled ? 'automatic' : 'manual';
          return jsonResponse({
            'data': {...m, 'coverage': coverage},
          });
        }
        if (r.path == '/v1/me/purchases') return jsonResponse(page([]));
        if (r.path == '/v1/me/auto-renewal') {
          if (r.method != 'GET') {
            enabled = false;
            throw DioException(
              requestOptions: r,
              type: DioExceptionType.connectionError,
            );
          }
          return jsonResponse({
            'data': {
              'enabled': enabled,
              'upcoming': null,
              'card': {
                'brand': 'Visa',
                'last4': '4838',
                'expMonth': 12,
                'expYear': 2030,
              },
            },
          });
        }
        return jsonResponse({
          'error': {'code': 'not_found', 'message': 'No fixture'},
        }, 404);
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: WalletTab(client: f.api),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Automatic renewal'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('Card auto-renewal'), 150);
      await tester.tap(find.text('Card auto-renewal'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Turn off auto-renewal'), 150);
      await tester.tap(find.text('Turn off auto-renewal'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Turn off').last);
      await tester.pumpAndSettle();
      expect(enabled, isFalse);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Manual renewal'), findsOneWidget);
      expect(
        f.requests.where((r) => r.path == '/v1/me/membership'),
        hasLength(2),
      );
      await tester.pumpWidget(const SizedBox());
    },
  );
}
