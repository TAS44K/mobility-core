import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import '../Payments/purchase_labels.dart';
import 'ride_journey_cards.dart';

class TripReceiptPage extends StatefulWidget {
  const TripReceiptPage({
    super.key,
    required this.client,
    required this.reservationId,
  });
  final CommuterApi client;
  final String reservationId;

  @override
  State<TripReceiptPage> createState() => _TripReceiptPageState();
}

class _TripReceiptPageState extends State<TripReceiptPage> {
  wire.ReservationDetail? _detail;
  String? _error;
  bool _loading = true;
  late final int _session = widget.client.sessionGeneration;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_session != widget.client.sessionGeneration) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final detail = await widget.client.reservationDetail(
        widget.reservationId,
      );
      widget.client.ensureSession(_session);
      if (mounted) setState(() => _detail = detail);
    } catch (error) {
      if (mounted && _session == widget.client.sessionGeneration) {
        setState(
          () => _error = error is wire.TrotxiException
              ? error.message
              : 'Could not load your receipt. Please try again.',
        );
      }
    } finally {
      if (mounted && _session == widget.client.sessionGeneration) {
        setState(() => _loading = false);
      }
    }
  }

  String _time(DateTime value) =>
      DateFormat('d MMM y · h:mm a').format(value.toUtc());
  Widget _row(String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 9),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: context.appColors.textSecondary,
            ),
          ),
        ),
        const SizedBox(width: 16),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: AppTypography.label,
          ),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    final detail = _detail;
    final receipt = detail?.receipt;
    return Scaffold(
      appBar: AppBar(title: const Text('Trip receipt')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: ListView(
            padding: const EdgeInsets.all(24),
            children: [
              if (_loading) const LinearProgressIndicator(),
              if (_error != null) ...[
                Text(_error!, style: TextStyle(color: c.error)),
                TextButton(onPressed: _load, child: const Text('Try again')),
              ],
              if (!_loading && detail != null) ...[
                Text(rideJourneyName(detail), style: AppTypography.heading3),
                const SizedBox(height: 8),
                Text(
                  DateFormat(
                    'EEE, d MMM y',
                  ).format(detail.reservation.travelDate.toDateTime()),
                  style: AppTypography.bodySmall.copyWith(
                    color: c.textSecondary,
                  ),
                ),
                const SizedBox(height: 24),
                if (receipt == null)
                  const AppSurface(
                    child: Text(
                      'A trip receipt is available after a boarded journey is completed and its ride deduction is recorded.',
                    ),
                  )
                else ...[
                  AppSurface(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(
                          Icons.check_circle_rounded,
                          color: c.actionSecondary,
                          size: 28,
                        ),
                        const SizedBox(height: 12),
                        Text(
                          'Covered by your ${commutePlanLabel(receipt.plan.name).toLowerCase()} plan',
                          style: AppTypography.title,
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          'This receipt records plan usage. No separate trip fare is collected here.',
                          style: AppTypography.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text('Trip details', style: AppTypography.label),
                  const SizedBox(height: 10),
                  AppSurface(
                    child: Column(
                      children: [
                        _row(
                          'Route',
                          detail.route?.name ?? rideJourneyName(detail),
                        ),
                        if (detail.pickupStop != null)
                          _row('Pickup', detail.pickupStop!.name),
                        if (detail.dropoffStop != null)
                          _row('Drop-off', detail.dropoffStop!.name),
                        if (detail.trip != null)
                          _row(
                            'Scheduled departure',
                            _time(detail.trip!.scheduledAt),
                          ),
                        _row(
                          'Boarding recorded',
                          _time(receipt.boardingRecordedAt),
                        ),
                        _row('Trip completed', _time(receipt.tripCompletedAt)),
                        if (detail.trip?.vehiclePlate != null)
                          _row('Vehicle', detail.trip!.vehiclePlate!),
                      ],
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text('Commute plan usage', style: AppTypography.label),
                  const SizedBox(height: 10),
                  AppSurface(
                    child: Column(
                      children: [
                        _row('Rides deducted', '${receipt.ridesUsed}'),
                        _row(
                          'Remaining after deduction',
                          '${receipt.ridesRemainingAfter} rides',
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),
                  const Text('Receipt reference', style: AppTypography.caption),
                  const SizedBox(height: 6),
                  SelectableText(
                    receipt.reference,
                    style: AppTypography.bodySmall,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Times use Ghana time. Trip completion is the recorded end of the vehicle run, not your exact drop-off time. Later journeys or credits do not change this receipt balance.',
                    style: AppTypography.caption.copyWith(
                      color: c.textSecondary,
                    ),
                  ),
                ],
                const SizedBox(height: 24),
                FilledButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Done'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
