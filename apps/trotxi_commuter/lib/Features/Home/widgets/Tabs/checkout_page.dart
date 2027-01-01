import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/money_format.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:intl/intl.dart';
import '../Payments/payment_time.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:trotxi_client/commuter_checkout.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Payments/purchase_details_sheet.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Payments/purchase_labels.dart';
import 'standby_page.dart';

Future<bool> openPaystackCheckout(Uri uri) =>
    launchUrl(uri, mode: LaunchMode.externalApplication);

/// Returning from Paystack asks the backend to verify the owned purchase.
class CheckoutPage extends StatefulWidget {
  const CheckoutPage({
    super.key,
    required this.client,
    this.initialPurchase,
    this.openCheckout = openPaystackCheckout,
  });
  final CommuterApi client;
  final wire.Purchase? initialPurchase;
  final Future<bool> Function(Uri) openCheckout;
  @override
  State<CheckoutPage> createState() => _CheckoutPageState();
}

class _CheckoutPageState extends State<CheckoutPage>
    with WidgetsBindingObserver {
  CommuterCheckout? _checkout;
  bool _busy = true, _refreshWhenIdle = false;
  String? _error;
  String? _checkoutPurchaseId, _verifyOnResume;
  // Keep the reminder tied to the purchase that opened the browser.
  // Only the server can confirm payment.
  final Set<String> _returnedPurchases = {};
  Timer? _activationRefresh;
  int _load = 0;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_start());
  }

  Future<void> _start() async {
    await _recover();
    final purchase = widget.initialPurchase;
    if (mounted && purchase != null && _error == null) {
      await _pay(purchase);
    }
  }

  @override
  void dispose() {
    _load++;
    _activationRefresh?.cancel();
    _checkout?.dispose();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      if (_busy) {
        _refreshWhenIdle = true;
      } else {
        unawaited(_refreshPayment());
      }
    }
  }

  Future<void> _work(Future<void> Function() action) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (e) {
      if (mounted) {
        setState(
          () => _error = e is TrotxiException
              ? e.message
              : 'Could not complete checkout. Your saved request has not been discarded. Retry or contact our team.',
        );
      }
    } finally {
      if (mounted) {
        setState(() => _busy = false);
        if (_refreshWhenIdle) {
          _refreshWhenIdle = false;
          unawaited(_refreshPayment());
        }
      }
    }
  }

  Future<void> _recover() async {
    final attempt = ++_load;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final checkout = _checkout ?? await CommuterCheckout.open(widget.client);
      if (!mounted || attempt != _load) {
        if (_checkout != checkout) checkout.dispose();
        return;
      }
      _checkout = checkout;
      await checkout.recover();
    } catch (e) {
      if (mounted && attempt == _load) {
        _error = e is TrotxiException
            ? e.message
            : 'Could not recover checkout. Please retry before starting another purchase.';
      }
    } finally {
      if (mounted && attempt == _load) {
        setState(() => _busy = false);
        if (_refreshWhenIdle) {
          _refreshWhenIdle = false;
          unawaited(_refreshPayment());
        }
      }
    }
  }

  Future<void> _refreshPayment({bool manual = false, String? purchaseId}) {
    final target =
        purchaseId ??
        _verifyOnResume ??
        (manual
            ? _checkoutPurchaseId ??
                  _checkout?.purchases
                      .where(
                        (purchase) =>
                            purchaseActivating(
                              purchase.state,
                              purchase.collectionState,
                            ) ||
                            (purchaseUnresolved(purchase) &&
                                purchase.checkout != null),
                      )
                      .firstOrNull
                      ?.id
            : null);
    if (_verifyOnResume case final id?) _returnedPurchases.add(id);
    _verifyOnResume = null;
    if (target == null) return _recover();
    return _work(() async {
      final result = await _checkout!.refreshPayment(target, verify: true);
      if (!mounted) return;
      if (result.state == wire.PurchaseStateEnum.fulfilled) {
        widget.client.membershipRevision.value++;
      } else if (purchaseActivating(result.state, result.collectionState)) {
        _activationRefresh?.cancel();
        _activationRefresh = Timer(const Duration(seconds: 2), () {
          unawaited(
            _work(() async {
              final refreshed = await _checkout!.refreshPayment(target);
              if (mounted &&
                  refreshed.state == wire.PurchaseStateEnum.fulfilled) {
                widget.client.membershipRevision.value++;
              }
            }),
          );
        });
      }
    });
  }

  Future<void> _pay(wire.Purchase shown) => _work(() async {
    final generation = widget.client.sessionGeneration;
    // A URL rendered earlier may now be expired, paid or under review.
    await _checkout!.recover();
    final rows = _checkout!.purchases.where((p) => p.id == shown.id);
    if (rows.length != 1) {
      throw const ApiException(
        409,
        'Purchase is no longer available. Refresh.',
      );
    }
    final current = rows.single;
    final target = paystackCheckoutUri(current, DateTime.now());
    if (target == null) {
      throw const ApiException(
        409,
        'This purchase cannot open checkout now. Check its status or contact our team.',
      );
    }
    // If the quote changes unexpectedly, require another explicit tap on the
    // newly displayed amount instead of launching against the old consent.
    if (current.cashDue != shown.cashDue ||
        current.price != shown.price ||
        current.appliedCredit != shown.appliedCredit) {
      throw const ApiException(
        409,
        'Purchase amounts changed. Review them before continuing.',
      );
    }
    widget.client.ensureSession(generation);
    if (!mounted) return;
    _checkoutPurchaseId = current.id;
    _verifyOnResume = current.id;
    try {
      if (!await widget.openCheckout(target)) {
        throw const ApiException(
          0,
          'Could not open Paystack. Your purchase is saved. Try opening it again.',
        );
      }
    } catch (_) {
      _verifyOnResume = null;
      rethrow;
    }
  });
  Future<void> _showDetails(wire.Purchase purchase) async {
    final latest = await showPurchaseDetailsSheet(
      context,
      client: widget.client,
      purchaseId: purchase.id,
    );
    if (mounted &&
        latest != null &&
        (latest.state != purchase.state ||
            latest.collectionState != purchase.collectionState)) {
      await _recover();
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final checkout = _checkout;
    final unresolved = checkout?.purchases.any(purchaseUnresolved) ?? false;
    final saved = checkout?.intent;
    return Scaffold(
      appBar: CommuterDetailBar(title: const Text('Payments')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: ListView(
              padding: const AppPageInsets(),
              children: [
                Text(
                  'Your payments',
                  style: AppTypography.pageHeading.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Every payment, easy to find.',
                  style: AppTypography.body.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
                const SizedBox(height: 20),
                if (_busy) ...[
                  const LinearProgressIndicator(),
                  const SizedBox(height: 16),
                ],
                if (_error != null) ...[
                  _messageCard(
                    context,
                    icon: Icons.error_outline_rounded,
                    message: _error!,
                    accent: colors.error,
                  ),
                  const SizedBox(height: 16),
                ],
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    onPressed: _busy
                        ? null
                        : () => _refreshPayment(manual: true),
                    icon: const Icon(Icons.refresh_rounded, size: 18),
                    label: const Text('Refresh payment status'),
                  ),
                ),
                if (saved != null) ...[
                  const SizedBox(height: 18),
                  _savedCheckoutCard(context, checkout!),
                ],
                if (checkout != null) ...[
                  const SizedBox(height: 28),
                  Text(
                    'Payment history',
                    style: AppTypography.title.copyWith(
                      color: colors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (checkout.purchases.isEmpty)
                    _messageCard(
                      context,
                      icon: Icons.receipt_long_outlined,
                      message:
                          'No payments yet. Offers you accept will appear here.',
                      accent: colors.actionSecondary,
                    )
                  else
                    for (final p in checkout.purchases) ...[
                      _purchaseCard(context, p),
                      const SizedBox(height: 12),
                    ],
                  if (saved == null && !unresolved && _error == null) ...[
                    const SizedBox(height: 16),
                    _newPlanCard(context),
                  ],
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _savedCheckoutCard(BuildContext context, CommuterCheckout checkout) {
    final colors = context.appColors;
    final offer = checkout.intent?.applicationId != null;
    return _surfaceCard(
      context,
      children: [
        Icon(Icons.bookmark_added_outlined, color: colors.actionSecondary),
        const SizedBox(height: 10),
        Text(
          offer ? 'Payment link unavailable' : 'Checkout saved',
          style: AppTypography.title.copyWith(color: colors.textPrimary),
        ),
        const SizedBox(height: 4),
        Text(
          offer
              ? 'Try again to get a link for this offer. You will still need to confirm payment on Paystack.'
              : 'Pick up where you left off. We will check the same purchase before you pay.',
          style: AppTypography.bodySmall.copyWith(color: colors.textSecondary),
        ),
        const SizedBox(height: 14),
        OutlinedButton(
          onPressed: _busy ? null : () => _work(() async => checkout.retry()),
          child: Text(offer ? 'Retry payment link' : 'Resume saved checkout'),
        ),
      ],
    );
  }

  Widget _purchaseCard(BuildContext context, wire.Purchase purchase) {
    final colors = context.appColors;
    final stateColor = purchaseStateColor(
      context,
      purchase.state,
      collectionState: purchase.collectionState,
    );
    final terms = purchase.offerTerms;
    final payable = paystackCheckoutUri(purchase, DateTime.now()) != null;
    // The rider may already have paid, so checking comes before paying again.
    // A cancelled or failed payment has nothing left to check.
    final checkFirst =
        _returnedPurchases.contains(purchase.id) &&
        purchaseUnresolved(purchase);
    final guidance =
        purchaseGuidance(purchase) ?? (checkFirst ? checkPaymentFirst : null);
    final continueLabel = Text(
      'Continue to Paystack · ${purchase.cashDue.formatted}',
      textAlign: TextAlign.center,
    );
    final onContinue = _busy ? null : () => _pay(purchase);
    final activating = purchaseActivating(
      purchase.state,
      purchase.collectionState,
    );
    final confirming =
        activating || purchase.state == wire.PurchaseStateEnum.processing;
    return _surfaceCard(
      context,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: colors.backgroundSubtle,
                borderRadius: BorderRadius.circular(14),
              ),
              child: Column(
                children: [
                  Text(
                    DateFormat(
                      'MMM',
                    ).format(purchase.createdAt.toUtc()).toUpperCase(),
                    style: AppTypography.caption.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                  Text(
                    DateFormat('d').format(purchase.createdAt.toUtc()),
                    style: AppTypography.title.copyWith(
                      color: colors.textPrimary,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    purchasePlanLabel(purchase.plan),
                    style: AppTypography.label.copyWith(
                      color: colors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 5),
                  Text(
                    [
                      if (terms != null && terms.legs.isNotEmpty)
                        '${terms.legs.first.pickupName} → ${terms.legs.first.dropoffName}',
                      paymentTime(purchase.createdAt),
                    ].join('\n'),
                    style: AppTypography.caption.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    purchase.cashDue.formatted,
                    style: AppTypography.title.copyWith(
                      color: colors.textPrimary,
                    ),
                  ),
                  Text(
                    purchaseCashLabel(purchase.collectionState),
                    style: AppTypography.caption.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        const Divider(height: 1),
        const SizedBox(height: 14),
        AppStatusBadge(
          label: purchaseStateLabel(
            purchase.state,
            collectionState: purchase.collectionState,
          ),
          color: stateColor,
        ),
        if (guidance != null) ...[
          const SizedBox(height: 12),
          Semantics(
            liveRegion: true,
            child: Text(
              guidance,
              style: AppTypography.bodySmall.copyWith(
                color: colors.textPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
        if (payable) ...[
          const SizedBox(height: 12),
          Text(
            paystackInstructions,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          const SizedBox(height: 18),
          if (checkFirst) ...[
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _busy
                    ? null
                    : () => _refreshPayment(purchaseId: purchase.id),
                child: const Text('Check payment status'),
              ),
            ),
            const SizedBox(height: 8),
          ],
          SizedBox(
            width: double.infinity,
            child: checkFirst
                ? OutlinedButton(onPressed: onContinue, child: continueLabel)
                : FilledButton(onPressed: onContinue, child: continueLabel),
          ),
        ] else if (purchase.state == wire.PurchaseStateEnum.awaitingPayment &&
            !confirming &&
            _checkout?.intent?.purchaseId != purchase.id) ...[
          const SizedBox(height: 12),
          Text(
            'The payment link is unavailable. Resume your saved checkout or contact support.',
            style: AppTypography.bodySmall.copyWith(color: colors.warning),
          ),
        ],
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: () => _showDetails(purchase),
            child: const Text('View payment'),
          ),
        ),
      ],
    );
  }

  Widget _newPlanCard(BuildContext context) {
    final colors = context.appColors;
    return _surfaceCard(
      context,
      children: [
        Text(
          'Need a new plan?',
          style: AppTypography.title.copyWith(color: colors.textPrimary),
        ),
        const SizedBox(height: 6),
        Text(
          'Review an offer for your next commute before you pay.',
          style: AppTypography.bodySmall.copyWith(color: colors.textSecondary),
        ),
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            onPressed: _busy
                ? null
                : () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => StandbyPage(client: widget.client),
                    ),
                  ),
            child: const Text('Waitlist & offers'),
          ),
        ),
      ],
    );
  }

  Widget _surfaceCard(BuildContext context, {required List<Widget> children}) {
    final colors = context.appColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: children,
      ),
    );
  }

  Widget _messageCard(
    BuildContext context, {
    required IconData icon,
    required String message,
    required Color accent,
  }) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: accent, size: 22),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              message,
              style: AppTypography.bodySmall.copyWith(
                color: colors.textPrimary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
