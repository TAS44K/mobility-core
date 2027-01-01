// Rider-facing wording for the purchase wire enums. Shared by the activity
// feed in WalletTab and the purchase details sheet so a purchase reads the
// same in the list as it does when opened.

import 'package:flutter/material.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';

const paystackInstructions =
    'Pay with MoMo or card on Paystack. If you choose MoMo, approve the prompt on your phone. '
    'You are not charged until you confirm on Paystack.';
const checkPaymentFirst = 'Check your payment status before paying again.';

/// The plan the purchase bought.
String commutePlanLabel(String plan) => switch (plan) {
  'weekly' => 'Weekly',
  'biweekly' => 'Biweekly',
  'monthly' => 'Monthly',
  'annual' => 'Annual (previous plan)',
  _ => 'Commute',
};

String purchasePlanLabel(PurchasePlanEnum plan) =>
    plan == PurchasePlanEnum.annual
    ? 'Annual plan (previous)'
    : '${commutePlanLabel(plan.name)} plan';

String purchaseCashLabel(PurchaseCollectionStateEnum state) =>
    state == PurchaseCollectionStateEnum.successful
    ? 'Collected via Paystack'
    : 'Cash due';

bool purchaseActivating(
  PurchaseStateEnum state,
  PurchaseCollectionStateEnum? collectionState,
) =>
    collectionState == PurchaseCollectionStateEnum.successful &&
    (state == PurchaseStateEnum.awaitingPayment ||
        state == PurchaseStateEnum.processing);

/// Where the purchase itself stands.
String purchaseStateLabel(
  PurchaseStateEnum state, {
  PurchaseCollectionStateEnum? collectionState,
}) {
  if ((state == PurchaseStateEnum.failed ||
          state == PurchaseStateEnum.reviewRequired) &&
      collectionState == PurchaseCollectionStateEnum.successful) {
    return 'Payment received · Under review';
  }
  if (purchaseActivating(state, collectionState)) {
    return 'Payment received';
  }
  return switch (state) {
    PurchaseStateEnum.awaitingPayment => 'Awaiting payment',
    PurchaseStateEnum.processing => 'Payment processing',
    PurchaseStateEnum.fulfilled => 'Paid',
    PurchaseStateEnum.failed => 'Payment failed',
    PurchaseStateEnum.cancelled => 'Cancelled',
    PurchaseStateEnum.reviewRequired => 'Under review',
    _ => 'Purchase',
  };
}

/// Badge colour for a purchase state: settled green, dead red, in-flight amber.
Color purchaseStateColor(
  BuildContext context,
  PurchaseStateEnum state, {
  PurchaseCollectionStateEnum? collectionState,
}) {
  final colors = context.appColors;
  if (state == PurchaseStateEnum.failed &&
      collectionState == PurchaseCollectionStateEnum.successful) {
    return colors.warning;
  }
  return switch (state) {
    PurchaseStateEnum.fulfilled => colors.success,
    PurchaseStateEnum.failed || PurchaseStateEnum.cancelled => colors.error,
    _ => colors.warning,
  };
}

/// Keep payment instructions identical on Home, the waitlist and Payments.
String? purchaseGuidance(Purchase purchase) {
  final collected =
      purchase.collectionState == PurchaseCollectionStateEnum.successful;
  if (purchase.state == PurchaseStateEnum.fulfilled) {
    return 'Payment confirmed. Check Wallet for your coverage.';
  }
  if (purchase.state == PurchaseStateEnum.reviewRequired ||
      (purchase.state == PurchaseStateEnum.failed && collected)) {
    return collected
        ? 'We received your payment and are reviewing it. Please do not pay again.'
        : 'We are reviewing your payment. Please do not pay again.';
  }
  if (purchaseActivating(purchase.state, purchase.collectionState)) {
    return 'Activating your plan. Please do not pay again.';
  }
  if (purchase.state == PurchaseStateEnum.processing) {
    return 'We are confirming your payment. Please do not pay again.';
  }
  return null;
}
