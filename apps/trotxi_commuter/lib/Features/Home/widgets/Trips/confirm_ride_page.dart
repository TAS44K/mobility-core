import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import '../Tabs/commuter_preference.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'ride_actions.dart';
import 'ride_journey_cards.dart';

bool departureChanged(Object error) =>
    error is ApiException &&
    const {
      'departure_unavailable',
      'service_started',
      'service_day_past',
      'coverage_required',
      'commute_unavailable',
      'travel_day_not_covered',
      'journey_rides_exhausted',
      'rides_unavailable',
    }.contains(error.code);

/// Figma 2444:694. Reviewing is read-only. The rider answers either way here,
/// for the reservation's date and direction: an unanswered ride is booked at
/// midnight, so "no" must be as easy to give as "yes".
class ConfirmRidePage extends StatefulWidget {
  const ConfirmRidePage({
    super.key,
    required this.client,
    required this.reservationId,
  });
  final CommuterApi client;
  final String reservationId;
  @override
  State<ConfirmRidePage> createState() => _ConfirmRidePageState();
}

class _ConfirmRidePageState extends State<ConfirmRidePage> {
  wire.ReservationDetail? _detail;
  String? _error;
  bool _loading = true, _saving = false, _changed = false;
  late final int _generation = widget.client.sessionGeneration;
  bool get _current =>
      mounted && _generation == widget.client.sessionGeneration;

