import 'package:trotxi_client/commuter_checkout.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'purchase_labels.dart';

/// The application stays open during activation and manual review. Only the
/// linked purchase can tell us whether the rider still needs to pay.
Future<Purchase?> linkedPurchase(
  CommuterApi client,
  StandbyApplication? application,
) async {
  final id = application?.offer?.purchaseId;
  if (id == null || id.isEmpty) return null;
  try {
    final result = await client.purchase(id);
    return result.id == id ? result : null;
  } on TrotxiException {
    // An unavailable status must never be treated as evidence of money due.
    return null;
  }
}

typedef StandbyPayment = ({String title, String message, bool payable});

StandbyPayment standbyPayment(Purchase? purchase) {
  if (purchase == null) {
    return (
      title: 'Payment status unavailable',
      message: 'Check Payments before trying again.',
      payable: false,
    );
  }
  final payable = paystackCheckoutUri(purchase, DateTime.now()) != null;
  return (
    title: purchaseStateLabel(
      purchase.state,
      collectionState: purchase.collectionState,
    ),
    message:
        purchaseGuidance(purchase) ??
        (payable
            ? 'You can finish paying from your payment history.'
            : 'Check Payments for details.'),
    payable: payable,
  );
}
