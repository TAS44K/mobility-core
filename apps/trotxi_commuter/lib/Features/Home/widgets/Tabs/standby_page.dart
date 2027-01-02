import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/utils/money_format.dart';
import 'package:trotxi_commuter/core/utils/commute_time.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/commuter_checkout.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'checkout_page.dart';
import 'wallet_tab.dart';
import 'commute_picker.dart';
import 'phone_verification_page.dart';
import '../../../Search/journey_search.dart';
import '../../../Search/route_requests_section.dart';
import '../Payments/purchase_labels.dart';
import '../Payments/standby_payment.dart';

class StandbyPage extends StatefulWidget {
  const StandbyPage({
    super.key,
    required this.client,
    this.initialRouteRequest,
    this.initialJourney,
    this.initialRoute,
    this.initialSelection,
    this.applicationId,
  }) : assert(initialSelection == null || initialJourney == null),
       assert(
         initialRoute == null ||
             (initialSelection == null && initialJourney == null),
       );
  final wire.Route? initialRoute;
  final CommuterApi client;
  final ({String origin, String destination})? initialRouteRequest;
  final JourneyMatch? initialJourney;
  final CommuteRouteSelection? initialSelection;

  /// The application a notification is about. Once its offer is paid it is no
  /// longer active, so without this the page would open on a blank request
  /// form as if nothing had happened.
  final String? applicationId;

  @override
  State<StandbyPage> createState() => _StandbyPageState();
}

class _StandbyPageState extends State<StandbyPage> {
  final _top = GlobalKey();
  final _routeSection = GlobalKey<RouteRequestsSectionState>();
  late bool _editingRoute = widget.initialRouteRequest != null;
  bool _hasRouteRequests = false;
  bool _planSelected = false;
  wire.VerificationStatus? _verification;
  List<wire.StandbyApplication> _applications = [];
  Future<JourneyCatalog?>? _requestedJourneys;
  wire.Purchase? _notificationPurchase;
  wire.Purchase? _openPurchase;
  bool _busy = false;
  String? _error;
  late final Set<int> _travelDays;
  CommuteRouteSelection? _draft;
  String? _sendError;
  // The server kept an earlier request instead of the one just sent.
  bool _changesNotSent = false;
  bool _useCredit = false;
  bool _requestAnother = false;
  wire.PurchaseInputPlanEnum _plan = wire.PurchaseInputPlanEnum.monthly;
  static const _dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  String _coverage(wire.Date start, wire.Date end) =>
      '${DateFormat('d MMM y').format(start.toDateTime(utc: true))} to '
      '${DateFormat('d MMM y').format(end.toDateTime(utc: true).subtract(const Duration(days: 1)))}';

  String _status(wire.StandbyApplicationStateEnum state) => switch (state) {
    wire.StandbyApplicationStateEnum.submitted => 'On the waitlist',
    wire.StandbyApplicationStateEnum.offered => 'Offer ready',
    wire.StandbyApplicationStateEnum.checkoutOpen => 'Offer details',
    _ => 'Request updated',
  };

  @override
  void initState() {
    super.initState();
    // Search opens on the next day with a bus, so that date does not say which
    // days the rider commutes. Mon to Fri would leave out a weekend date they
    // picked, or a bus that runs only on weekends.
    final journey = widget.initialJourney;
    final searchedDay = journey?.serviceDate?.weekday;
    final weekend =
        searchedDay != null &&
        searchedDay > DateTime.friday &&
        (journey!.dayChosen ||
            journey.choice.schedule.weekdays.every((d) => d > DateTime.friday));
    _draft = widget.initialSelection;
    // Browsing a route or changing a commute does not select travel days.
    _travelDays = _draft != null || widget.initialRoute != null
        ? <int>{}
        : weekend
        ? {searchedDay}
        : {1, 2, 3, 4, 5};
    _refresh();
  }

  // Journeys are supplementary. Do not hold up the request status, or let
  // catalogue errors replace it with a page-level error.
  Future<JourneyCatalog?> _loadRequestedJourneys() async {
    final client = widget.client;
    final store = JourneyCatalogStore.forClient(client);
    final generation = client.sessionGeneration;
    try {
      final catalog = await store.load(client);
      return generation == client.sessionGeneration ? catalog : null;
    } on wire.TrotxiException {
      if (generation != client.sessionGeneration) return null;
      final saved = await store.saved(client);
      return generation == client.sessionGeneration ? saved : null;
    }
  }

  void _setApplications(List<wire.StandbyApplication> applications) {
    _applications = applications;
    _requestedJourneys =
        applications.any(
          (a) => a.state == wire.StandbyApplicationStateEnum.submitted,
        )
        ? _loadRequestedJourneys()
        : null;
  }

