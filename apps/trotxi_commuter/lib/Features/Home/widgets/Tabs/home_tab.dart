import 'dart:async';
import 'dart:math';
import '../commuter_skeleton.dart';
import '../rider_reminders.dart';
import 'package:trotxi_client/mobile_design.dart';
import 'package:url_launcher/url_launcher.dart';
import '../Trips/trip_sharing_page.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/Features/Home/pages/home_page_provider.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/notifications_inbox_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_details_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/home_overview.dart';
import 'package:trotxi_commuter/core/widgets/figma_commuter_icon.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import '../Trips/ride_rating_card.dart';
import '../Trips/ride_journey_cards.dart';
import '../Trips/confirm_ride_page.dart';
import '../Trips/home_journey_card.dart';
import '../Trips/home_journey_presentation.dart';
import 'package:trotxi_client/commuter_trip_tracking.dart';
import '../Trips/trip_receipt_page.dart';
import 'trip_tracking_page.dart';
import 'pass_tab.dart';
import 'standby_page.dart';
import 'checkout_page.dart';
import '../Payments/purchase_details_sheet.dart';
import '../Trips/ride_actions.dart';
import '../Payments/standby_payment.dart';

// ---------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------

class QuickAction {
  const QuickAction({
    required this.icon,
    required this.label,
    this.onTap,
    this.figmaIcon,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final CommuterIcon? figmaIcon;
}

// ---------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------

class HomeTab extends ConsumerStatefulWidget {
  const HomeTab({
    super.key,
    required this.client,
    required this.userData,
    this.onShowBoardingPass,
    this.onShowTrips,
    this.onShowRoutes,
    this.onShowWallet,
    this.onShowSupport,
    this.isActive = true,
    this.mapBuilder = buildTripMap,
    this.now = DateTime.now,
  });

  final CommuterApi client;

  final Account userData;

  final VoidCallback? onShowBoardingPass;
  final VoidCallback? onShowTrips;
  final VoidCallback? onShowRoutes;
  final VoidCallback? onShowWallet;
  final VoidCallback? onShowSupport;
  final bool isActive;
  final TripMapBuilder mapBuilder;
  final DateTime Function() now;

  @override
  ConsumerState<HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends ConsumerState<HomeTab> with WidgetsBindingObserver {
  Timer? _statusRefresh;
  Timer? _decline;
  Timer? _departureTimer;
  DateTime? _departureAt;
  bool _foreground = true;
  bool _covered = false;
  DateTime _lastPassiveRefresh = DateTime.now();
  Object? _rideScope;
  bool _hasRide = false;
  RideLifecycleState? _lastRide;
  wire.ReservationDetail? _lastDetail;

  String? _reservationId(RideLifecycleState? ride) => switch (ride) {
    RideReserved(:final reservationId) => reservationId,
    RidePending(:final reservationId) => reservationId,
    RideBoarded(:final reservationId) => reservationId,
    RideCompleted(:final reservationId) => reservationId,
    _ => null,
  };

  void _rememberRide(
    AsyncValue<RideLifecycleState?> ride,
    AsyncValue<wire.ReservationDetail?> detail,
  ) {
    final scope = (
      widget.client,
      widget.client.sessionGeneration,
      ref.watch(selectedDirectionProvider),
      ref.watch(homeServiceDayProvider),
    );
    if (_rideScope != scope) {
      _rideScope = scope;
      _hasRide = false;
      _lastRide = null;
      _lastDetail = null;
    }
    if (!canRetainHomeData(ride)) {
      _hasRide = false;
      _lastRide = null;
      _lastDetail = null;
      return;
    }
    if (!canRetainHomeData(detail)) _lastDetail = null;
    if (ride.asData case final data? when !ride.isLoading) {
      _lastRide = data.value;
      _hasRide = true;
    }
    final id = _reservationId(_lastRide);
    final trip = switch (_lastRide) {
      RideReserved(:final tripId, :final reservationTripId) =>
        reservationTripId ?? tripId,
      RidePending(:final reservationTripId) => reservationTripId,
      RideBoarded(:final tripId) => tripId,
      _ => null,
    };
    bool matches(wire.ReservationDetail? value) {
      if (id == null ||
          value?.reservation.id != id ||
          trip != null && value?.reservation.tripId != trip) {
        return false;
      }
      final row = value!.reservation;
      return switch (_lastRide) {
        RideReserved(:final tripId) =>
          tripId == null
              ? row.status == wire.ReservationStatusEnum.pending &&
                    row.journeyConfirmed == true
              : row.status == wire.ReservationStatusEnum.reserved,
        RidePending() =>
          row.status == wire.ReservationStatusEnum.pending &&
              row.journeyConfirmed != true,
        RideBoarded() ||
        RideCompleted() => row.status == wire.ReservationStatusEnum.boarded,
        _ => false,
      };
    }

    if (!matches(_lastDetail)) _lastDetail = null;
    if (detail.asData case final data? when !detail.isLoading) {
      if (matches(data.value)) _lastDetail = data.value;
    }
  }

  // Refresh once at the next change in eligibility. No polling for a bus.
  void _watchDeparture(DateTime? departure) {
    if (_departureAt == departure) return;
    _departureTimer?.cancel();
    _departureAt = departure;
    if (departure == null) return;
    final delay = departure.difference(widget.now().toUtc());
    if (delay <= Duration.zero) return;
    // Timer truncates to milliseconds. Avoid firing just before the cutoff
    // and keeping the old snapshot with no future wake-up.
    _departureTimer = Timer(delay + const Duration(milliseconds: 1), () {
      if (mounted && _foreground && widget.isActive && !_covered) {
        refreshHomeOverview(ref, widget.client);
      }
    });
  }

  void _refreshIfStale() {
    final waiting = ref
        .read(homeJourneyWindowProvider(widget.client))
        .value
        ?.next;
    final awaitingVehicle =
        waiting?.status == wire.ReservationStatusEnum.pending &&
        waiting?.journeyConfirmed == true;
    final departed = _departureAt?.isAfter(widget.now().toUtc()) == false;
    if (!awaitingVehicle &&
        !departed &&
        DateTime.now().difference(_lastPassiveRefresh) <
            const Duration(minutes: 1)) {
      return;
    }
    if (ref.read(rideLifecycleProvider).isLoading) return;
    _lastPassiveRefresh = DateTime.now();
    refreshHomeOverview(ref, widget.client);
  }

  @override
  void initState() {
    super.initState();
    widget.client.membershipRevision.addListener(_membershipChanged);
    WidgetsBinding.instance.addObserver(this);
    _foreground =
        WidgetsBinding.instance.lifecycleState == null ||
        WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
    _statusRefresh = Timer.periodic(
      Duration(seconds: 30 + Random().nextInt(7)),
      (_) {
        final detailState = ref.read(homeReservationDetailProvider);
        final live = switch (_lastRide) {
          RideBoarded() => true,
          RideReserved(:final tripId, :final tripStatus) =>
            tripId != null &&
                (tripStatus != null
                    ? tripStatus == wire.ReservationTripStatusEnum.active
                    : _lastDetail?.trip?.status ==
                          wire.ReservationDetailTripStatusEnum.active),
          _ => false,
        };
        if (mounted &&
            live &&
            !detailState.isLoading &&
            canRetainHomeData(detailState) &&
            _foreground &&
            widget.isActive &&
            !_covered &&
            (ModalRoute.of(context)?.isCurrent ?? true) &&
            !ref.read(rideLifecycleProvider).isLoading) {
          final id = _reservationId(_lastRide);
          if (id != null) {
            ref.invalidate(homeDetailProvider((widget.client, id)));
          }
          ref.invalidate(rideLifecycleProvider);
        }
      },
    );
  }

  void _membershipChanged() {
    if (!mounted) return;
    _lastPassiveRefresh = DateTime.now();
    refreshHomeOverview(ref, widget.client);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final wasForeground = _foreground;
    _foreground = state == AppLifecycleState.resumed;
    if (_foreground && !wasForeground && widget.isActive && !_covered) {
      _refreshIfStale();
    }
  }

  @override
  void dispose() {
    widget.client.membershipRevision.removeListener(_membershipChanged);
    _decline?.cancel();
    _departureTimer?.cancel();
    _statusRefresh?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  Future<void> _openRidePage(Widget page, {bool refreshOnReturn = true}) async {
    setState(() => _covered = true);
    await Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => page));
    if (!mounted) return;
    setState(() => _covered = false);
    if (refreshOnReturn) {
      _lastPassiveRefresh = DateTime.now();
      refreshHomeOverview(ref, widget.client);
    } else if (_departureAt?.isAfter(widget.now().toUtc()) == false) {
      // The cutoff timer deliberately does no work under a boarding pass.
      _refreshIfStale();
    }
  }

  @override
  void didUpdateWidget(covariant HomeTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.isActive && !oldWidget.isActive) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          // Wallet actions may change the balance even during a short visit.
          ref.invalidate(homeMembershipProvider(widget.client));
          _refreshIfStale();
        }
      });
    }
  }

  void _actionMessage(String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _callDriver(wire.ReservationDetail detail) async {
    final generation = widget.client.sessionGeneration;
    try {
      final contact = await widget.client.driverContact(detail.reservation.id);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      if (!contact.available || contact.phone == null) {
        _actionMessage(
          contact.reason == wire.DriverContactReasonEnum.notAssigned
              ? 'Your driver has not been assigned yet. Contact will appear here when available.'
              : 'Driver contact is not available for this journey. Please contact support.',
        );
        return;
      }
      final accepted = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Call your driver?'),
          content: Text(contact.name ?? 'Your assigned driver'),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Call driver'),
            ),
          ],
        ),
      );
      if (accepted != true ||
          !mounted ||
          generation != widget.client.sessionGeneration) {
        return;
      }
      // Assignment may change while the confirmation dialog is open.
      final current = await widget.client.driverContact(detail.reservation.id);
      if (!mounted || generation != widget.client.sessionGeneration) return;
      if (!current.available ||
          current.phone == null ||
          current.phone != contact.phone) {
        _actionMessage('Driver details changed. Please try again.');
        return;
      }
      if (!await launchUrl(Uri(scheme: 'tel', path: current.phone))) {
        if (mounted) _actionMessage('Calling is not available on this device.');
      }
    } catch (_) {
      if (mounted && generation == widget.client.sessionGeneration) {
        _actionMessage('Could not load driver contact. Try again.');
      }
    }
  }

  bool _deciding = false;

  Future<void> _viewPayment(String? purchaseId) async {
    if (purchaseId == null) {
      await _openRidePage(CheckoutPage(client: widget.client));
      return;
    }
    final generation = widget.client.sessionGeneration;
    await showPurchaseDetailsSheet(
      context,
      client: widget.client,
      purchaseId: purchaseId,
      onContinue: (purchase) async {
        if (!mounted || generation != widget.client.sessionGeneration) return;
        // Checkout revalidates the same purchase and amount before launching.
        await _openRidePage(
          CheckoutPage(client: widget.client, initialPurchase: purchase),
          refreshOnReturn: false,
        );
      },
    );
    if (mounted && generation == widget.client.sessionGeneration) {
      refreshHomeOverview(ref, widget.client);
      ref.invalidate(_planRequests(widget.client));
    }
  }

  Future<void> _showInbox() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => NotificationsInboxPage(client: widget.client),
      ),
    );
    if (mounted) refreshHomeOverview(ref, widget.client);
  }

  Future<void> _refresh() async {
    _lastPassiveRefresh = DateTime.now();
    if (!ref.read(rideLifecycleProvider).isLoading) {
      refreshHomeOverview(ref, widget.client);
    }
    try {
      await ref.read(rideLifecycleProvider.future);
    } catch (_) {
      // Render the refresh failure inline without losing the last ride.
    }
  }

  String get _firstName {
    final displayName = widget.userData.displayName;
    if (displayName.trim().isEmpty) return 'there';
    return displayName.trim().split(' ').first;
  }

  String get _greeting {
    final hour = widget.now().hour;
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  void _onShowBoardingPass() {
    final state = _lastRide;
    if (state is RideReserved && state.reservationId != null) {
      _openRidePage(
        PassTab(
          client: widget.client,
          initialReservationId: state.reservationId,
        ),
        refreshOnReturn: false,
      );
      return;
    }
    if (widget.onShowBoardingPass != null) {
      widget.onShowBoardingPass!();
      return;
    }
    _openRidePage(PassTab(client: widget.client), refreshOnReturn: false);
  }

  Future<void> _decideJourney(
    wire.MembershipNextJourney journey,
    bool confirm,
  ) async {
    if (_deciding || _decline != null) return;
    final today = wire.Date.now(utc: true);
    final direction =
        journey.direction == wire.MembershipNextJourneyDirectionEnum.outbound
        ? CommuteDirection.outbound
        : CommuteDirection.returning;
    if (!journey.scheduledAt.isAfter(widget.now().toUtc())) {
      refreshHomeOverview(ref, widget.client);
      _actionMessage('That departure has passed. Checking your next journey.');
      return;
    }
    if (confirm) {
      await _saveDecision(
        true,
        journey.travelDate,
        direction,
        tripId: journey.tripId,
      );
      return;
    }

    final generation = widget.client.sessionGeneration;
    final client = widget.client;
    setState(() {
      _decline = Timer(const Duration(seconds: 6), () {
        setState(() => _decline = null);
        if (client != widget.client || client.sessionGeneration != generation) {
          return;
        }
        final upcoming = ref.read(homeJourneyWindowProvider(client)).asData;
        final ride = ref.read(rideLifecycleProvider).asData;
        if (wire.Date.now(utc: true) != today ||
            !journey.scheduledAt.isAfter(widget.now().toUtc()) ||
            ref
                    .read(homeMembershipProvider(client))
                    .asData
                    ?.value
                    .nextJourney !=
                journey ||
            ride == null ||
            _usesLiveJourney(ride.value) ||
            upcoming == null ||
            !_canOffer(journey, upcoming.value.next)) {
          _actionMessage('Your journey changed. Please check it again.');
          return;
        }
        unawaited(
          _saveDecision(
            false,
            journey.travelDate,
            direction,
            tripId: journey.tripId,
          ),
        );
      });
    });
  }

  bool _isConfirmed(wire.Reservation row) =>
      row.status == wire.ReservationStatusEnum.reserved ||
      row.status == wire.ReservationStatusEnum.pending &&
          row.journeyConfirmed == true;

  bool _waitingForBus(wire.Reservation row, DateTime now) =>
      isLateJourney(row, now) || awaitingReallocation(row);

  bool _canOffer(wire.MembershipNextJourney journey, wire.Reservation? row) =>
      _beforeReservation(journey, row) ||
      row != null && _waitingForBus(row, widget.now().toUtc());

  bool _beforeReservation(
    wire.MembershipNextJourney journey,
    wire.Reservation? row,
  ) {
    if (row == null) return true;
    if (journey.travelDate != row.travelDate) {
      return journey.travelDate.compareTo(row.travelDate) < 0;
    }
    final scheduled = row.tripScheduledAt;
    return scheduled != null && journey.scheduledAt.isBefore(scheduled);
  }

  Future<void> _saveDecision(
    bool confirm,
    wire.Date day,
    CommuteDirection direction, {
    String? tripId,
  }) async {
    setState(() => _deciding = true);
    try {
      await widget.client.decideReservation(
        wire.ReservationDecision(
          (b) => b
            ..travelDate = day
            ..tripId = tripId
            ..direction = direction == CommuteDirection.outbound
                ? wire.ReservationDecisionDirectionEnum.outbound
                : wire.ReservationDecisionDirectionEnum.return_
            ..decision = confirm
                ? wire.ReservationDecisionDecisionEnum.confirm
                : wire.ReservationDecisionDecisionEnum.decline,
        ),
      );
      if (mounted) {
        refreshHomeOverview(ref, widget.client);
      }
    } catch (e) {
      if (mounted) {
        if (departureChanged(e)) {
          refreshHomeOverview(ref, widget.client);
          _actionMessage(
            'That journey is no longer available. Checking your next journey.',
          );
        } else {
          _actionMessage(
            e is TrotxiException
                ? e.message
                : 'Could not update your reservation.',
          );
        }
      }
    } finally {
      if (mounted) setState(() => _deciding = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(homeMembershipProvider(widget.client), (previous, next) {
      if (next.isLoading || next.hasError) return;
      final before = previous?.value;
      final after = next.value;
      if (before != null &&
          after != null &&
          (before.coverage != after.coverage ||
              before.commute != after.commute ||
              before.access != after.access)) {
        // A real plan/commute change can change journey eligibility. Merely
        // returning to Home need not refetch every reservation and its details.
        ref.invalidate(homeDetailProvider);
        widget.client.invalidateHomeReservations();
        ref.invalidate(homeJourneyWindowProvider(widget.client));
        ref.invalidate(rideLifecycleProvider);
      }
    });
    ref.listen(rideLifecycleProvider, (previous, next) {
      if (next.isLoading || next.hasError) return;
      final current = next.value;
      if ((current is RideBoarded || current is RideCompleted) &&
          previous?.value.runtimeType != current.runtimeType) {
        ref.invalidate(homeMembershipProvider(widget.client));
      }
    });
    final lifecycleAsync = ref.watch(rideLifecycleProvider);
    final detailAsync = ref.watch(homeReservationDetailProvider);
    _rememberRide(lifecycleAsync, detailAsync);
    final upcoming = ref.watch(homeJourneyWindowProvider(widget.client));
    final next = upcoming.asData?.value.next;
    final now = widget.now().toUtc();
    final declined =
        upcoming.asData?.value.declined.where(
          (row) => row.tripScheduledAt!.isAfter(now),
        ) ??
        const <wire.Reservation>[];
    final plan = ref.watch(homeMembershipProvider(widget.client)).asData?.value;
    final offered = plan?.nextJourney;
    final ride = _lastRide;
    final live =
        _usesLiveJourney(ride) ||
        ride is RideReserved &&
            ride.tripStatus == wire.ReservationTripStatusEnum.active;
    // Compare by departure, not the order of the tabs or the date the
    // reservation was created. An active journey always owns Home.
    final waiting = !live && next != null && _waitingForBus(next, now);
    final offer =
        !live &&
            upcoming.asData != null &&
            offered != null &&
            offered.scheduledAt.isAfter(now) &&
            _canOffer(offered, next)
        ? offered
        : null;
    final journey = waiting ? null : offer;
    // With a booked trip on top, let the rider confirm the next one early.
    // A trip booked before it keeps its place in Upcoming instead.
    final toConfirm =
        !live &&
            !waiting &&
            offer == null &&
            next != null &&
            _isConfirmed(next) &&
            offered != null &&
            offered.scheduledAt.isAfter(now) &&
            _beforeReservation(offered, upcoming.asData?.value.following)
        ? offered
        : null;
    // Wake once for the next real change. At the scheduled time refresh the
    // trip status, then allow a delayed confirmed ride its two-hour window.
    final boundaries = [
      if (offer != null) offer.scheduledAt,
      if (!live && !waiting && next?.tripScheduledAt?.isAfter(now) == true)
        next!.tripScheduledAt!,
      if (waiting) ?lateJourneyCutoff(next),
      if (ride is RideBoarded) ?ride.overnightCutoff,
      if (declined.isNotEmpty) declined.first.tripScheduledAt!,
    ]..sort();
    _watchDeparture(boundaries.firstOrNull);
    final terminal =
        ride != null &&
        ride is! RidePending &&
        ride is! RideReserved &&
        ride is! RideBoarded;
    final showNext =
        !live &&
        (journey != null ||
            (terminal && next != null) ||
            (_decline != null && !waiting));
    final shown = showNext ? null : ride;
    final detail = journey != null
        ? null
        : shown == null
        ? _matchingUpcomingDetail(next)
        : _lastDetail;
    ref.listen(homeMembershipProvider(widget.client), (before, after) {
      if (after.isLoading && before?.hasValue == true) {
        ref.invalidate(_planRequests(widget.client));
      }
    });
    // Upcoming starts after the trip in the main card instead of repeating it.
    // An offer or a failed status read leaves the next trip for Upcoming.
    final shownAbove = journey != null || (!_hasRide && lifecycleAsync.hasError)
        ? null
        : switch (shown) {
            null => next?.id,
            RidePending(:final reservationId) ||
            RideReserved(:final reservationId) => reservationId,
            _ => null,
          };
    // The main card already covers the undecided and empty-plan states.
    final showUpcoming =
        !waiting &&
        !_usesLiveJourney(shown) &&
        (upcomingBelow(upcoming.asData?.value, shownAbove) != null ||
            upcoming.asData == null ||
            (journey == null &&
                next == null &&
                plan?.access.canReserve != true));
    final needsPlan =
        shown == null &&
        next == null &&
        journey == null &&
        plan?.access.canReserve != true;

    // Keep signup guidance off the reservation and boarding screens, even
    // while the first membership and journey reads are still in flight.
    final reminders =
        needsPlan &&
            plan != null &&
            plan.coverage == null &&
            plan.upcomingCoverage == null &&
            upcoming.hasValue &&
            lifecycleAsync.hasValue &&
            (widget.client.offerRideAlerts ||
                (widget.userData.phone != null &&
                    widget.userData.email == null))
        ? RiderReminders(
            key: ValueKey((
              widget.client,
              widget.client.sessionGeneration,
              widget.userData.id,
            )),
            client: widget.client,
            account: widget.userData,
          )
        : null;

    return Scaffold(
      backgroundColor: context.appColors.backgroundDefault,
      // No TextField lives directly in this tab, so it never needs to shrink
      // for the keyboard — and a stuck/phantom bottom inset (seen on some
      // OEM ROMs after a dialog's keyboard closes) must not squash it either.
      resizeToAvoidBottomInset: false,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 512),
            child: RefreshIndicator(
              onRefresh: _refresh,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.phoneEdge,
                  12,
                  AppSpacing.phoneEdge,
                  AppSpacing.sectionGap,
                ),
                children: [
                  if (!_usesLiveJourney(shown)) ...[
                    _buildGreetingHeader(
                      shown,
                      hideReservation: journey != null,
                    ),
                    const SizedBox(height: 20),
                  ],
                  ...(_hasRide
                      ? _buildLifecycleSection(
                          shown,
                          journey: journey,
                          hasSkippedJourney: declined.isNotEmpty,
                        )
                      : lifecycleAsync.when(
                          data: (state) => _buildLifecycleSection(state),
                          loading: () => [const CommuterSkeleton.journey()],
                          error: (err, st) => [_buildErrorCard(err)],
                        )),
                  if (waiting && (offer != null || _decline != null)) ...[
                    const SizedBox(height: 16),
                    _buildNoReservationCard(offer),
                  ],
                  for (final skipped in declined) ...[
                    const SizedBox(height: 12),
                    _buildSkippedJourney(skipped),
                  ],
                  if (showNext && ride is RideCompleted)
                    ..._buildCompletedSection(ride.reservationId),
                  if (_hasRide &&
                      (lifecycleAsync.hasError ||
                          shown != null && detailAsync.hasError))
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Showing your last ride update. Refresh to check for changes.',
                          ),
                        ),
                        TextButton(
                          onPressed: _refresh,
                          child: const Text('Refresh'),
                        ),
                      ],
                    ),
                  const SizedBox(height: 16),
                  // After the plan card, so choosing a commute stays first.
                  ?reminders,
                  if (shown is RidePending) ...[
                    HomePlanSummary(
                      client: widget.client,
                      onOpen: widget.onShowWallet,
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (!needsPlan &&
                      shown is! RideCompleted &&
                      !_usesLiveJourney(shown)) ...[
                    _buildQuickActionsRow(
                      detail,
                      needsConfirmation:
                          journey != null || shown is RidePending,
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (toConfirm != null && !_usesLiveJourney(shown)) ...[
                    _buildConfirmNext(toConfirm, plan),
                    const SizedBox(height: AppSpacing.cardGap),
                  ],
                  if (showUpcoming) ...[
                    HomeUpcoming(
                      client: widget.client,
                      now: widget.now,
                      onSeeAll: widget.onShowTrips,
                      shownAbove: shownAbove,
                      title: shown is RideCompleted
                          ? 'Next commute'
                          : 'Upcoming',
                    ),
                    const SizedBox(height: AppSpacing.cardGap),
                  ],
                  if (!needsPlan &&
                      shown is! RidePending &&
                      !_usesLiveJourney(shown) &&
                      shown is! RideCompleted &&
                      shown is! RideBoarded) ...[
                    HomePlanSummary(
                      client: widget.client,
                      onOpen: widget.onShowWallet,
                    ),
                    const SizedBox(height: 16),
                  ],
                  if (!_usesLiveJourney(shown))
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        onPressed: widget.onShowRoutes,
                        // Start level with the cards, at the size of the
                        // other Home links.
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.only(right: 12),
                        ),
                        icon: const Icon(Icons.route_outlined, size: 18),
                        label: const Text(
                          'Routes',
                          style: TextStyle(fontSize: 12),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------------
  // Greeting header
  // ---------------------------------------------------------------------

  bool _usesLiveJourney(RideLifecycleState? state) =>
      state is RideBoarded ||
      state is RideReserved &&
          state.tripId != null &&
          _lastDetail?.trip?.status ==
              wire.ReservationDetailTripStatusEnum.active;

  Widget _buildGreetingHeader(
    RideLifecycleState? state, {
    CommuterTripSnapshot? snapshot,
    bool hideReservation = false,
  }) {
    final colors = context.appColors;
    final ready = state is! RideBoarded && boardingReady(snapshot, _lastDetail);
    final nextValue = !hideReservation && state == null && _hasRide
        ? ref.watch(homeJourneyWindowProvider(widget.client))
        : null;
    final next = nextValue != null && canRetainHomeData(nextValue)
        ? nextValue.value?.next
        : null;
    final nextConfirmed =
        next?.status == wire.ReservationStatusEnum.reserved ||
        next?.status == wire.ReservationStatusEnum.pending &&
            next?.journeyConfirmed == true;
    final now = widget.now().toUtc();
    final tomorrow =
        (_lastDetail?.reservation.travelDate.toDateTime() ??
            next?.travelDate.toDateTime()) ==
        DateTime(now.year, now.month, now.day + 1);
    final subtitle = ready
        ? 'Board now at ${_lastDetail?.pickupStop?.name ?? 'your pickup'}.'
        : switch (state) {
            RideReserved() =>
              pickupPhase(snapshot, _lastDetail) == PickupPhase.approaching
                  ? 'Your bus is approaching ${_lastDetail?.pickupStop?.name ?? 'your pickup'}.'
                  : tomorrow
                  ? 'Your journey is confirmed for tomorrow.'
                  : 'Your journey is confirmed for this departure.',
            RideBoarded() =>
              _lastDetail?.dropoffStop?.name == null
                  ? 'You are on your way.'
                  : 'You are on your way to ${_lastDetail!.dropoffStop!.name}.',
            RideCompleted() => 'Your commute is complete.',
            RidePending() => 'Review and confirm your next journey.',
            _ =>
              nextConfirmed
                  ? (tomorrow
                        ? 'Your journey is confirmed for tomorrow.'
                        : 'Your upcoming journey is confirmed.')
                  : next != null
                  ? (tomorrow
                        ? 'Your commute is ready for tomorrow.'
                        : 'Review and confirm your next journey.')
                  : 'Your commute at a glance.',
          };

    final heading = ready
        ? 'Your bus is here'
        : state is RideCompleted
        ? "You've arrived, $_firstName"
        : state is RideBoarded
        ? 'Trip in progress'
        : '$_greeting, $_firstName';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Semantics(
              excludeSemantics: true,
              label: '$heading. $subtitle',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    heading,
                    style: AppTypography.heading1.copyWith(
                      fontFamily: 'Poppins',
                      fontSize: 20,
                      letterSpacing: -.4,
                      color: colors.textPrimary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: AppTypography.caption.copyWith(
                      fontFamily: 'Poppins',
                      color: colors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          ...commuterHeaderActions(context, onNotifications: _showInbox),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------
  // Lifecycle-driven section
  //
  // This is the piece that actually answers "render a given UI at a
  // particular time within the ride lifecycle": one card (or two, for
  // loading/error) per RideLifecycleState, sitting between the greeting
  // and the stats row.
  // ---------------------------------------------------------------------

  List<Widget> _buildLifecycleSection(
    RideLifecycleState? state, {
    wire.MembershipNextJourney? journey,
    bool hasSkippedJourney = false,
  }) {
    final colors = context.appColors;
    return switch (state) {
      null => [_buildNoReservationCard(journey)],

      RidePending(:final reservationId) => [
        if (reservationId == null)
          _buildPendingCard()
        else
          _buildReviewCard(reservationId, _lastDetail),
      ],

      RideReserved(:final etaPhase, :final reservationId, :final tripId) => [
        if (_lastDetail?.trip?.status ==
            wire.ReservationDetailTripStatusEnum.active)
          _buildLiveJourney(state)
        else
          _buildReservedCard(
            etaPhase,
            reservationId == null ? null : _lastDetail,
            seatAllocated: tripId != null,
            reservationId: reservationId,
          ),
      ],

      RideBoarded() => [_buildLiveJourney(state)],
      RideCompleted(:final reservationId) => _buildCompletedSection(
        reservationId,
      ),

      RideDeclined() => [
        if (!hasSkippedJourney)
          _buildStatusCard(
            icon: Icons.event_busy_rounded,
            title: 'Not travelling',
            message: 'Check Trips for your upcoming journeys.',
            accentColor: colors.actionSecondary,
          ),
      ],

      RideUnseated() => [
        _buildStatusCard(
          icon: Icons.airline_seat_recline_normal_rounded,
          title: 'Journey not confirmed',
          message: 'Check Trips for your upcoming journeys.',
          accentColor: colors.warning,
        ),
      ],

      RideNoShow() => [
        _buildStatusCard(
          icon: Icons.timer_off_rounded,
          title: 'Marked as no-show',
          message: "We didn't see you board for this trip.",
          accentColor: colors.error,
        ),
      ],

      RideReleased() => [
        _buildStatusCard(
          icon: Icons.event_available_rounded,
          title: 'Seat released',
          message: 'Your seat was released back to the pool.',
          accentColor: colors.textSecondary,
        ),
      ],

      RideOperatorCancelled() => [
        _buildStatusCard(
          icon: Icons.report_gmailerrorred_rounded,
          title: 'Trip cancelled',
          message:
              'The operator cancelled this trip. Sorry for the inconvenience.',
          accentColor: colors.error,
        ),
      ],
    };
  }

  Widget _buildErrorCard(Object? error) {
    final colors = context.appColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            "Couldn't load your ride status",
            style: TextStyle(
              color: colors.textPrimary,
              fontSize: 16,
              fontFamily: AppTypography.fontFamily,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          if (error is OfflineException)
            SavedBoardingButton(client: widget.client),
          TextButton(onPressed: _refresh, child: const Text('Try again')),
        ],
      ),
    );
  }

  wire.ReservationDetail? _matchingUpcomingDetail(wire.Reservation? row) {
    if (row == null) return null;
    final value = ref.watch(homeUpcomingDetailProvider(widget.client));
    final candidate = canRetainHomeData(value) ? value.value : null;
    return candidate?.reservation.id == row.id &&
            candidate?.reservation.tripId == row.tripId &&
            candidate?.reservation.status == row.status &&
            (candidate?.reservation.journeyConfirmed == true) ==
                (row.journeyConfirmed == true)
        ? candidate
        : null;
  }

  // A paid upcoming plan can have different stops from the current one.
  wire.CommuteLegView? _currentLeg(
    wire.Membership? plan,
    wire.MembershipNextJourney journey,
  ) {
    final commute = plan?.commute;
    final day = journey.travelDate;
    if (commute == null ||
        plan?.coverage?.endsAt?.isAfter(journey.scheduledAt) != true ||
        day.compareTo(commute.effectiveFrom) < 0 ||
        (commute.effectiveTo != null &&
            day.compareTo(commute.effectiveTo!) >= 0)) {
      return null;
    }
    final direction =
        journey.direction == wire.MembershipNextJourneyDirectionEnum.return_
        ? wire.CommuteLegViewDirectionEnum.return_
        : wire.CommuteLegViewDirectionEnum.outbound;
    return commute.legs.where((leg) => leg.direction == direction).firstOrNull;
  }

  // Only confirming is offered here. Skipping uses the main card for Undo,
  // which would hide the boarding pass of the trip already booked.
  Widget _buildConfirmNext(
    wire.MembershipNextJourney journey,
    wire.Membership? plan,
  ) {
    final colors = context.appColors;
    final stops = _currentLeg(plan, journey);
    final leg =
        journey.direction == wire.MembershipNextJourneyDirectionEnum.return_
        ? 'Coming back'
        : 'Going';
    final time = DateFormat('h:mm a').format(journey.scheduledAt.toUtc());
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        Text(
          'Next trip to confirm',
          style: AppTypography.label.copyWith(
            fontSize: 16,
            fontWeight: FontWeight.w600,
            color: colors.textPrimary,
          ),
        ),
        const SizedBox(height: AppSpacing.cardGap),
        Material(
          key: const ValueKey('home-confirm-next'),
          color: colors.surfaceElevated,
          shape: MobileDesign.cardShape(colors.borderSubtle),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    HomeDateTile(date: journey.travelDate.toDateTime()),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            stops == null
                                ? leg
                                : '${stops.pickupName} → ${stops.dropoffName}',
                            style: AppTypography.label.copyWith(
                              fontWeight: FontWeight.w600,
                              fontFamilyFallback: const ['Inter'],
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            stops == null
                                ? 'Departs $time'
                                : '$leg · Departs $time',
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
                _pillButton(
                  label: RideActions.confirm,
                  filled: true,
                  onTap: () => _decideJourney(journey, true),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildSkippedJourney(wire.Reservation row) {
    final outbound = row.direction == wire.ReservationDirectionEnum.outbound;
    final departure = row.tripScheduledAt!.toUtc();
    final when = DateFormat('EEE, d MMM · h:mm a').format(departure);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text("Skipped · ${outbound ? 'Going' : 'Coming back'} · $when"),
            TextButton(
              onPressed: _deciding || _decline != null
                  ? null
                  : () {
                      if (!departure.isAfter(widget.now().toUtc())) {
                        refreshHomeOverview(ref, widget.client);
                        _actionMessage('That departure has passed.');
                        return;
                      }
                      _saveDecision(
                        true,
                        row.travelDate,
                        outbound
                            ? CommuteDirection.outbound
                            : CommuteDirection.returning,
                        tripId: row.tripId,
                      );
                    },
              child: const Text("I'm travelling after all"),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildNoReservationCard(wire.MembershipNextJourney? journey) {
    // Before every other gate. The rider has made a choice that is still in
    // flight, and the control to reverse it must outlive a membership or
    // reservation refetch landing inside the undo window: the timer keeps
    // running regardless, so losing Undo here would commit a decline the
    // rider can no longer take back.
    if (_decline != null) {
      return Card(
        child: ListTile(
          title: const Text('Skipping this journey'),
          subtitle: const Text('Saving in a few seconds…'),
          trailing: TextButton(
            onPressed: () {
              _decline?.cancel();
              setState(() => _decline = null);
            },
            child: const Text('Undo'),
          ),
        ),
      );
    }
    final upcomingState = ref.watch(homeJourneyWindowProvider(widget.client));
    final upcoming = journey == null ? upcomingState.asData?.value.next : null;
    if (upcoming != null &&
        upcoming.status == wire.ReservationStatusEnum.pending &&
        upcoming.journeyConfirmed != true) {
      return _buildReviewCard(upcoming.id, _matchingUpcomingDetail(upcoming));
    }
    if (upcoming != null && _isConfirmed(upcoming)) {
      final detail = _matchingUpcomingDetail(upcoming);
      return _buildReservedCard(
        const EtaPhase(isEstimated: true),
        detail,
        seatAllocated: upcoming.status == wire.ReservationStatusEnum.reserved,
        reservationId: upcoming.id,
      );
    }
    final colors = context.appColors;
    final plan = ref.watch(homeMembershipProvider(widget.client)).asData?.value;
    if (journey == null &&
        plan != null &&
        (plan.access.canReserve || plan.upcomingCoverage != null)) {
      if (upcomingState.isLoading) return const CommuterSkeleton.journey();
      if (upcomingState.hasError) return _buildErrorCard(upcomingState.error);
      return _buildStatusCard(
        icon: Icons.event_available_rounded,
        title: 'No upcoming departures',
        message: 'Your next journey will appear here when it’s scheduled.',
        accentColor: colors.actionSecondary,
      );
    }
    if (journey == null) {
      if (plan == null ||
          plan.coverage != null ||
          plan.upcomingCoverage != null) {
        return HomePlanSummary(
          client: widget.client,
          onOpen: widget.onShowWallet,
        );
      }
      return _PlanStart(
        client: widget.client,
        onOpen: () => _openRidePage(StandbyPage(client: widget.client)),
        onViewPayment: _viewPayment,
      );
    }
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final today = ref.watch(homeServiceDayProvider).toDateTime(utc: true);
    final day = journey.travelDate.toDateTime(utc: true);
    final when = switch (day.difference(today).inDays) {
      0 => 'today',
      1 => 'tomorrow',
      _ => 'on ${DateFormat('EEE, d MMM').format(day)}',
    };
    final leg =
        journey.direction == wire.MembershipNextJourneyDirectionEnum.return_
        ? 'Coming back'
        : 'Going';
    final time = DateFormat('h:mm a').format(journey.scheduledAt.toUtc());
    final stops = _currentLeg(plan, journey);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(24),
        boxShadow: isDark
            ? null
            : [
                BoxShadow(
                  color: colors.textPrimary.withValues(alpha: 0.05),
                  blurRadius: 18,
                  offset: const Offset(0, 6),
                ),
              ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '$leg $when · $time',
            style: TextStyle(
              color: colors.textPrimary,
              fontSize: 17,
              fontFamily: AppTypography.fontFamily,
              fontWeight: FontWeight.w600,
              height: 1.4,
            ),
          ),
          if (stops != null) ...[
            const SizedBox(height: 8),
            Text(
              '${stops.pickupName} to ${stops.dropoffName}',
              style: AppTypography.label,
            ),
          ],
          const SizedBox(height: 4),
          Text(
            'Confirm now. Your bus details will appear here once assigned.',
            style: TextStyle(
              color: colors.textSecondary,
              fontSize: 14,
              fontFamily: AppTypography.fontFamily,
              fontWeight: FontWeight.w400,
              height: 1.5,
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: _pillButton(
                  label: RideActions.confirm,
                  filled: true,
                  onTap: () => _decideJourney(journey, true),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _pillButton(
                  label: 'Not travelling',
                  filled: false,
                  onTap: () => _decideJourney(journey, false),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPendingCard() {
    final colors = context.appColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color: colors.actionPrimaryDefault.withValues(alpha: 0.3),
        ),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 20,
            height: 20,
            child: CircularProgressIndicator(
              strokeWidth: 2.5,
              color: colors.actionPrimaryDefault,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Text(
              'Confirming your reservation…',
              style: TextStyle(
                color: colors.textPrimary,
                fontSize: 15,
                fontFamily: AppTypography.fontFamily,
                fontWeight: FontWeight.w600,
                height: 1.3,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildReservedCard(
    EtaPhase etaPhase,
    wire.ReservationDetail? detail, {
    bool seatAllocated = true,
    String? reservationId,
  }) {
    final id = detail?.reservation.id ?? reservationId;
    return HomeJourneyCard(
      confirmed: true,
      now: widget.now,
      detail: detail,
      seatAllocated: seatAllocated,
      isActive: _foreground && widget.isActive && !_covered,
      onDetails: id == null
          ? widget.onShowTrips
          : () => _openRidePage(
              TripDetailsPage(client: widget.client, reservationId: id),
            ),
      onAction: id == null
          ? _onShowBoardingPass
          : () => _openRidePage(
              PassTab(
                client: widget.client,
                initialReservationId: id,
                initialDetail: detail,
              ),
              refreshOnReturn: false,
            ),
    );
  }

  Widget _buildLiveJourney(RideLifecycleState state) {
    final tripId = switch (state) {
      RideBoarded(:final tripId) => tripId,
      RideReserved(:final tripId) => tripId,
      _ => null,
    };
    final detail = _lastDetail;
    if (tripId == null) {
      return _buildReservedCard(
        const EtaPhase(isEstimated: true),
        detail,
        seatAllocated: false,
      );
    }
    return TripTrackingPage(
      key: ValueKey('home-tracking-$tripId'),
      client: widget.client,
      tripId: tripId,
      mapBuilder: widget.mapBuilder,
      isActive: widget.isActive && !_covered,
      onTripEnded: () {
        // Re-read the reservation. An ended trip is not necessarily completed.
        ref.invalidate(homeMembershipProvider(widget.client));
        ref.invalidate(rideLifecycleProvider);
        ref.invalidate(homeDetailProvider);
      },
      contentBuilder: (snapshot, map, error, loading) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _buildGreetingHeader(state, snapshot: snapshot),
          const SizedBox(height: 20),
          LiveRideJourney(
            boarded: state is RideBoarded,
            quickActions: _buildQuickActionsRow(
              detail,
              boarded: state is RideBoarded ? state : null,
            ),
            boardingCodeTile:
                detail != null &&
                    widget.isActive &&
                    !_covered &&
                    (ModalRoute.isCurrentOf(context) ?? true)
                ? HomeBoardingCode(
                    key: ValueKey((
                      widget.client,
                      widget.client.sessionGeneration,
                      detail.reservation.id,
                      tripId,
                    )),
                    client: widget.client,
                    reservationId: detail.reservation.id,
                    tripId: tripId,
                  )
                : null,
            detail: detail,
            snapshot: snapshot,
            map: map,
            error: error,
            loading: loading,
            onDetails: detail == null
                ? widget.onShowTrips
                : () => _openRidePage(
                    TripDetailsPage(
                      client: widget.client,
                      reservationId: detail.reservation.id,
                    ),
                  ),
            onExpand: () => _openRidePage(
              TripTrackingPage(
                client: widget.client,
                tripId: tripId,
                detail: detail,
                mapBuilder: widget.mapBuilder,
              ),
            ),
            onBoardingPass: () => _openRidePage(
              PassTab(
                client: widget.client,
                initialReservationId: detail?.reservation.id,
                initialDetail: detail,
              ),
              refreshOnReturn: false,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildReviewCard(
    String reservationId,
    wire.ReservationDetail? detail,
  ) {
    return HomeJourneyCard(
      confirmed: false,
      now: widget.now,
      detail: detail,
      onAction: () => _openRidePage(
        ConfirmRidePage(client: widget.client, reservationId: reservationId),
      ),
    );
  }

  List<Widget> _buildCompletedSection(String reservationId) {
    final details = ref.watch(homeReservationDetailProvider);
    final detail = details.asData?.value;
    return [
      CompletedRideSummary(
        detail: detail,
        remainingRides: ref
            .watch(homeMembershipProvider(widget.client))
            .asData
            ?.value
            .entitlements
            .remainingRides,
        onDetails: () => _openRidePage(
          TripDetailsPage(client: widget.client, reservationId: reservationId),
        ),
        onReceipt: () => _openRidePage(
          TripReceiptPage(client: widget.client, reservationId: reservationId),
        ),
      ),
      if (detail != null &&
          detail.reservation.id == reservationId &&
          detail.reservation.status == wire.ReservationStatusEnum.boarded &&
          detail.trip?.status ==
              wire.ReservationDetailTripStatusEnum.completed) ...[
        const SizedBox(height: 24),
        RideRatingCard(
          key: ValueKey(reservationId),
          client: widget.client,
          reservationId: reservationId,
          initialStars: detail.rating?.stars,
          onSubmitted: () => ref.invalidate(
            homeDetailProvider((widget.client, reservationId)),
          ),
        ),
      ] else if (details.hasError) ...[
        const SizedBox(height: 12),
        TextButton(
          onPressed: () => ref.invalidate(
            homeDetailProvider((widget.client, reservationId)),
          ),
          child: const Text('Load ride feedback'),
        ),
      ],
    ];
  }

  Widget _buildStatusCard({
    required IconData icon,
    required String title,
    required String message,
    required Color accentColor,
  }) {
    final colors = context.appColors;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(24),
        boxShadow: isDark
            ? null
            : [
                BoxShadow(
                  color: colors.textPrimary.withValues(alpha: 0.05),
                  blurRadius: 18,
                  offset: const Offset(0, 6),
                ),
              ],
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: accentColor.withValues(alpha: 0.12),
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: accentColor, size: 20),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: colors.textPrimary,
                    fontSize: 16,
                    fontFamily: AppTypography.fontFamily,
                    fontWeight: FontWeight.w600,
                    height: 1.3,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  message,
                  style: TextStyle(
                    color: colors.textSecondary,
                    fontSize: 13,
                    fontFamily: AppTypography.fontFamily,
                    fontWeight: FontWeight.w400,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _pillButton({
    required String label,
    required bool filled,
    required VoidCallback onTap,
  }) {
    final style = ButtonStyle(
      padding: const WidgetStatePropertyAll(
        EdgeInsets.symmetric(horizontal: 6, vertical: 14),
      ),
      minimumSize: const WidgetStatePropertyAll(
        Size(48, MobileDesign.commuterTarget),
      ),
      foregroundColor: filled
          ? null
          : WidgetStatePropertyAll(context.appColors.textPrimary),
    );
    final action = _deciding ? null : onTap;
    final child = Text(label, textAlign: TextAlign.center);
    return filled
        ? FilledButton(onPressed: action, style: style, child: child)
        : TextButton(onPressed: action, style: style, child: child);
  }

  // ---------------------------------------------------------------------
  // Quick Actions
  // ---------------------------------------------------------------------
  Widget _buildQuickActionsRow(
    wire.ReservationDetail? detail, {
    bool needsConfirmation = false,
    RideBoarded? boarded,
  }) {
    final colors = context.appColors;
    final row = detail?.reservation;
    final confirmed =
        boarded != null ||
        row?.status == wire.ReservationStatusEnum.reserved ||
        row?.status == wire.ReservationStatusEnum.boarded ||
        row?.journeyConfirmed == true;
    final id = confirmed ? boarded?.reservationId ?? row?.id : null;
    final trip = detail?.trip;
    final assignedTrip =
        id != null &&
        trip != null &&
        trip.id == row?.tripId &&
        (trip.status == wire.ReservationDetailTripStatusEnum.active ||
            trip.status == wire.ReservationDetailTripStatusEnum.scheduled);
    // Driver assignment is independent of vehicle assignment. Only look up
    // the private contact details after a tap, inside the contact window.
    final tooEarly =
        trip != null &&
        trip.scheduledAt.isAfter(
          widget.now().toUtc().add(const Duration(hours: 48)),
        );
    final actions = [
      QuickAction(
        icon: Icons.info_outline,
        figmaIcon: CommuterIcon.info,
        label: boarded != null ? 'Trip details' : 'Pickup info',
        onTap: id == null
            ? null
            : () => _openRidePage(
                TripDetailsPage(client: widget.client, reservationId: id),
              ),
      ),
      QuickAction(
        icon: Icons.phone_outlined,
        label: 'Call driver',
        onTap: !assignedTrip || tooEarly ? null : () => _callDriver(detail!),
      ),
      QuickAction(
        icon: Icons.share_outlined,
        label: 'Share trip',
        onTap: !assignedTrip
            ? null
            : () => _openRidePage(
                TripSharingPage(client: widget.client, reservationId: id),
                refreshOnReturn: false,
              ),
      ),
      QuickAction(
        icon: Icons.help_outline_rounded,
        label: 'Support',
        onTap: widget.onShowSupport,
      ),
    ];
    final hint = needsConfirmation || row != null && !confirmed
        ? 'Confirm your ride to see pickup details, contact your driver and share your trip.'
        : detail == null
        ? 'Pickup, calling and sharing need a confirmed ride with trip details.'
        : !assignedTrip
        ? 'Calling and sharing will be available once your trip is assigned.'
        : tooEarly
        ? 'You can call your driver within 48 hours of departure.'
        : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Quick actions',
          style: AppTypography.label.copyWith(
            fontSize: 16,
            fontWeight: FontWeight.w600,
            color: colors.textPrimary,
          ),
        ),
        if (hint != null) ...[
          const SizedBox(height: 4),
          Text(
            hint,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
        ],
        const SizedBox(height: AppSpacing.cardGap),
        LayoutBuilder(
          builder: (context, constraints) {
            final columns =
                constraints.maxWidth <
                    MediaQuery.textScalerOf(context).scale(12) * 28
                ? 2
                : actions.length;
            final width = (constraints.maxWidth - (columns - 1) * 8) / columns;
            return Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final action in actions)
                  SizedBox(
                    width: width,
                    child: _buildQuickActionButton(action),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }

  Widget _buildQuickActionButton(QuickAction action) {
    final colors = context.appColors;
    final enabled = action.onTap != null;
    final iconColor = !enabled
        ? colors.textTertiary
        : action.icon == Icons.phone_outlined
        ? colors.actionSecondary
        : colors.iconDefault;
    return Semantics(
      button: true,
      enabled: enabled,
      child: Material(
        color: enabled ? colors.surfaceElevated : colors.backgroundDefault,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: colors.borderSubtle),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: action.onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 76),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.center,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  if (action.figmaIcon case final icon?)
                    FigmaCommuterIcon(icon, color: iconColor)
                  else
                    Icon(action.icon, color: iconColor, size: 24),
                  const SizedBox(height: 8),
                  Text(
                    action.label,
                    textAlign: TextAlign.center,
                    style: AppTypography.label.copyWith(
                      fontSize: 12,
                      color: enabled
                          ? colors.textPrimary
                          : colors.textSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

final _planRequests = FutureProvider.autoDispose
    .family<
      ({
        Set<wire.StandbyApplicationStateEnum> states,
        StandbyPayment? payment,
        String? purchaseId,
      }),
      CommuterApi
    >((ref, client) async {
      final generation = client.sessionGeneration;
      final requests = await client.standbyApplications();
      client.ensureSession(generation);
      final checkout = requests
          .where(
            (r) => r.state == wire.StandbyApplicationStateEnum.checkoutOpen,
          )
          .firstOrNull;
      final purchase = await linkedPurchase(client, checkout);
      client.ensureSession(generation);
      return (
        states: requests.map((r) => r.state).toSet(),
        payment: checkout == null ? null : standbyPayment(purchase),
        purchaseId: purchase?.id,
      );
    }, retry: noHomeRetry);

class _PlanStart extends ConsumerWidget {
  const _PlanStart({
    required this.client,
    required this.onOpen,
    required this.onViewPayment,
  });
  final ValueChanged<String?> onViewPayment;
  final CommuterApi client;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final requests = ref.watch(_planRequests(client));
    if (requests.isLoading && !requests.hasValue) {
      return const CommuterSkeleton.summary('Loading your requests');
    }
    final states =
        requests.value?.states ?? <wire.StandbyApplicationStateEnum>{};
    final payment = requests.value?.payment;
    final purchaseId = requests.value?.purchaseId;
    final (title, description, action) = payment != null
        ? (
            payment.title,
            payment.message,
            purchaseId == null ? 'View payments' : 'View payment',
          )
        : states.contains(wire.StandbyApplicationStateEnum.offered)
        ? ('Offer ready', 'Check your route, fare and dates.', 'Review offer')
        : states.contains(wire.StandbyApplicationStateEnum.submitted)
        ? (
            'Request sent',
            'We’ll notify you when your offer is ready.',
            'View request',
          )
        : (
            'Plan your commute',
            'Choose a route, request an offer and pay to start travelling.',
            'Find my commute',
          );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            Text(description),
            if (requests.hasError)
              TextButton(
                onPressed: () => ref.invalidate(_planRequests(client)),
                child: const Text('Retry checking offers'),
              ),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: payment == null
                  ? onOpen
                  : () => onViewPayment(purchaseId),
              child: Text(action),
            ),
          ],
        ),
      ),
    );
  }
}
