import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/pass_tab.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Trips/trip_status.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/trip_tracking_page.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import '../Tabs/commuter_preference.dart';
import '../Tabs/help_support_page.dart';
import 'ride_rating_card.dart';
import 'confirm_ride_page.dart';
import 'ride_actions.dart';
import 'trip_receipt_page.dart';

String _formatWeekdayDay(DateTime date) =>
    DateFormat('EEE · d MMM').format(date).toUpperCase();

String _formatWeekdayDayShort(DateTime date) =>
    DateFormat('EEE, d MMM').format(date);

// Schedules use Ghana time (UTC+0), not the device's timezone.
String _formatTime(DateTime date) => DateFormat('h:mm a').format(date.toUtc());

/// Trip details for a single reservation, driven by
/// `GET /v1/me/reservations/{id}` (see `ReservationDetail` in trotxi_client).
///
/// The dark hero-card layout is used for outcomes the rider still cares
/// about experiencing (awaiting confirmation, confirmed, completed); outcomes
/// where the ride didn't happen as booked (missed, declined, cancelled,
/// unseated) get a plainer summary card plus a short explanation instead.
class TripDetailsPage extends StatefulWidget {
  const TripDetailsPage({
    super.key,
    required this.client,
    required this.reservationId,
    this.onReservationChanged,
    this.initialReservation,
  });

  final CommuterApi client;
  final String reservationId;
  final ValueChanged<Reservation>? onReservationChanged;
  final Reservation? initialReservation;

  @override
  State<TripDetailsPage> createState() => _TripDetailsPageState();
}