  /// Names the requested days a journey does not run on, or null if none.
  String? _uncoveredDays(
    String direction,
    Iterable<int> requested,
    Iterable<int> covered,
  ) {
    final missing =
        (requested.toSet().difference(covered.toSet()).toList()..sort()).map(
          (day) => _dayNames[day - 1],
        );
    return missing.isEmpty
        ? null
        : '$direction: no service on ${missing.join(', ')}.';
  }

  wire.StandbyApplication? _completedNotification(
    List<wire.StandbyApplication> applications,
  ) {
    if (_requestAnother || widget.applicationId == null) return null;
    return applications
        .where(
          (a) =>
              a.id == widget.applicationId &&
              a.state == wire.StandbyApplicationStateEnum.completed,
        )
        .firstOrNull;
  }

  Future<void> _refresh() async {
    await Future.wait([
      _refreshWaitlist(),
      // On initial mount the section starts its own read.
      if (_routeSection.currentState case final routes?) routes.refresh(),
    ]);
  }

  Future<void> _refreshWaitlist() async {
    final generation = widget.client.sessionGeneration;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final verification = await widget.client.verificationStatus();
      final applications = await widget.client.standbyApplications();
      if (!mounted || generation != widget.client.sessionGeneration) return;
      if (applications.any(_isActive)) {
        _draft = null;
        _sendError = null;
      } else {
        _changesNotSent = false;
      }
      // Completed closes the waitlist entry even when payment failed or was
      // cancelled. Only the purchase linked to this notification can prove it.
      final completed = _completedNotification(applications);
      final checkout = applications
          .where(
            (a) => a.state == wire.StandbyApplicationStateEnum.checkoutOpen,
          )
          .firstOrNull;
      final purchase = await linkedPurchase(widget.client, completed);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      final openPurchase = await linkedPurchase(widget.client, checkout);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() {
        _verification = verification;
        _setApplications(applications);
        _notificationPurchase = purchase;
        _openPurchase = openPurchase;
      });
    } on wire.TrotxiException catch (error) {
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() {
        // Returning from checkout can invalidate an earlier payment link.
        _openPurchase = null;
        _error = error.message;
      });
    } finally {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _busy = false);
      }
    }
  }

  Future<void> _join({bool changeRoute = false}) async {
    if (_busy || _travelDays.isEmpty) return;
    final generation = widget.client.sessionGeneration;
    final selection =
        (changeRoute ? null : _draft) ??
        await Navigator.of(context).push<CommuteRouteSelection>(
          MaterialPageRoute(
            builder: (_) => CommutePickerPage(
              client: widget.client,
              initialJourney: changeRoute ? null : widget.initialJourney,
              initialRoute: changeRoute ? null : widget.initialRoute,
              travelDays: Set.unmodifiable(_travelDays),
            ),
          ),
        );
    if (!mounted ||
        selection == null ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    setState(() {
      _draft = selection;
      _sendError = null;
    });
    // The days can change after the picker closes. Check the saved legs too.
    for (final leg in [selection.outbound, selection.returning]) {
      if (!leg.choice.schedule.weekdays.any(_travelDays.contains)) {
        final direction = leg == selection.outbound ? 'going' : 'coming back';
        setState(
          () => _sendError =
              'There is no bus $direction on your travel days. Change days or choose another route.',
        );
        return;
      }
    }
    final gaps = [
      _uncoveredDays(
        'Going',
        _travelDays,
        selection.outbound.choice.schedule.weekdays,
      ),
      _uncoveredDays(
        'Coming back',
        _travelDays,
        selection.returning.choice.schedule.weekdays,
      ),
    ].nonNulls;
    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheetContext) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(sheetContext).height * .8,
          ),
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const AppPageHeading(
                  title: 'Your commute, at a glance.',
                  subtitle: 'Check your journey before sending your request.',
                ),
                const SizedBox(height: 24),
                AppSurface(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(selection.routeName, style: AppTypography.title),
                      const SizedBox(height: 12),
                      for (final leg in [
                        selection.outbound,
                        selection.returning,
                      ]) ...[
                        Text(
                          '${leg.pickup.name} to ${leg.dropoff.name}',
                          style: AppTypography.label,
                        ),
                        Text(
                          commuteTime(leg.choice.schedule.localDeparture),
                          style: AppTypography.bodySmall,
                        ),
                        const SizedBox(height: 12),
                      ],
                      AppDetailRow(
                        label: 'Travel days',
                        value: (_travelDays.toList()..sort())
                            .map((day) => _dayNames[day - 1])
                            .join(', '),
                      ),
                      AppDetailRow(
                        label: 'Plan',
                        value: commutePlanLabel(_plan.name),
                      ),
                      AppDetailRow(
                        label: 'Use ride credit',
                        value: _useCredit ? 'Yes, if available' : 'No',
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),
                for (final gap in gaps)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Text(gap, style: AppTypography.label),
                  ),
                const Text(
                  'Joining is free and does not reserve a seat. You’ll review the price and dates before paying.',
                  style: AppTypography.bodySmall,
                ),
                const SizedBox(height: 24),
                FilledButton(
                  onPressed: () => Navigator.pop(sheetContext, true),
                  child: const Text('Send my request'),
                ),
                TextButton(
                  onPressed: () => Navigator.pop(sheetContext, false),
                  child: const Text('Not now'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    if (!mounted ||
        confirmed != true ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    final commute = selection.request(wire.Date.now(utc: true), false, '');
    final selectionInput = wire.PurchaseInput(
      (b) => b
        ..plan = _plan
        ..routeId = commute.routeId
        ..legs.replace(commute.legs)
        ..useCredit = _useCredit,
    );
    final input = wire.StandbyJoinInput(
      (b) => b
        ..selection.replace(selectionInput)
        ..travelDays.replace(_travelDays.toList()..sort()),
    );
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final application = await widget.client.joinStandby(input);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() {
        _setApplications([application]);
        _draft = null;
      });
    } on wire.TrotxiException catch (error) {
      if (!mounted || generation != widget.client.sessionGeneration) return;
      setState(() {
        _sendError = error.message;
        _changesNotSent =
            error is wire.ApiException &&
            error.code == 'standby_already_joined';
      });
    }
    // A lost response may hide a successful join. Re-read the list before
    // enabling a manual retry. Never repeat the POST automatically.
    await _refresh();
  }

  Future<void> _withdraw(wire.StandbyApplication application) async {
    final generation = widget.client.sessionGeneration;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Withdraw your request?'),
        content: const Text(
          'This removes your waitlist request and any unaccepted offer. It won’t cancel a plan you have already paid for.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Keep request'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Withdraw waitlist request'),
          ),
        ],
      ),
    );
    if (!mounted ||
        confirmed != true ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.client.withdrawStandby(application.id);
      await _refresh();
    } on wire.TrotxiException catch (error) {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _error = error.message);
      }
    } finally {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _busy = false);
      }
    }
  }

  Future<void> _accept(wire.StandbyApplication application) async {
    final generation = widget.client.sessionGeneration;
    final offer = application.offer;
    if (offer == null) return;
    final terms = offer.terms;
    if (terms == null) return;
    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      backgroundColor: context.appColors.surfaceElevated,
      builder: (sheetContext) =>
          _offerReviewSheet(sheetContext, terms, application.travelDays),
    );
    if (!mounted ||
        confirmed != true ||
        generation != widget.client.sessionGeneration) {
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final checkout = await CommuterCheckout.open(widget.client);
      final wire.Purchase purchase;
      try {
        if (!mounted || generation != widget.client.sessionGeneration) return;
        purchase = await checkout.acceptOffer(application.id);
      } finally {
        checkout.dispose();
      }
      if (!mounted || generation != widget.client.sessionGeneration) return;
      final uri = paystackCheckoutUri(purchase, DateTime.now());
      if (uri == null) {
        // Acceptance can succeed before Paystack supplies a link. Open the
        // saved purchase without launching checkout or resending acceptance.
        await _openPayments();
        return;
      }
      final continueToPayment = await showModalBottomSheet<bool>(
        context: context,
        showDragHandle: true,
        isScrollControlled: true,
        backgroundColor: context.appColors.surfaceElevated,
        builder: (sheetContext) => _checkoutPrompt(sheetContext, purchase),
      );
      if (!mounted || generation != widget.client.sessionGeneration) return;
      if (continueToPayment == true) {
        await Navigator.of(context).push<void>(
          MaterialPageRoute(
            builder: (_) =>
                CheckoutPage(client: widget.client, initialPurchase: purchase),
          ),
        );
      }
      if (!mounted || generation != widget.client.sessionGeneration) return;
      await _refresh();
    } on wire.TrotxiException catch (error) {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _error = error.message);
      }
    } catch (_) {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(
          () => _error =
              'Could not confirm checkout. Check Payments before trying again.',
        );
      }
    } finally {
      if (mounted && generation == widget.client.sessionGeneration) {
        setState(() => _busy = false);
      }
    }
  }

  Widget _offerReviewSheet(
    BuildContext sheetContext,
    wire.OpsPurchaseOfferTerms terms,
    Iterable<int> requestedDays,
  ) {
    final colors = sheetContext.appColors;
    final gaps = [
      for (final leg in terms.legs)
        _uncoveredDays(
          leg.direction.name == 'return_' ? 'Coming back' : 'Going',
          requestedDays,
          leg.travelDays,
        ),
    ].nonNulls;
    final price = terms.price.formatted;
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.sizeOf(sheetContext).height * 0.82,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Review your offer',
                style: AppTypography.heading3.copyWith(
                  color: colors.textPrimary,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Check the journeys, allowance and credit before accepting.',
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
              const SizedBox(height: 18),
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          color: colors.surfaceStrong,
                          borderRadius: BorderRadius.circular(18),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Package price',
                              style: AppTypography.bodySmall.copyWith(
                                color: colors.onSurfaceStrong.withValues(
                                  alpha: 0.72,
                                ),
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              price,
                              style: AppTypography.heading2.copyWith(
                                color: colors.onSurfaceStrong,
                              ),
                            ),
                            const SizedBox(height: 10),
                            Text(
                              'Coverage: ${_coverage(terms.coverageStart, terms.coverageEnd)}',
                              style: AppTypography.bodySmall.copyWith(
                                color: colors.onSurfaceStrong,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      for (final gap in gaps)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Text(
                            gap,
                            style: AppTypography.label.copyWith(
                              color: colors.textPrimary,
                            ),
                          ),
                        ),
                      for (final leg in terms.legs) ...[
                        Container(
                          padding: const EdgeInsets.all(18),
                          decoration: BoxDecoration(
                            color: colors.backgroundSubtle,
                            border: Border.all(color: colors.borderSubtle),
                            borderRadius: BorderRadius.circular(18),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                leg.direction.name == 'return_'
                                    ? 'Coming back'
                                    : 'Going',
                                style: AppTypography.caption.copyWith(
                                  color: colors.actionSecondary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                '${leg.pickupName} → ${leg.dropoffName}',
                                style: AppTypography.title.copyWith(
                                  color: colors.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                '${leg.ridesGranted} rides · ${leg.travelDays.map((d) => _dayNames[d - 1]).join(', ')}',
                                style: AppTypography.bodySmall.copyWith(
                                  color: colors.textSecondary,
                                ),
                              ),
                              Text(
                                'Journey fare: ${leg.fare.formatted}',
                                style: AppTypography.bodySmall.copyWith(
                                  color: colors.textSecondary,
                                ),
                              ),
                              Text(
                                'Credit per unused ride: ${leg.creditPerUnusedRide.formatted}',
                                style: AppTypography.bodySmall.copyWith(
                                  color: colors.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                      ],
                      const SizedBox(height: 4),
                      Text(
                        'Before you continue',
                        style: AppTypography.label.copyWith(
                          color: colors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'You have separate ride allowances for going and coming back. Unused rides become the credit shown above after coverage ends. A paid plan does not reserve a seat; each trip still needs confirmation and an available seat.',
                        style: AppTypography.bodySmall.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Rides start on the coverage date. During a pending renewal, pauses and commute changes are unavailable. You will review the final amount due before confirming payment on Paystack.',
                        style: AppTypography.bodySmall.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () => Navigator.pop(sheetContext, true),
                  child: const Text('Accept and review payment'),
                ),
              ),
              TextButton(
                onPressed: () => Navigator.pop(sheetContext, false),
                child: const Text('Not now'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _checkoutPrompt(BuildContext sheetContext, wire.Purchase purchase) {
    final colors = sheetContext.appColors;
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(sheetContext).height * 0.82,
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Ready for payment',
                style: AppTypography.heading3.copyWith(
                  color: colors.textPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Amount due',
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
              Text(
                purchase.cashDue.formatted,
                style: AppTypography.heading2.copyWith(
                  color: colors.textPrimary,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                paystackInstructions,
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'You can come back to this payment later.',
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
              const SizedBox(height: 20),
              SizedBox(
                height: 52,
                child: FilledButton(
                  onPressed: () => Navigator.pop(sheetContext, true),
                  child: const Text('Continue to Paystack'),
                ),
              ),
              TextButton(
                onPressed: () => Navigator.pop(sheetContext),
                child: const Text('Later'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  bool _isActive(wire.StandbyApplication a) =>
      a.state == wire.StandbyApplicationStateEnum.submitted ||
      a.state == wire.StandbyApplicationStateEnum.offered ||
      a.state == wire.StandbyApplicationStateEnum.checkoutOpen;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final eligible = _verification?.standbyEligible ?? false;
    final active = _applications.where(_isActive).toList();
    final completed = _completedNotification(_applications);
    final canPlan =
        eligible && active.isEmpty && completed == null && !_editingRoute;
    final planning =
        canPlan &&
        (!_hasRouteRequests ||
            _planSelected ||
            _requestAnother ||
            widget.initialRoute != null ||
            widget.initialJourney != null ||
            _draft != null);
    final waiting =
        active.isNotEmpty &&
        active.every(
          (a) => a.state == wire.StandbyApplicationStateEnum.submitted,
        );
    return Scaffold(
      appBar: AppBar(
        title: const Text('My requests'),
        scrolledUnderElevation: 0,
        actions: [
          IconButton(
            tooltip: 'Refresh requests',
            onPressed: _busy ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      bottomNavigationBar: planning
          ? SafeArea(
              top: false,
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.sizeOf(context).height * 0.55,
                ),
                child: SingleChildScrollView(
                  padding: const AppPageInsets(top: 8, bottom: 12),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_sendError != null) ...[
                        Semantics(
                          liveRegion: true,
                          child: Text(
                            _sendError!,
                            style: AppTypography.bodySmall.copyWith(
                              color: colors.error,
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                      ],
                      FilledButton(
                        onPressed: _busy || _travelDays.isEmpty
                            ? null
                            : () => _join(),
                        child: Text(
                          _draft != null
                              ? 'Review request'
                              : widget.initialJourney == null &&
                                    widget.initialRoute == null
                              ? 'Choose a route'
                              : 'Continue with this route',
                        ),
                      ),
                      if (_draft != null)
                        TextButton(
                          onPressed: _busy || _travelDays.isEmpty
                              ? null
                              : () => _join(changeRoute: true),
                          child: const Text('Change route'),
                        ),
                    ],
                  ),
                ),
              ),
            )
          : null,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: RefreshIndicator(
              onRefresh: () async {
                if (!_busy) await _refresh();
              },
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const AppPageInsets(),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                // Keep both forms mounted as the rider scrolls and refreshes.
                children: [
                  Column(
                    key: _top,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (completed == null &&
                          (active.isNotEmpty || planning)) ...[
                        _hero(active),
                        const SizedBox(height: 20),
                      ],
                      if (_busy) ...[
                        const LinearProgressIndicator(),
                        const SizedBox(height: 16),
                      ],
                      if (_error != null) ...[
                        _notice(colors.error, Icons.error_outline, _error!),
                        const SizedBox(height: 16),
                      ],
                      if (_changesNotSent && active.isNotEmpty) ...[
                        _notice(
                          colors.actionSecondary,
                          Icons.info_outline,
                          active.any(
                                (a) =>
                                    a.state ==
                                    wire
                                        .StandbyApplicationStateEnum
                                        .checkoutOpen,
                              )
                              ? 'You already have a request, so your latest changes were not sent.'
                              : 'You already have a request, so your latest changes were not sent. To change it, withdraw it and send a new one.',
                        ),
                        const SizedBox(height: 16),
                      ],
                      if (!eligible &&
                          _verification != null &&
                          !_editingRoute) ...[
                        _notice(
                          colors.actionSecondary,
                          Icons.verified_user_outlined,
                          'Verify your phone before joining the waitlist.',
                          action: TextButton(
                            onPressed: () async {
                              await Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => PhoneVerificationPage(
                                    client: widget.client,
                                  ),
                                ),
                              );
                              if (mounted) _refresh();
                            },
                            child: const Text('Verify phone'),
                          ),
                        ),
                        const SizedBox(height: 16),
                      ],
                      if (planning &&
                          widget.initialJourney != null &&
                          _draft == null) ...[
                        AppSurface(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Your selected journey',
                                style: AppTypography.caption,
                              ),
                              const SizedBox(height: 8),
                              Text(
                                '${widget.initialJourney!.pickup.name} → ${widget.initialJourney!.dropoff.name}',
                                style: AppTypography.title,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${widget.initialJourney!.choice.route.name} · ${commuteTime(widget.initialJourney!.choice.schedule.localDeparture)}',
                                style: AppTypography.bodySmall,
                              ),
                              const SizedBox(height: 8),
                              const Text(
                                'Next, choose the other leg of your commute. You’ll review both journeys before sending a request.',
                                style: AppTypography.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 20),
                      ],
                      if (completed != null) ...[
                        _completedCard(completed),
                        const SizedBox(height: AppSpacing.sectionGap),
                      ],
                      for (final application in active) ...[
                        _applicationCard(application),
                        const SizedBox(height: AppSpacing.sectionGap),
                      ],
                      if (planning) ...[
                        _requestForm(),
                        const SizedBox(height: AppSpacing.cardGap),
                      ],
                      RouteRequestsSection(
                        key: _routeSection,
                        client: widget.client,
                        initialRequest: widget.initialRouteRequest,
                        onChanged: ({required editing, required hasRequests}) {
                          if (editing == _editingRoute &&
                              hasRequests == _hasRouteRequests) {
                            return;
                          }
                          setState(() {
                            _editingRoute = editing;
                            _hasRouteRequests = hasRequests;
                          });
                        },
                        onRefresh: _refresh,
                      ),
                      if (canPlan && !planning) ...[
                        const SizedBox(height: AppSpacing.cardGap),
                        FilledButton(
                          onPressed: () {
                            setState(() => _planSelected = true);
                            Scrollable.ensureVisible(_top.currentContext!);
                          },
                          child: const Text('Plan on an existing route'),
                        ),
                      ],
                      if (planning || (waiting && !_editingRoute)) ...[
                        const SizedBox(height: AppSpacing.sectionGap),
                        if (planning) _howItWorks() else _requestProgress(),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openPayments() async {
    final generation = widget.client.sessionGeneration;
    await Navigator.of(context).push<void>(
      MaterialPageRoute(builder: (_) => CheckoutPage(client: widget.client)),
    );
    if (mounted && generation == widget.client.sessionGeneration) {
      await _refresh();
    }
  }

  Widget _completedCard(wire.StandbyApplication application) {
    final colors = context.appColors;
    final purchase = _notificationPurchase;
    if (purchase == null ||
        purchase.state != wire.PurchaseStateEnum.fulfilled) {
      final collected =
          purchase?.collectionState ==
          wire.PurchaseCollectionStateEnum.successful;
      final message = purchase == null
          ? 'Payment status unavailable. Refresh the waitlist to try again.'
          : collected
          ? 'Payment received. Please do not pay again while we check it.'
          : purchase.failureCode == 'offer_expired'
          ? 'This offer expired before payment was confirmed.'
          : purchaseStateLabel(
              purchase.state,
              collectionState: purchase.collectionState,
            );
      return _notice(
        colors.actionSecondary,
        Icons.info_outline,
        message,
        action: TextButton(
          onPressed: _busy ? null : _openPayments,
          child: const Text('View payments'),
        ),
      );
    }
    final terms = application.offer?.terms;
    return AppSurface(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.check_circle_rounded, color: colors.success, size: 32),
          const SizedBox(height: 12),
          Text('Your subscription is paid', style: AppTypography.title),
          const SizedBox(height: 6),
          Text(
            terms == null
                ? 'You accepted this offer and your payment went through.'
                : '${application.routeName}. Coverage: '
                      '${_coverage(terms.coverageStart, terms.coverageEnd)}.',
            style: AppTypography.bodySmall,
          ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => Scaffold(
                    appBar: CommuterDetailBar(
                      title: const Text('My subscription'),
                    ),
                    body: WalletTab(client: widget.client),
                  ),
                ),
              ),
              child: const Text('View my subscription'),
            ),
          ),
          const SizedBox(height: 4),
          Center(
            child: TextButton(
              onPressed: () => setState(() => _requestAnother = true),
              child: const Text('Request another commute'),
            ),
          ),
        ],
      ),
    );
  }

  Widget _hero(List<wire.StandbyApplication> active) {
    final hasOffer = active.any(
      (a) =>
          a.state == wire.StandbyApplicationStateEnum.offered &&
          a.offer?.terms != null &&
          (a.offer?.expiresAt.isAfter(DateTime.now()) ?? false),
    );
    final checkoutOpen = active.any(
      (a) => a.state == wire.StandbyApplicationStateEnum.checkoutOpen,
    );
    final expiredOffer = active.any(
      (a) =>
          a.state == wire.StandbyApplicationStateEnum.offered &&
          (a.offer?.expiresAt.isBefore(DateTime.now()) ?? false),
    );
    if (checkoutOpen) {
      final status = standbyPayment(_openPurchase);
      return AppPageHeading(title: status.title, subtitle: status.message);
    }
    final title = active.isEmpty
        ? 'A commute that fits your week'
        : hasOffer
        ? 'Your offer is here'
        : expiredOffer
        ? 'Your offer has expired'
        : 'Waitlist & offers';
    final description = active.isEmpty
        ? 'Tell us when and where you travel. We will send a price for you to review.'
        : hasOffer
        ? 'Review the journeys, dates and price before deciding.'
        : expiredOffer
        ? 'You’re still on the waitlist. Our team can send a new offer without you applying again.'
        : 'We’ll let you know when your offer is ready.';
    return AppPageHeading(title: title, subtitle: description);
  }

  Widget _howItWorks() {
    final colors = context.appColors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'What happens next',
          style: AppTypography.title.copyWith(color: colors.textPrimary),
        ),
        const SizedBox(height: 14),
        _nextStep(
          Icons.schedule_outlined,
          'Tell us your travel days and route',
        ),
        _nextStep(
          Icons.local_offer_outlined,
          'Review an offer when it arrives',
        ),
        _nextStep(Icons.lock_outline, 'Pay only when you accept'),
        const SizedBox(height: 6),
        Text(
          'Joining is free. An offer does not reserve a seat; confirm each trip after your plan starts.',
          style: AppTypography.caption.copyWith(color: colors.textSecondary),
        ),
      ],
    );
  }

  Widget _requestProgress() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      _nextStep(
        Icons.check_circle_outline,
        _changesNotSent
            ? 'Your earlier request is still in place.'
            : 'Request received. Your route and days are saved.',
      ),
      _nextStep(
        Icons.search_rounded,
        'Our team checks availability for your commute.',
      ),
      _nextStep(
        Icons.local_offer_outlined,
        'You review the dates and price when an offer is ready.',
      ),
    ],
  );

  Widget _nextStep(IconData icon, String text) {
    final colors = context.appColors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        children: [
          Icon(icon, size: 20, color: colors.actionSecondary),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              text,
              style: AppTypography.bodySmall.copyWith(
                color: colors.textPrimary,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _notice(
    Color accent,
    IconData icon,
    String message, {
    Widget? action,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.09),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: accent, size: 22),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(message, style: AppTypography.bodySmall),
                ?action,
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _requestForm() {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.backgroundSubtle,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            widget.initialRoute != null && _draft == null
                ? widget.initialRoute!.name
                : 'Your travel plans',
            style: AppTypography.title.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: 4),
          Text(
            'Start with the days you need a ride.',
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          const SizedBox(height: 24),
          Text(
            'Which days do you travel?',
            style: AppTypography.label.copyWith(
              color: colors.textPrimary,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              for (var day = 1; day <= 7; day++)
                FilterChip(
                  label: Text(_dayNames[day - 1]),
                  selected: _travelDays.contains(day),
                  onSelected: _busy
                      ? null
                      : (selected) => setState(() {
                          _sendError = null;
                          if (selected) {
                            _travelDays.add(day);
                          } else {
                            _travelDays.remove(day);
                          }
                        }),
                ),
            ],
          ),
          if (_travelDays.isEmpty) ...[
            const SizedBox(height: 8),
            Text(
              'Select at least one day to continue.',
              style: AppTypography.caption.copyWith(
                color:
                    widget.initialSelection == null &&
                        widget.initialRoute == null
                    ? colors.error
                    : colors.textSecondary,
              ),
            ),
          ],
          const SizedBox(height: 24),
          Text(
            'How long do you plan to travel?',
            style: AppTypography.label.copyWith(
              color: colors.textPrimary,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final plan in [
                wire.PurchaseInputPlanEnum.weekly,
                wire.PurchaseInputPlanEnum.biweekly,
                wire.PurchaseInputPlanEnum.monthly,
              ])
                ChoiceChip(
                  label: Text(commutePlanLabel(plan.name)),
                  selected: _plan == plan,
                  showCheckmark: false,
                  onSelected: _busy
                      ? null
                      : (_) => setState(() => _plan = plan),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            'Biweekly means every two weeks. Your offer will show the exact dates, rides and price.',
            style: AppTypography.caption.copyWith(color: colors.textSecondary),
          ),
          const SizedBox(height: 20),
          Material(
            color: Colors.transparent,
            child: SwitchListTile.adaptive(
              contentPadding: EdgeInsets.zero,
              value: _useCredit,
              onChanged: _busy
                  ? null
                  : (value) => setState(() => _useCredit = value),
              title: Text(
                'Use my ride credit',
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
              subtitle: Text(
                'Any available credit reduces the final amount you pay.',
                style: AppTypography.caption.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _requestedJourney(
    wire.PurchaseSelection selection,
    wire.CommuteLeg leg,
    JourneyCatalog? catalog,
  ) {
    final going = leg.direction == wire.CommuteLegDirectionEnum.outbound;
    final label = going ? 'Going' : 'Coming back';
    final match = catalog?.choices
        .where(
          (choice) =>
              choice.route.id == selection.routeId &&
              choice.schedule.id == leg.scheduleId &&
              choice.version.id == leg.patternVersionId &&
              choice.pattern.direction ==
                  (going
                      ? wire.PatternDirectionEnum.outbound
                      : wire.PatternDirectionEnum.return_),
        )
        .firstOrNull;
    final pickup = match?.pickups
        .where((s) => s.id == leg.pickupOccurrenceId)
        .firstOrNull;
    final dropoff = pickup == null
        ? null
        : match!
              .dropoffsAfter(pickup.id)
              .where((s) => s.id == leg.dropoffOccurrenceId)
              .firstOrNull;
    if (match == null || pickup == null || dropoff == null) {
      return Text(
        '$label · Details unavailable',
        style: AppTypography.bodySmall,
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '$label · ${commuteTime(match.schedule.localDeparture)}',
          style: AppTypography.label.copyWith(
            color: context.appColors.textPrimary,
          ),
        ),
        Text(
          '${pickup.name} to ${dropoff.name}',
          style: AppTypography.bodySmall.copyWith(
            color: context.appColors.textSecondary,
          ),
        ),
      ],
    );
  }

  Widget _applicationCard(wire.StandbyApplication application) {
    final colors = context.appColors;
    final offer = application.offer;
    final payment =
        application.state == wire.StandbyApplicationStateEnum.checkoutOpen
        ? standbyPayment(
            _openPurchase?.id == offer?.purchaseId ? _openPurchase : null,
          )
        : null;
    final offerCurrent =
        offer != null && offer.expiresAt.isAfter(DateTime.now());
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(22),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                application.state == wire.StandbyApplicationStateEnum.submitted
                    ? Icons.hourglass_top_outlined
                    : Icons.local_offer_outlined,
                color: colors.actionSecondary,
                size: 20,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  application.state ==
                              wire.StandbyApplicationStateEnum.offered &&
                          !offerCurrent
                      ? 'Offer expired'
                      : _status(application.state),
                  style: AppTypography.label.copyWith(
                    color: colors.actionSecondary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          Text(
            application.routeName,
            style: AppTypography.title.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              _metadataPill(
                Icons.event_outlined,
                '${commutePlanLabel(application.selection.plan.name)} plan',
              ),
              _metadataPill(
                Icons.calendar_today_outlined,
                application.travelDays
                    .map((day) => _dayNames[day - 1])
                    .join(', '),
              ),
            ],
          ),
          if (application.state == wire.StandbyApplicationStateEnum.submitted)
            FutureBuilder<JourneyCatalog?>(
              future: _requestedJourneys,
              builder: (context, snapshot) => Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (snapshot.connectionState == ConnectionState.waiting &&
                      !snapshot.hasData)
                    const Padding(
                      padding: EdgeInsets.only(top: 12),
                      child: Text('Loading journey details…'),
                    )
                  else
                    for (final leg in application.selection.legs)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: _requestedJourney(
                          application.selection,
                          leg,
                          snapshot.data,
                        ),
                      ),
                ],
              ),
            ),
          if (offer?.terms != null && offerCurrent) ...[
            const SizedBox(height: 16),
            Text(
              'Offer price · ${offer.terms!.price.formatted}',
              style: AppTypography.bodySmall.copyWith(
                color: colors.textPrimary,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
          if (payment == null && offer != null && offerCurrent) ...[
            const SizedBox(height: 6),
            Text(
              'Review by ${DateFormat('d MMM, h:mm a').format(offer.expiresAt.toLocal())}',
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            ),
          ],
          if (application.state == wire.StandbyApplicationStateEnum.offered &&
              offer?.terms != null &&
              offerCurrent) ...[
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _busy ? null : () => _accept(application),
                child: const Text('Review your offer'),
              ),
            ),
          ],
          if (offer != null &&
              offer.terms == null &&
              application.state == wire.StandbyApplicationStateEnum.offered &&
              offerCurrent)
            const Padding(
              padding: EdgeInsets.only(top: 12),
              child: Text(
                'This older offer has no agreed price. Leave the waitlist and submit a new request.',
              ),
            ),
          if (application.state == wire.StandbyApplicationStateEnum.submitted ||
              application.state == wire.StandbyApplicationStateEnum.offered)
            TextButton(
              style: TextButton.styleFrom(
                padding: EdgeInsets.zero,
                alignment: Alignment.centerLeft,
              ),
              onPressed: _busy ? null : () => _withdraw(application),
              child: const Text('Withdraw waitlist request'),
            ),
          if (payment != null) ...[
            if (_completedNotification(_applications) != null)
              Text(payment.title),
            TextButton(
              onPressed: _busy ? null : _openPayments,
              child: Text(
                payment.payable ? 'Continue to payment' : 'View payments',
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _metadataPill(IconData icon, String text) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: colors.backgroundSubtle,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: colors.textSecondary),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              text,
              style: AppTypography.caption.copyWith(
                color: colors.textSecondary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