  @override
  void initState() {
    super.initState();
    _load();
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
      if (!_current) return;
      if (detail.reservation.id != widget.reservationId) {
        throw const ApiException(
          502,
          'This reservation could not be verified.',
        );
      }
      setState(() => _detail = detail);
    } catch (e) {
      if (_current) {
        setState(
          () => _error = e is TrotxiException
              ? e.message
              : 'Could not load your ride. Please retry.',
        );
      }
    } finally {
      if (_current) setState(() => _loading = false);
    }
  }

  Future<void> _decide(wire.ReservationDecisionDecisionEnum decision) async {
    final detail = _detail;
    if (_saving || detail == null || !_current || !_canConfirm(detail)) return;
    final declining = decision == wire.ReservationDecisionDecisionEnum.decline;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final result = await widget.client.decideReservation(
        wire.ReservationDecision(
          (b) => b
            ..travelDate = detail.reservation.travelDate
            // The prompt already holds this date and direction. Naming the
            // trip would make the server look for it among journeys still on
            // offer, where a prompted one no longer is, and refuse the "no".
            ..tripId = declining ? null : detail.reservation.tripId
            ..direction =
                detail.reservation.direction ==
                    wire.ReservationDirectionEnum.outbound
                ? wire.ReservationDecisionDirectionEnum.outbound
                : wire.ReservationDecisionDirectionEnum.return_
            ..decision = decision,
        ),
      );
      if (!mounted || !_current) return;
      // The server may return unseated. Never claim confirmation optimistically.
      final messenger = ScaffoldMessenger.of(context);
      final route = ModalRoute.of(context);
      if (route != null && !route.isCurrent) {
        Navigator.of(context).removeRoute(route, result.reservation);
      } else {
        Navigator.of(context).pop(result.reservation);
      }
      if (declining) {
        messenger.showSnackBar(
          const SnackBar(
            content: Text('Saved. You are not travelling on this ride.'),
          ),
        );
      } else if (result.reservation.status ==
          wire.ReservationStatusEnum.unseated) {
        messenger.showSnackBar(
          const SnackBar(content: Text('No seat is available for this ride.')),
        );
      }
    } catch (e) {
      if (_current) {
        setState(() {
          _changed = departureChanged(e);
          _error = _changed
              ? 'This journey is no longer available. Check Home for your next journey.'
              : e is TrotxiException
              ? e.message
              : 'Could not save your answer. Please retry.';
        });
      }
    } finally {
      if (_current) setState(() => _saving = false);
    }
  }

  bool _canConfirm(wire.ReservationDetail detail) =>
      !_changed &&
      detail.reservation.status == wire.ReservationStatusEnum.pending &&
      detail.reservation.journeyConfirmed != true &&
      detail.trip?.status != wire.ReservationDetailTripStatusEnum.cancelled &&
      detail.trip?.status != wire.ReservationDetailTripStatusEnum.completed;

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final detail = _detail;
    final day = detail?.reservation.travelDate.toDateTime();
    final tomorrow = wire.Date.now(
      utc: true,
    ).toDateTime().add(const Duration(days: 1));
    final title = day == tomorrow
        ? "Confirm tomorrow's ride"
        : 'Confirm your ride';
    return PopScope<Object?>(
      canPop: !_saving,
      child: Scaffold(
        appBar: CommuterDetailBar(title: Text(title)),
        bottomNavigationBar: detail == null || _loading || !_canConfirm(detail)
            ? null
            : SafeArea(
                top: false,
                minimum: const AppPageInsets(top: 8, bottom: 8),
                child: Center(
                  heightFactor: 1,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 472),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_error != null)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              _error!,
                              style: AppTypography.bodySmall.copyWith(
                                color: c.error,
                              ),
                            ),
                          ),
                        FilledButton(
                          onPressed: _saving
                              ? null
                              : () => _decide(
                                  wire.ReservationDecisionDecisionEnum.confirm,
                                ),
                          child: Text(
                            _saving ? 'Saving…' : RideActions.confirm,
                          ),
                        ),
                        const SizedBox(height: 8),
                        OutlinedButton(
                          onPressed: _saving
                              ? null
                              : () => _decide(
                                  wire.ReservationDecisionDecisionEnum.decline,
                                ),
                          child: const Text(RideActions.decline),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 520),
              child: ListView(
                padding: const AppPageInsets(top: 16),
                children: [
                  Text(
                    detail != null &&
                            _canConfirm(detail) &&
                            day!.isAfter(wire.Date.now(utc: true).toDateTime())
                        ? 'Tell us if you are travelling. If you don’t answer by midnight, we’ll book you a seat if one is free.'
                        : 'Review your commute details before reserving your seat.',
                    style: AppTypography.bodySmall.copyWith(
                      color: c.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 24),
                  if (_loading)
                    const Center(child: CircularProgressIndicator()),
                  if (!_loading && detail != null) ...[
                    if (_changed) ...[
                      _field('Journey updated', _error!),
                      const SizedBox(height: 16),
                    ] else if (!_canConfirm(detail)) ...[
                      _field(
                        'Journey updated',
                        detail.reservation.journeyConfirmed == true ||
                                detail.reservation.status ==
                                    wire.ReservationStatusEnum.reserved
                            ? 'Your journey is already confirmed. Bus details will follow.'
                            : 'This ride is no longer awaiting confirmation.',
                      ),
                      const SizedBox(height: 16),
                    ],
                    AppSurface(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${DateFormat('EEE, d MMM').format(day!)} · ${detail.reservation.direction == wire.ReservationDirectionEnum.outbound ? 'Going' : 'Coming back'}',
                            style: AppTypography.caption.copyWith(
                              color: c.actionSecondary,
                            ),
                          ),
                          const SizedBox(height: 16),
                          Text(
                            rideJourneyName(detail),
                            style: AppTypography.title.copyWith(fontSize: 17),
                          ),
                          const SizedBox(height: 10),
                          Text(
                            detail.trip == null
                                ? 'Departure time will appear once assigned.'
                                : 'Departs ${DateFormat('h:mm a').format(detail.trip!.scheduledAt.toUtc())}',
                            style: AppTypography.caption.copyWith(
                              color: c.textSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    _field(
                      'Pickup point',
                      detail.pickupStop?.name ?? 'Not yet assigned',
                    ),
                    const SizedBox(height: 16),
                    _field(
                      'Drop-off',
                      detail.dropoffStop?.name ?? 'Not yet assigned',
                    ),
                    const SizedBox(height: 16),
                    _field(
                      'Route',
                      detail.route?.name ?? 'Your agreed commute',
                    ),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        icon: const Icon(
                          Icons.edit_location_alt_outlined,
                          size: 18,
                        ),
                        onPressed: _saving
                            ? null
                            : () => Navigator.push(
                                context,
                                MaterialPageRoute<void>(
                                  builder: (_) => CommutePreferencesPage(
                                    client: widget.client,
                                  ),
                                ),
                              ),
                        label: const Text('Request a commute change'),
                      ),
                    ),
                    Text(
                      'Our team reviews changes to your regular route and stops. Your current pickup applies to this ride.',
                      style: AppTypography.caption.copyWith(
                        color: c.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 16),
                    AppSurface(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Your commute plan',
                            style: AppTypography.label.copyWith(
                              color: c.actionSecondary,
                            ),
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Confirm that you will travel. Trotxi will arrange your bus; your subscription coverage is checked when you confirm.',
                            style: AppTypography.caption,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 24),
                  ],
                  if (_error != null && detail == null) ...[
                    const SizedBox(height: 16),
                    Text(
                      _error!,
                      style: AppTypography.bodySmall.copyWith(color: c.error),
                    ),
                    TextButton(
                      onPressed: _load,
                      child: const Text('Try again'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _field(String label, String value) => AppSurface(
    padding: const EdgeInsets.all(18),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: AppTypography.caption.copyWith(
            color: context.appColors.textSecondary,
          ),
        ),
        const SizedBox(height: 10),
        Text(value, style: AppTypography.label.copyWith(fontSize: 13)),
      ],
    ),
  );
}