class _TripDetailsPageState extends State<TripDetailsPage> {
  ReservationDetail? _detail;
  bool _loading = true;
  Object? _error;
  late Reservation? _lastReported = widget.initialReservation;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _report(Reservation reservation) {
    final previous = _lastReported;
    _lastReported = reservation;
    final changed =
        previous != null &&
        (previous.version != reservation.version ||
            previous.status != reservation.status ||
            (previous.journeyConfirmed ?? false) !=
                (reservation.journeyConfirmed ?? false) ||
            previous.tripId != reservation.tripId ||
            previous.tripStatus != null &&
                previous.tripStatus != reservation.tripStatus);
    if (changed) {
      widget.onReservationChanged?.call(reservation);
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final detail = await widget.client.reservationDetail(
        widget.reservationId,
      );
      if (!mounted) return;
      _report(detail.reservation);
      setState(() {
        _detail = detail;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _loading = false;
      });
      debugPrint('Error loading reservation ${widget.reservationId}: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: CommuterDetailBar(title: const Text('Trip details')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: RefreshIndicator(
              onRefresh: _load,
              color: colors.actionPrimaryDefault,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const AppPageInsets(),
                children: _buildBody(context),
              ),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _buildBody(BuildContext context) {
    final colors = context.appColors;
    final detail = _detail;

    if (_loading && detail == null) {
      return [
        const SizedBox(height: 60),
        Center(
          child: CircularProgressIndicator(color: colors.actionPrimaryDefault),
        ),
      ];
    }

    if (detail == null) {
      return [const SizedBox(height: 24), _buildErrorCard(context)];
    }

    final outcome = tripOutcomeOf(
      detail.reservation.status,
      tripStatus: detail.trip?.status.name,
      journeyConfirmed: detail.reservation.journeyConfirmed == true,
    );
    final isHappyPath = switch (outcome) {
      TripOutcome.pending ||
      TripOutcome.confirmed ||
      TripOutcome.boarded ||
      TripOutcome.completed => true,
      _ => false,
    };

    return [
      Align(
        alignment: Alignment.centerLeft,
        child: _buildStatusPill(context, outcome),
      ),
      const SizedBox(height: 12),
      Text(
        '${_formatWeekdayDayShort(detail.reservation.travelDate.toDateTime())} · '
        '${directionLabel(detail.reservation.direction)}',
        style: AppTypography.caption.copyWith(color: colors.textSecondary),
      ),
      const SizedBox(height: 16),
      isHappyPath
          ? _buildHeroCard(context, detail)
          : _buildSummaryCard(context, detail, outcome),
      if (!isHappyPath) ...[
        const SizedBox(height: 16),
        _buildExplanationCard(context, outcome),
        TextButton.icon(
          onPressed: () => Navigator.of(context).push<void>(
            MaterialPageRoute(
              builder: (_) => CommutePreferencesPage(client: widget.client),
            ),
          ),
          icon: const Icon(Icons.route_outlined),
          label: const Text('Check my commute'),
        ),
      ],
      if (detail.reservation.status != ReservationStatusEnum.pending &&
          (detail.trip?.vehicleLabel != null ||
              detail.trip?.vehiclePlate != null)) ...[
        const SizedBox(height: 20),
        _buildSectionTitle(context, 'Vehicle & boarding'),
        const SizedBox(height: 12),
        _buildVehicleCard(context, detail.trip!),
      ],
      ..._buildActions(context, detail, outcome),
      TextButton.icon(
        onPressed: () => Navigator.of(context).push<void>(
          MaterialPageRoute(
            builder: (_) => HelpSupportPage(
              client: widget.client,
              tripSummary: [
                if (detail.route != null) detail.route!.name,
                directionLabel(detail.reservation.direction),
                DateFormat(
                  'd MMM y',
                ).format(detail.reservation.travelDate.toDateTime(utc: true)),
                if (detail.trip != null) _formatTime(detail.trip!.scheduledAt),
                if (detail.receipt != null)
                  'Receipt ${detail.receipt!.reference}',
              ].join(' · '),
            ),
          ),
        ),
        icon: const Icon(Icons.help_outline),
        label: const Text('Get help with this trip'),
      ),
      if (outcome == TripOutcome.completed) ...[
        const SizedBox(height: 24),
        RideRatingCard(
          key: ValueKey(detail.reservation.id),
          client: widget.client,
          reservationId: detail.reservation.id,
          initialStars: detail.rating?.stars,
        ),
      ],
    ];
  }

  Widget _buildStatusPill(BuildContext context, TripOutcome outcome) {
    final color = tripOutcomeColor(context, outcome);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Text(
        tripOutcomeLabel(outcome).toUpperCase(),
        style: AppTypography.caption.copyWith(
          color: color,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }

  Widget _buildErrorCard(BuildContext context) {
    final colors = context.appColors;
    final error = _error;
    final message = error is TrotxiException
        ? error.message
        : "Couldn't load this trip";
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            message,
            style: AppTypography.label.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: 8),
          TextButton(onPressed: _load, child: const Text('Try again')),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------
  // Happy-path hero (pending / confirmed / completed)
  // ---------------------------------------------------------------------

  Widget _buildHeroCard(BuildContext context, ReservationDetail detail) {
    final colors = context.appColors;
    final pickup = detail.pickupStop;
    final dropoff = detail.dropoffStop;
    final title = pickup != null && dropoff != null
        ? '${pickup.name} → ${dropoff.name}'
        : detail.route?.name ?? 'Trip';
    final scheduledAt = detail.trip?.scheduledAt;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceStrong,
        borderRadius: BorderRadius.circular(22),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  _formatWeekdayDay(detail.reservation.travelDate.toDateTime()),
                  style: AppTypography.label.copyWith(
                    color: colors.onSurfaceStrong,
                    letterSpacing: 0.4,
                  ),
                ),
              ),
              if (scheduledAt != null)
                Text(
                  _formatTime(scheduledAt),
                  style: AppTypography.label.copyWith(
                    color: colors.onSurfaceStrong,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            title,
            style: AppTypography.title.copyWith(
              color: colors.onSurfaceStrong,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            directionLabel(detail.reservation.direction),
            style: AppTypography.caption.copyWith(
              color: colors.onSurfaceStrong.withValues(alpha: 0.72),
            ),
          ),
          const SizedBox(height: 18),
          _buildTimelineRow(
            context,
            filled: true,
            label: 'Pickup · ${pickup?.name ?? 'Not yet assigned'}',
          ),
          const SizedBox(height: 6),
          _buildTimelineRow(
            context,
            filled: false,
            label: 'Drop-off · ${dropoff?.name ?? 'Not yet assigned'}',
          ),
        ],
      ),
    );
  }

  Widget _buildTimelineRow(
    BuildContext context, {
    required bool filled,
    required String label,
  }) {
    final colors = context.appColors;
    return Row(
      children: [
        Container(
          width: 9,
          height: 9,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: filled ? colors.actionPrimaryDefault : Colors.transparent,
            border: Border.all(color: colors.onSurfaceStrong, width: 1.5),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: colors.onSurfaceStrong,
            ),
          ),
        ),
      ],
    );
  }

  // ---------------------------------------------------------------------
  // Plain summary (missed / declined / operator-cancelled / unseated)
  // ---------------------------------------------------------------------

  Widget _buildSummaryCard(
    BuildContext context,
    ReservationDetail detail,
    TripOutcome outcome,
  ) {
    final colors = context.appColors;
    final pickup = detail.pickupStop;
    final dropoff = detail.dropoffStop;
    final title = pickup != null && dropoff != null
        ? '${pickup.name} → ${dropoff.name}'
        : detail.route?.name ?? 'Trip';
    final scheduledAt = detail.trip?.scheduledAt;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: AppTypography.label.copyWith(
              color: colors.textPrimary,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 14),
          if (scheduledAt != null) ...[
            _buildSummaryRow(
              context,
              'Scheduled departure',
              _formatTime(scheduledAt),
            ),
            const Divider(height: 24),
          ],
          if (pickup != null) ...[
            _buildSummaryRow(context, 'Pickup', pickup.name),
            const Divider(height: 24),
          ],
          _buildSummaryRow(
            context,
            'Trip status',
            tripOutcomeLabel(outcome),
            valueColor: tripOutcomeColor(context, outcome),
          ),
        ],
      ),
    );
  }

  Widget _buildSummaryRow(
    BuildContext context,
    String label,
    String value, {
    Color? valueColor,
  }) {
    final colors = context.appColors;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Text(
            label,
            style: AppTypography.caption.copyWith(color: colors.textSecondary),
          ),
        ),
        const SizedBox(width: 16),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: AppTypography.label.copyWith(
              color: valueColor ?? colors.textPrimary,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildExplanationCard(BuildContext context, TripOutcome outcome) {
    final colors = context.appColors;
    final color = tripOutcomeColor(context, outcome);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Why this trip is marked ${tripOutcomeLabel(outcome).toLowerCase()}',
            style: AppTypography.label.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: 8),
          Text(
            tripOutcomeExplanation(outcome),
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------
  // Vehicle & boarding
  // ---------------------------------------------------------------------

  Widget _buildSectionTitle(BuildContext context, String title) {
    final colors = context.appColors;
    return Text(
      title,
      style: AppTypography.buttonAction.copyWith(color: colors.textPrimary),
    );
  }

  Widget _buildVehicleCard(BuildContext context, ReservationDetailTrip trip) {
    final colors = context.appColors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        children: [
          Container(
            width: 52,
            height: 52,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: colors.actionPrimaryDefault.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(
              Icons.directions_bus_filled_rounded,
              color: colors.actionSecondary,
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  trip.vehicleLabel ?? 'Assigned vehicle',
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                if (trip.vehiclePlate != null) ...[
                  const SizedBox(height: 2),
                  Text(
                    trip.vehiclePlate!,
                    style: AppTypography.caption.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------

  List<Widget> _buildActions(
    BuildContext context,
    ReservationDetail detail,
    TripOutcome outcome,
  ) {
    if (outcome == TripOutcome.completed) {
      return [
        const SizedBox(height: 24),
        OutlinedButton.icon(
          onPressed: () => Navigator.of(context).push<void>(
            MaterialPageRoute(
              builder: (_) => TripReceiptPage(
                client: widget.client,
                reservationId: detail.reservation.id,
              ),
            ),
          ),
          icon: const Icon(Icons.receipt_long_outlined),
          label: const Text('View receipt'),
        ),
      ];
    }
    if (outcome == TripOutcome.pending) {
      return [
        const SizedBox(height: 24),
        FilledButton(
          onPressed: () async {
            final result = await Navigator.of(context).push<Reservation>(
              MaterialPageRoute<Reservation>(
                builder: (_) => ConfirmRidePage(
                  client: widget.client,
                  reservationId: detail.reservation.id,
                ),
              ),
            );
            if (!mounted) return;
            if (result != null) _report(result);
            await _load();
          },
          child: const Text(RideActions.review),
        ),
      ];
    }
    if (outcome != TripOutcome.confirmed && outcome != TripOutcome.boarded) {
      return const [];
    }
    return [
      const SizedBox(height: 24),
      if (outcome == TripOutcome.confirmed &&
          (detail.reservation.status == ReservationStatusEnum.reserved ||
              (detail.reservation.status == ReservationStatusEnum.pending &&
                  detail.reservation.journeyConfirmed == true)))
        FilledButton.icon(
          icon: const Icon(Icons.qr_code_rounded),
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => PassTab(
                client: widget.client,
                initialReservationId: detail.reservation.id,
                initialDetail: detail,
              ),
            ),
          ),
          label: const Text(RideActions.showPass),
        ),
      if (detail.reservation.status == ReservationStatusEnum.pending &&
          detail.reservation.journeyConfirmed == true)
        const Text(
          'Your journey is confirmed and your boarding pass is ready. Bus details will follow.',
        ),
      if (detail.trip case final trip?
          when detail.reservation.status != ReservationStatusEnum.pending) ...[
        const SizedBox(height: 12),
        OutlinedButton.icon(
          icon: const Icon(Icons.near_me_outlined),
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => TripTrackingPage(
                client: widget.client,
                tripId: trip.id,
                detail: detail,
              ),
            ),
          ),
          label: const Text('Track trip'),
        ),
      ],
      if (outcome == TripOutcome.confirmed)
        TextButton.icon(
          onPressed: () => Navigator.of(context).push<void>(
            MaterialPageRoute(
              builder: (_) => CommutePreferencesPage(client: widget.client),
            ),
          ),
          icon: const Icon(Icons.edit_location_alt_outlined),
          label: const Text('Request a commute change'),
        ),
    ];
  }
}
