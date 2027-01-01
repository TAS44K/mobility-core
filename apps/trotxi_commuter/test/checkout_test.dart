import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/checkout_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_theme.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Payments/purchase_details_sheet.dart';
import 'replacement_fixture.dart';

const _paystack =
    'Pay with MoMo or card on Paystack. If you choose MoMo, approve the prompt on your phone. '
    'You are not charged until you confirm on Paystack.';
const _check = 'Check your payment status before paying again.';

void main() {
  late Fixture f;
  late List<Uri> launched;
  late String state, collection, url;
  late int amount;
  late bool launchWorks, empty;
  Map<String, Object?> purchase() => {
    'id': 'old-purchase',
    'plan': 'monthly',
    'state': state,
    'collectionState': collection,
    'price': {'amountMinor': 26400, 'currency': 'GHS'},
    'appliedCredit': {'amountMinor': 1980, 'currency': 'GHS'},
    'cashDue': {'amountMinor': amount, 'currency': 'GHS'},
    'checkout': {'url': url, 'expiresAt': null},
    'billingPeriodId': state == 'fulfilled' ? 'period' : null,
    'failureCode': null,
    'createdAt': '2025-01-01T00:00:00Z',
  };
  Future<void> drain(
    WidgetTester tester,
    Future<void> Function() action, {
    Finder? until,
  }) async {
    await tester.runAsync(() async {
      await action();
      for (var i = 0; i < 100; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 20));
        await tester.pump();
        if (until != null
            ? until.evaluate().isNotEmpty
            : find.byType(LinearProgressIndicator).evaluate().isEmpty) {
          break;
        }
      }
    });
    if (until != null) expect(until, findsOneWidget);
    await tester.pumpAndSettle();
  }

  Future<void> pump(
    WidgetTester tester, {
    bool noPurchases = false,
    String? unsafeUrl,
    bool launchOnOpen = false,
  }) async {
    state = 'awaiting_payment';
    collection = 'pending';
    amount = 24420;
    url = unsafeUrl ?? 'https://checkout.paystack.com/test-only';
    launchWorks = true;
    empty = noPurchases;
    launched = [];
    await tester.binding.setSurfaceSize(const Size(430, 932));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await drain(tester, () async {
      f = Fixture();
      await f.signedIn();
      f.reply = (o) => switch (o.path) {
        '/v1/me' => jsonResponse({'data': account()}),
        '/v1/me/purchases/old-purchase' ||
        '/v1/me/purchases/old-purchase/verify-payment' => jsonResponse({
          'data': purchase(),
        }),
        _ => jsonResponse(page(empty ? [] : [purchase()])),
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: CheckoutPage(
            client: f.api,
            initialPurchase: launchOnOpen
                ? f.transport.serializers.deserializeWith(
                    wire.Purchase.serializer,
                    purchase(),
                  )
                : null,
            openCheckout: (uri) async {
              launched.add(uri);
              return launchWorks;
            },
          ),
        ),
      );
    });
  }

  Future<void> pay(WidgetTester tester) async {
    final button = find.textContaining('Continue to Paystack');
    await tester.ensureVisible(button);
    await drain(tester, () => tester.tap(button));
  }

  Future<void> finish(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    f.api.dispose();
  }

  testWidgets(
    'restart discovery finds old payment; browser return never declares it paid',
    (tester) async {
      await pump(tester);
      expect(find.text('Monthly plan'), findsOneWidget);
      expect(find.text('1 Jan 2025'), findsOneWidget);
      expect(find.text(_paystack), findsOneWidget);
      expect(find.text(_check), findsNothing);
      expect(
        tester.getTopLeft(find.text(_paystack)).dy,
        lessThan(
          tester.getTopLeft(find.textContaining('Continue to Paystack')).dy,
        ),
      );
      expect(find.textContaining('old-purchase'), findsNothing);
      expect(find.text('View payment'), findsOneWidget);
      expect(find.text('Prepare checkout'), findsNothing);
      expect(f.requests.last.queryParameters.containsKey('fromDate'), isFalse);
      await pay(tester);
      expect(
        launched.single.toString(),
        'https://checkout.paystack.com/test-only',
      );
      expect(find.text('Awaiting payment'), findsOneWidget);
      expect(find.textContaining('Payment confirmed'), findsNothing);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await drain(tester, () async {
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
      });
      expect(find.textContaining('Payment confirmed'), findsNothing);
      expect(find.text(_check), findsOneWidget);
      expect(
        tester.getSemantics(find.text(_check)).flagsCollection.isLiveRegion,
        isTrue,
      );
      final verify = f.requests.where((r) => r.method == 'POST').single;
      expect(verify.path, '/v1/me/purchases/old-purchase/verify-payment');
      expect(verify.data, isNull);
      state = 'processing';
      collection = 'successful';
      await drain(
        tester,
        () => tester.tap(find.text('Refresh payment status')),
      );
      expect(find.text('Payment received'), findsOneWidget);
      expect(find.text(_check), findsNothing);
      expect(find.text(_paystack), findsNothing);
      expect(find.textContaining('Activating your plan'), findsOneWidget);
      expect(find.textContaining('Please do not pay again'), findsOneWidget);
      expect(find.textContaining('Continue to Paystack'), findsNothing);
      state = 'fulfilled';
      await drain(
        tester,
        () => tester.tap(find.text('Refresh payment status')),
      );
      expect(find.textContaining('Payment confirmed'), findsOneWidget);
      expect(
        f.requests.where((r) => r.method == 'POST').map((r) => r.path),
        everyElement('/v1/me/purchases/old-purchase/verify-payment'),
      );
      await finish(tester);
    },
  );
  testWidgets(
    'accepting an offer checks Paystack as soon as the rider returns',
    (tester) async {
      await pump(tester, launchOnOpen: true);
      expect(launched, hasLength(1));
      final previousReply = f.reply;
      f.reply = (request) {
        if (request.path.endsWith('/verify-payment')) {
          collection = 'successful';
        }
        return previousReply(request);
      };
      await drain(tester, () async {
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
      }, until: find.text('Payment received'));
      expect(find.textContaining('Activating your plan'), findsOneWidget);
      expect(find.textContaining('Continue to Paystack'), findsNothing);
      state = 'fulfilled';
      await drain(
        tester,
        () => tester.pump(const Duration(seconds: 2)),
        until: find.text('Paid'),
      );
      expect(f.api.membershipRevision.value, 1);
      expect(
        f.requests.where((request) => request.method == 'POST'),
        hasLength(1),
      );
      await finish(tester);
    },
  );
  testWidgets('return with failed verification keeps the payment warning', (
    tester,
  ) async {
    await pump(tester, launchOnOpen: true);
    final reply = f.reply;
    f.reply = (request) => request.path.endsWith('/verify-payment')
        ? throw const wire.OfflineException()
        : reply(request);
    await drain(tester, () async {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    });
    expect(find.text(_check), findsOneWidget);
    expect(launched, hasLength(1));
    expect(find.text('Paid'), findsNothing);
    await finish(tester);
  });

  testWidgets('checking the payment is the main button after Paystack', (
    tester,
  ) async {
    await pump(tester);
    expect(find.text('Check payment status'), findsNothing);
    await pay(tester);
    Future<void> back() => drain(tester, () async {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    });
    await back();
    final check = find.widgetWithText(FilledButton, 'Check payment status');
    final again = find.widgetWithText(
      OutlinedButton,
      'Continue to Paystack · GHS 244.20',
    );
    expect(tester.getTopLeft(check).dy, lessThan(tester.getTopLeft(again).dy));
    await tester.ensureVisible(check);
    await drain(tester, () => tester.tap(check));
    expect(f.requests.where((r) => r.method == 'POST'), hasLength(2));
    expect(launched, hasLength(1));
    for (final ended in ['cancelled', 'failed']) {
      state = ended;
      collection = 'failed';
      await drain(
        tester,
        () => tester.tap(find.text('Refresh payment status')),
      );
      expect(find.text(_check), findsNothing, reason: ended);
      expect(check, findsNothing, reason: ended);
    }
    await finish(tester);
  });

  testWidgets(
    'returning with a payment under review keeps the stronger warning',
    (tester) async {
      await pump(tester, launchOnOpen: true);
      state = 'review_required';
      collection = 'successful';
      await drain(tester, () async {
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
      });
      expect(find.textContaining('Please do not pay again'), findsOneWidget);
      expect(find.text(_check), findsNothing);
      expect(find.text(_paystack), findsNothing);
      expect(find.textContaining('Continue to Paystack'), findsNothing);
      expect(launched, hasLength(1));
      await finish(tester);
    },
  );

  testWidgets('only the checkout that opened gets the return reminder', (
    tester,
  ) async {
    await pump(tester);
    final reply = f.reply;
    f.reply = (request) => request.path == '/v1/me/purchases'
        ? jsonResponse(
            page([
              purchase(),
              {...purchase(), 'id': 'different'},
            ]),
          )
        : reply(request);
    await tester.binding.setSurfaceSize(const Size(430, 1600));
    await pay(tester);
    await drain(tester, () async {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    });
    expect(find.text(_paystack), findsNWidgets(2));
    expect(find.text(_check), findsOneWidget);
    expect(
      tester.getTopLeft(find.text(_check)).dy,
      lessThan(tester.getTopLeft(find.text(_paystack).first).dy),
    );
    expect(launched, hasLength(1));
    await finish(tester);
  });

  testWidgets('a payable sheet shows the instructions before its action', (
    tester,
  ) async {
    await pump(tester);
    await drain(tester, () async {
      showPurchaseDetailsSheet(
        tester.element(find.byType(CheckoutPage)),
        client: f.api,
        purchaseId: 'old-purchase',
        onContinue: (_) async {},
      );
    }, until: find.text('Payment reference for support'));
    final sheet = find.byType(BottomSheet);
    final guide = find.descendant(of: sheet, matching: find.text(_paystack));
    final button = find.descendant(
      of: sheet,
      matching: find.textContaining('Continue to Paystack'),
    );
    expect(tester.getTopLeft(guide).dy, lessThan(tester.getTopLeft(button).dy));
    expect(launched, isEmpty);
    await finish(tester);
  });

  testWidgets('opening failure leaves purchase visible and retryable', (
    tester,
  ) async {
    await pump(tester);
    launchWorks = false;
    await pay(tester);
    expect(find.textContaining('Could not open Paystack'), findsOneWidget);
    expect(find.text(_check), findsNothing);
    expect(find.text('Monthly plan'), findsOneWidget);
    expect(find.textContaining('old-purchase'), findsNothing);
    expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
    await finish(tester);
  });
  testWidgets('collected payment needing Ops review is not labelled failed', (
    tester,
  ) async {
    await pump(tester);
    state = 'failed';
    collection = 'successful';
    await drain(tester, () => tester.tap(find.text('Refresh payment status')));
    expect(find.text('Payment received · Under review'), findsOneWidget);
    expect(find.text('Payment failed'), findsNothing);
    expect(find.textContaining('Please do not pay again'), findsOneWidget);
    expect(find.textContaining('Continue to Paystack'), findsNothing);
    await finish(tester);
  });
  testWidgets('collected payment awaiting fulfilment is not shown as due', (
    tester,
  ) async {
    await pump(tester);
    collection = 'successful';
    await drain(tester, () => tester.tap(find.text('Refresh payment status')));
    expect(find.text('Payment received'), findsOneWidget);
    expect(find.text('Collected via Paystack'), findsOneWidget);
    expect(find.textContaining('Please do not pay again'), findsOneWidget);
    expect(find.textContaining('Continue to Paystack'), findsNothing);
    await finish(tester);
  });
  testWidgets('closing fresh details refreshes a changed collection state', (
    tester,
  ) async {
    await pump(tester);
    final previousReply = f.reply;
    f.reply = (request) => request.path == '/v1/me/purchases/old-purchase'
        ? jsonResponse({'data': purchase()})
        : previousReply(request);
    collection = 'successful';
    await tester.ensureVisible(find.text('View payment'));
    await drain(
      tester,
      () => tester.tap(find.text('View payment')),
      until: find.text('Payment reference for support'),
    );
    expect(find.text('Payment received'), findsWidgets);
    expect(find.text('1 Jan 2025, 12:00 AM'), findsOneWidget);
    await tester.ensureVisible(find.text('Close'));
    await drain(tester, () => tester.tap(find.text('Close')));
    expect(find.text('Payment received'), findsOneWidget);
    expect(find.text('Collected via Paystack'), findsOneWidget);
    expect(find.textContaining('Continue to Paystack'), findsNothing);
    await finish(tester);
  });
  testWidgets(
    'changed server amount requires new consent instead of opening an old quote',
    (tester) async {
      await pump(tester);
      amount = 24500;
      await pay(tester);
      expect(launched, isEmpty);
      expect(find.textContaining('amounts changed'), findsOneWidget);
      expect(find.text('GHS 245.00'), findsOneWidget);
      await finish(tester);
    },
  );
  testWidgets('unsafe checkout URL is never offered', (tester) async {
    await pump(
      tester,
      unsafeUrl: 'https://checkout.paystack.com.attacker.test/x',
    );
    expect(find.textContaining('Continue to Paystack'), findsNothing);
    expect(
      find.textContaining('The payment link is unavailable'),
      findsOneWidget,
    );
    expect(launched, isEmpty);
    expect(find.text(_paystack), findsNothing);
    await finish(tester);
  });
  testWidgets('details show support action without database ids', (
    tester,
  ) async {
    await pump(tester);
    state = 'fulfilled';
    collection = 'successful';
    final previousReply = f.reply;
    f.reply = (request) => request.path == '/v1/me/purchases/old-purchase'
        ? jsonResponse({'data': purchase()})
        : previousReply(request);
    await drain(tester, () => tester.tap(find.text('Refresh payment status')));
    await tester.ensureVisible(find.text('View payment'));
    await drain(
      tester,
      () => tester.tap(find.text('View payment')),
      until: find.text('Payment reference for support'),
    );
    expect(find.text('Payment reference for support'), findsOneWidget);
    await tester.ensureVisible(find.text('Payment reference for support'));
    await tester.tap(find.text('Payment reference for support'));
    await tester.pumpAndSettle();
    expect(find.text('Copy reference for support'), findsOneWidget);
    expect(find.text('Billing period'), findsNothing);
    expect(find.text('period'), findsNothing);
    expect(find.textContaining('old-purchase'), findsNothing);
    await finish(tester);
  });
  testWidgets(
    'new checkout directs riders to Ops offers without a direct purchase form',
    (tester) async {
      await pump(tester, noPurchases: true);
      expect(find.text('Prepare checkout'), findsNothing);
      expect(find.text('Waitlist & offers'), findsOneWidget);
      expect(f.requests.where((r) => r.method == 'POST'), isEmpty);
      await finish(tester);
    },
  );
}
