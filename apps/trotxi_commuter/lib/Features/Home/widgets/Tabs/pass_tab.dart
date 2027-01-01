import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../home_overview.dart';
import 'package:intl/intl.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/cache/offline_boarding.dart';

part 'offline_boarding_view.dart';

class PassTab extends StatefulWidget {
  const PassTab({
    super.key,
    required this.client,
    this.initialReservationId,
    this.initialDetail,
    this.now = DateTime.now,
  });
  final CommuterApi client;
  final String? initialReservationId;
  final wire.ReservationDetail? initialDetail;
  final DateTime Function() now;
  @override
  State<PassTab> createState() => _PassTabState();
}

class _PassTabState extends State<PassTab> with WidgetsBindingObserver {
  List<wire.Reservation> _seats = [];
  String? _selectedId, _passUrl, _boardingCode;
  DateTime? _expiresAt;
  DateTime? _issuedAt;
  int? _issuedRevision;

  void _saveCode(wire.Reservation seat) {
    final code = _boardingCode, updated = _issuedAt, revision = _issuedRevision;
    if (code == null ||
        updated == null ||
        revision == null ||
        _passUrl == null ||
        _selectedId != seat.id) {
      return;
    }
    widget.client.offlineBoarding.remember(
      revision: revision,
      row: seat,
      code: code,
      updated: updated,
      detail: _matches(_detail, seat) && !_detailStale ? _detail : null,
    );
  }

  bool _loading = true, _foreground = true, _routeCurrent = true;
  bool get _visible => _foreground && _routeCurrent;
  Object? _error;
  Timer? _refreshTimer, _tickTimer;
  Duration _remaining = Duration.zero;
  int _attempt = 0;
  wire.ReservationDetail? _detail;
  wire.Reservation? _loadingDetailFor;

  /// An explicit reservation refresh invalidates cached trip context without
  /// discarding it. An operator reschedule changes the trip's departure while
  /// leaving the reservation's id, version and trip id untouched, so [_matches]
  /// still holds and would otherwise skip the refetch forever. The stale copy
  /// stays on screen until a fresh one lands: context must never blank out a
  /// boarding credential that is still valid.
  bool _detailStale = false;

  bool _matches(wire.ReservationDetail? detail, wire.Reservation seat) =>
      detail != null &&
      detail.reservation.id == seat.id &&
      detail.reservation.version == seat.version &&
      detail.reservation.tripId == seat.tripId &&
      detail.trip?.id == seat.tripId;

  Future<void> _loadDetail(wire.Reservation seat) async {
    if ((_matches(_detail, seat) && !_detailStale) ||
        _loadingDetailFor == seat) {
      return;
    }
    final attempt = _attempt;
    _loadingDetailFor = seat;
    try {
      final detail = await widget.client.reservationDetail(seat.id);
      if (mounted &&
          _loadingDetailFor == seat &&
          _selectedId == seat.id &&
          _matches(detail, seat)) {
        _detailStale = false;
        setState(() => _detail = detail);
        _saveCode(seat);
      }
    } on TrotxiException catch (e) {
      // A refusal must also invalidate a concurrent or already issued pass.
      if (mounted &&
          attempt == _attempt &&
          _selectedId == seat.id &&
          (e is wire.UnauthorizedException ||
              e is ApiException &&
                  (e.statusCode == 401 || e.statusCode == 403))) {
        _attempt++;
        _refreshTimer?.cancel();
        _tickTimer?.cancel();
        setState(() {
          _error = e;
          _loading = false;
          _passUrl = null;
          _boardingCode = null;
        });
      }
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _detail = widget.initialDetail;
    _loadSeats();
  }

  @override
  void dispose() {
    _attempt++;
    _refreshTimer?.cancel();
    _tickTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final current =
        (ModalRoute.isCurrentOf(context) ?? true) &&
        (CommuterShellScope.of(context)?.visible ?? true);
    if (current == _routeCurrent) return;
    _routeCurrent = current;
    _visibilityChanged();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final foreground = state == AppLifecycleState.resumed;
    if (foreground == _foreground) return;
    _foreground = foreground;
    _visibilityChanged();
  }

  void _visibilityChanged() {
    final attempt = ++_attempt;
    _refreshTimer?.cancel();
    _tickTimer?.cancel();
    setState(() {
      _passUrl = null;
      _boardingCode = null;
    });
    if (_visible) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _visible && attempt == _attempt) _loadSeats();
      });
    }
  }

  Future<List<wire.Reservation>> _pickerRows() async {
    final now = widget.now().toUtc(),
        yesterday = now.subtract(const Duration(days: 1)),
        upcoming = now.add(const Duration(days: 7));
    return [
      ...await widget.client.reservations(
        from: wire.Date(yesterday.year, yesterday.month, yesterday.day),
        to: wire.Date(upcoming.year, upcoming.month, upcoming.day),
      ),
    ];
  }

  bool _eligible(wire.Reservation row) =>
      row.tripId != null &&
      (row.status == wire.ReservationStatusEnum.reserved ||
          (row.status == wire.ReservationStatusEnum.pending &&
              row.journeyConfirmed == true));

  bool _recoverable(TrotxiException e) =>
      e is wire.OfflineException ||
      e is wire.RateLimitException ||
      e is ApiException &&
          (const [404, 408, 409, 429].contains(e.statusCode) ||
              e.statusCode >= 500);

  Future<List<wire.Reservation>> _linkedRows(String id, int attempt) async {
    final initial = widget.initialDetail;
    if (attempt == 1 && initial != null && initial.reservation.id == id) {
      if (!_eligible(initial.reservation) ||
          !_matches(initial, initial.reservation)) {
        return _pickerRows();
      }
      return [initial.reservation];
    }
    final wire.ReservationDetail detail;
    try {
      detail = await widget.client.reservationDetail(id);
    } on TrotxiException catch (e) {
      if (!_recoverable(e) || !mounted || attempt != _attempt) rethrow;
      final rows = await _pickerRows();
      if (mounted && attempt == _attempt) {
        // Do not repeat a detail read that has just failed.
        _loadingDetailFor = rows.where((r) => r.id == id).firstOrNull;
      }
      return rows;
    }
    if (!mounted || attempt != _attempt) return [];
    if (detail.reservation.id != id ||
        (detail.trip != null && detail.trip!.id != detail.reservation.tripId)) {
      throw const ApiException(
        409,
        'Your journey has changed. Refresh your reservations.',
      );
    }
    if (!_eligible(detail.reservation)) return _pickerRows();
    _detail = detail;
    _detailStale = false;
    _loadingDetailFor = detail.reservation;
    return [detail.reservation];
  }

  // Fetch alternate legs only when requested. A valid pass stays visible
  // while the picker loads, including for a link beyond the picker window.
  Future<void> _chooseJourney() async {
    final attempt = _attempt;
    final selected = _seats.where((s) => s.id == _selectedId).firstOrNull;
    if (selected == null) return;
    try {
      final rows = await _pickerRows();
      if (!mounted || attempt != _attempt || !_visible) return;
      setState(() {
        _seats = [
          selected,
          ...rows.where((r) => r.id != selected.id && _eligible(r)),
        ];
      });
      if (_seats.length == 1) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No other confirmed journeys.')),
        );
      }
    } on TrotxiException catch (e) {
      if (mounted && attempt == _attempt) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _loadSeats({bool forceList = false}) async {
    if (!_visible) return;
    final attempt = ++_attempt;
    _loadingDetailFor = null;
    _detailStale = true;
    _refreshTimer?.cancel();
    _tickTimer?.cancel();
    setState(() {
      _loading = true;
      _error = null;
      _passUrl = null;
      _boardingCode = null;
    });
    try {
      final requested = _selectedId ?? widget.initialReservationId;
      final rows = requested == null || forceList || _seats.length > 1
          ? await _pickerRows()
          : await _linkedRows(requested, attempt);
      if (!mounted || attempt != _attempt) return;
      setState(() {
        _seats = rows.where(_eligible).toList();
        if (_selectedId == null &&
            widget.initialReservationId != null &&
            _seats.any((r) => r.id == widget.initialReservationId)) {
          _selectedId = widget.initialReservationId;
        }
        if (!_seats.any((r) => r.id == _selectedId)) _selectedId = null;
        // A trip-specific link wins. Only skip selection when there is exactly
        // one departure and no requested trip, keeping multiple legs explicit.
        if (_selectedId == null &&
            widget.initialReservationId == null &&
            _seats.length == 1) {
          _selectedId = _seats.single.id;
        }
        _loading = false;
      });
      if (_selectedId != null) await _fetchPass();
    } catch (e) {
      if (mounted && attempt == _attempt) {
        setState(() {
          _error = e;
          _loading = false;
        });
      }
    }
  }

  Future<void> _fetchPass() async {
    final id = _selectedId;
    if (id == null || !_visible) return;
    final seat = _seats.where((s) => s.id == id).firstOrNull;
    final attempt = ++_attempt;
    _refreshTimer?.cancel();
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      if (seat != null) unawaited(_loadDetail(seat));
      var revision = widget.client.offlineBoarding.revision;
      final pass = await widget.client.issuePass(id, journey: seat);
      if (!mounted || attempt != _attempt || id != _selectedId || !_visible) {
        return;
      }
      if (pass.tripId != seat?.tripId) {
        // A reassignment can race a preloaded Home snapshot. Validate the
        // already issued pass against a fresh list. Never replay the POST.
        final rows = (await _pickerRows()).where(_eligible).toList();
        if (!mounted || attempt != _attempt || id != _selectedId || !_visible) {
          return;
        }
        final updated = rows
            .where((r) => r.id == id && r.tripId == pass.tripId)
            .firstOrNull;
        if (updated == null) {
          throw const ApiException(
            409,
            'Your journey has changed. Refresh your reservations.',
          );
        }
        revision = widget.client.offlineBoarding.revision;
        _seats = rows;
        _loadingDetailFor = null;
        _detailStale = true;
        if (_matches(_detail, updated)) {
          _detailStale = false;
        } else {
          unawaited(_loadDetail(updated));
        }
      }
      if (!pass.expiresAt.isAfter(widget.now())) {
        throw const ApiException(
          502,
          'This pass has expired. Request a new one.',
        );
      }
      setState(() {
        _issuedAt = widget.now();
        _issuedRevision = revision;
        _passUrl = pass.qrToken;
        _boardingCode = pass.boardingCode;
        _expiresAt = pass.expiresAt;
        _remaining = pass.expiresAt.difference(widget.now());
        _loading = false;
      });
      _saveCode(_seats.firstWhere((s) => s.id == id));
      final delay =
          pass.expiresAt.difference(widget.now()) - const Duration(seconds: 3);
      _refreshTimer = Timer(
        delay < const Duration(seconds: 1) ? const Duration(seconds: 1) : delay,
        _fetchPass,
      );
      _tickTimer?.cancel();
      _tickTimer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) return;
        final remaining = _expiresAt!.difference(widget.now());
        setState(() {
          _remaining = remaining.isNegative ? Duration.zero : remaining;
          if (_remaining == Duration.zero) {
            _passUrl = null;
            _boardingCode = null;
            _tickTimer?.cancel();
            _tickTimer = null;
          }
        });
      });
    } catch (e) {
      if (mounted && attempt == _attempt) {
        _tickTimer?.cancel();
        _tickTimer = null;
        setState(() {
          _error = e;
          _loading = false;
          _passUrl = null;
          _boardingCode = null;
        });
      }
    }
  }

  bool get _empty => !_loading && _error == null && _seats.isEmpty;

  @override
  Widget build(BuildContext context) {
    final id = _selectedId ?? widget.initialReservationId;
    if (_visible &&
        _error is OfflineException &&
        widget.client.offlineBoarding.journeys(id).isNotEmpty) {
      return OfflineBoardingPage(
        client: widget.client,
        reservationId: id,
        onRetry: () => _loadSeats(),
      );
    }
    return _online(context);
  }

  Widget _online(BuildContext context) => Scaffold(
    backgroundColor: context.appColors.backgroundDefault,
    appBar: CommuterDetailBar(
      title:
          MediaQuery.sizeOf(context).width < 400 &&
              MediaQuery.textScalerOf(context).scale(16) > 20
          ? const Text('Pass', semanticsLabel: 'Boarding pass')
          : const Text('Boarding pass'),
    ),
    body: SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            if (_seats.isNotEmpty) ...[
              Text(
                'Show this pass to your driver when you board.',
                style: AppTypography.bodySmall.copyWith(
                  color: context.appColors.textSecondary,
                ),
              ),
              const SizedBox(height: 16),
            ],
            if (_seats.length > 1 || _selectedId == null && _seats.isNotEmpty)
              DropdownButton<String>(
                isExpanded: true,
                value: _selectedId,
                hint: const Text('Choose your confirmed journey'),
                items: [
                  for (final seat in _seats)
                    DropdownMenuItem(
                      value: seat.id,
                      child: Text(
                        '${DateFormat('EEE, d MMM').format(seat.travelDate.toDateTime())} · ${seat.direction == wire.ReservationDirectionEnum.outbound ? 'Going' : 'Coming back'}',
                      ),
                    ),
                ],
                onChanged: (id) {
                  _attempt++;
                  _refreshTimer?.cancel();
                  _tickTimer?.cancel();
                  setState(() {
                    _selectedId = id;
                    _passUrl = null;
                    _boardingCode = null;
                  });
                  _fetchPass();
                },
              ),
            if (_error != null)
              Text(
                _error is TrotxiException
                    ? (_error as TrotxiException).message
                    : 'Could not load your pass.',
              ),
            if (_selectedId != null)
              _PassCard(
                loading: _loading,
                error: _error,
                passUrl: _passUrl,
                boardingCode: _boardingCode,
                expiresAt: _expiresAt,
                remaining: _remaining,
                seat: _seats.firstWhere((s) => s.id == _selectedId),
                detail:
                    _seats.any(
                      (s) => s.id == _selectedId && _matches(_detail, s),
                    )
                    ? _detail
                    : null,
                allocationPending: _seats.any(
                  (seat) =>
                      seat.id == _selectedId &&
                      seat.status == wire.ReservationStatusEnum.pending,
                ),
                onRetry:
                    _error is ApiException &&
                        (_error as ApiException).statusCode == 409
                    ? () => _loadSeats(forceList: true)
                    : _fetchPass,
              )
            else if (_loading)
              const CircularProgressIndicator()
            else if (_empty)
              _EmptyPass(client: widget.client),
            if (_passUrl != null &&
                widget.initialReservationId != null &&
                _seats.length == 1)
              TextButton(
                onPressed: _chooseJourney,
                child: const Text('Choose another journey'),
              ),
            if (_passUrl != null && Navigator.canPop(context))
              Padding(
                padding: const EdgeInsets.only(top: 20),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: () => Navigator.maybePop(context),
                    child: const Text('Done'),
                  ),
                ),
              ),
            if (_empty) const SizedBox(height: 8),
            TextButton(
              onPressed: _loadSeats,
              child: const Text(
                'Refresh reservations',
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _EmptyPass extends StatelessWidget {
  const _EmptyPass({required this.client});
  final CommuterApi client;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final shell = CommuterShellScope.of(context);
    final largeText = MediaQuery.textScalerOf(context).scale(14) > 18;
    return AppSurface(
      padding: EdgeInsets.all(largeText ? 14 : 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!largeText) ...[
            Icon(
              Icons.confirmation_number_outlined,
              size: 40,
              color: colors.actionSecondary,
            ),
            const SizedBox(height: 16),
          ],
          Text(
            largeText ? 'No pass yet' : 'No boarding pass yet',
            semanticsLabel: 'No boarding pass yet',
            textAlign: TextAlign.center,
            style: AppTypography.title.copyWith(color: colors.textPrimary),
          ),
          const SizedBox(height: 8),
          Text(
            'Confirm a ride on Home to get your pass.',
            textAlign: TextAlign.center,
            style: AppTypography.bodySmall.copyWith(
              color: colors.textSecondary,
            ),
          ),
          if (shell != null) ...[
            const SizedBox(height: 20),
            Consumer(
              builder: (context, ref, _) => FilledButton(
                onPressed: () {
                  // The empty list may supersede the journey that opened
                  // this pass. Closing a valid QR still needs no refresh.
                  refreshHomeOverview(ref, client);
                  shell.onHome();
                },
                child: const Text('Go to Home', textAlign: TextAlign.center),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Only the QR itself stays white in dark mode so scanners retain contrast.
class _PassCard extends StatelessWidget {
  const _PassCard({
    required this.loading,
    required this.error,
    required this.passUrl,
    required this.boardingCode,
    required this.expiresAt,
    required this.remaining,
    required this.seat,
    required this.allocationPending,
    required this.detail,
    required this.onRetry,
  });
  final bool loading;
  final Object? error;
  final String? passUrl, boardingCode;
  final DateTime? expiresAt;
  final Duration remaining;
  final wire.Reservation seat;
  final bool allocationPending;
  final wire.ReservationDetail? detail;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final valid =
        passUrl != null && expiresAt != null && remaining > Duration.zero;
    return Container(
      width: double.infinity,
      constraints: const BoxConstraints(maxWidth: 448),
      margin: const EdgeInsets.only(top: 16),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: colors.borderSubtle),
      ),
      child: Column(
        children: [
          if (loading && !valid)
            const Padding(
              padding: EdgeInsets.all(64),
              child: CircularProgressIndicator(),
            )
          else if (!valid) ...[
            Icon(
              Icons.confirmation_number_outlined,
              size: 40,
              color: colors.iconSubtle,
            ),
            const SizedBox(height: 16),
            Text(
              'Refresh your boarding pass.',
              textAlign: TextAlign.center,
              style: AppTypography.title,
            ),
            const SizedBox(height: 8),
            Text(
              'A current pass is needed to board.',
              textAlign: TextAlign.center,
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            ),
            const SizedBox(height: 20),
            FilledButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('Try Again'),
            ),
          ] else ...[
            Text(
              "${DateFormat('EEE, d MMM y').format(seat.travelDate.toDateTime(utc: true))} · ${seat.direction == wire.ReservationDirectionEnum.outbound ? 'Going' : 'Coming back'}",
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Text(
              detail?.trip == null
                  ? 'Departure time unavailable'
                  : DateFormat(
                      'h:mm a',
                    ).format(detail!.trip!.scheduledAt.toUtc()),
            ),
            const SizedBox(height: 6),
            Text(
              detail?.pickupStop != null && detail?.dropoffStop != null
                  ? '${detail!.pickupStop!.name} → ${detail!.dropoffStop!.name}'
                  : detail?.route?.name ?? 'YOUR BOARDING PASS',
              style: AppTypography.caption.copyWith(
                color: colors.textSecondary,
                letterSpacing: 1,
              ),
            ),
            const SizedBox(height: 12),
            if (boardingCode != null) ...[
              const SizedBox(height: 12),
              _DailyPinCard(key: ValueKey(boardingCode), code: boardingCode!),
            ],
            if (!allocationPending)
              Text(
                'Seat held',
                style: AppTypography.caption.copyWith(
                  color: colors.actionSecondary,
                ),
              ),
            const SizedBox(height: 12),
            BoardingQr(data: passUrl!),
            if (allocationPending) ...[
              const SizedBox(height: 12),
              Text(
                'Journey confirmed. Bus details will follow.',
                textAlign: TextAlign.center,
                style: AppTypography.bodySmall.copyWith(
                  color: colors.textSecondary,
                ),
              ),
            ],
            if (detail?.trip?.vehiclePlate case final plate?)
              Text('Vehicle · $plate', style: AppTypography.label),
            if (detail?.trip?.vehicleLabel case final label?)
              Text(label, style: AppTypography.caption),
            const SizedBox(height: 12),
            Text(
              'Refreshes automatically',
              style: AppTypography.bodySmall.copyWith(
                color: colors.textSecondary,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              '${remaining.inMinutes.toString().padLeft(2, '0')}:${(remaining.inSeconds % 60).toString().padLeft(2, '0')} remaining',
              style: AppTypography.caption.copyWith(
                color: colors.textSecondary,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class BoardingQr extends StatelessWidget {
  const BoardingQr({super.key, required this.data});
  final String data;
  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(maxWidth: 264),
    child: AspectRatio(
      aspectRatio: 1,
      child: Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
        ),
        child: QrImageView(
          data: data,
          version: QrVersions.auto,
          errorCorrectionLevel: QrErrorCorrectLevel.M,
          padding: EdgeInsets.zero,
          backgroundColor: Colors.white,
          eyeStyle: const QrEyeStyle(
            eyeShape: QrEyeShape.square,
            color: Color(0xFF132D24),
          ),
          dataModuleStyle: const QrDataModuleStyle(
            dataModuleShape: QrDataModuleShape.square,
            color: Color(0xFF132D24),
          ),
        ),
      ),
    ),
  );
}

/// Mask the returned boarding code until explicitly revealed.
class _DailyPinCard extends StatefulWidget {
  const _DailyPinCard({super.key, required this.code});
  final String code;
  @override
  State<_DailyPinCard> createState() => _DailyPinCardState();
}

class _DailyPinCardState extends State<_DailyPinCard> {
  bool _visible = false;
  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final value = _visible
        ? widget.code.split('').join(' ')
        : List.filled(widget.code.length, '•').join(' ');
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colors.surfaceElevated,
        border: Border.all(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'BOARDING CODE',
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  value,
                  style: AppTypography.title.copyWith(letterSpacing: 3),
                ),
              ],
            ),
          ),
          IconButton(
            onPressed: () => setState(() => _visible = !_visible),
            icon: Icon(
              _visible
                  ? Icons.visibility_off_outlined
                  : Icons.visibility_outlined,
            ),
            tooltip: _visible ? 'Hide code' : 'Show code',
          ),
        ],
      ),
    );
  }
}

/// The rider explicitly reveals their own code. Tracking refreshes never issue
/// credentials, and leaving the ready-to-board card discards the code.
class HomeBoardingCode extends StatefulWidget {
  const HomeBoardingCode({
    super.key,
    required this.client,
    required this.reservationId,
    required this.tripId,
    this.detail,
  });
  final CommuterApi client;
  final String reservationId, tripId;
  final wire.ReservationDetail? detail;

  @override
  State<HomeBoardingCode> createState() => _HomeBoardingCodeState();
}

class _HomeBoardingCodeState extends State<HomeBoardingCode>
    with WidgetsBindingObserver {
  String? _code;
  Timer? _expiry;
  bool _loading = false, _failed = false;
  int _attempt = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _expiry?.cancel();
    super.dispose();
  }

  void _hide() {
    _attempt++;
    _expiry?.cancel();
    setState(() {
      _code = null;
      _loading = false;
      _failed = false;
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) _hide();
  }

  Future<void> _reveal() async {
    final attempt = ++_attempt;
    final session = widget.client.sessionGeneration;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final revision = widget.client.offlineBoarding.revision;
      final pass = await widget.client.issuePass(
        widget.reservationId,
        journey: widget.detail?.reservation,
      );
      if (!mounted ||
          attempt != _attempt ||
          session != widget.client.sessionGeneration) {
        return;
      }
      final remaining = pass.expiresAt.difference(DateTime.now());
      if (remaining <= Duration.zero ||
          pass.tripId != widget.tripId ||
          pass.boardingCode.isEmpty) {
        throw const FormatException();
      }
      setState(() {
        _code = pass.boardingCode;
        _loading = false;
      });
      _expiry = Timer(remaining, _hide);
      final detail = widget.detail;
      if (detail != null &&
          detail.reservation.id == widget.reservationId &&
          detail.reservation.tripId == pass.tripId) {
        widget.client.offlineBoarding.remember(
          revision: revision,
          row: detail.reservation,
          detail: detail,
          code: pass.boardingCode,
          updated: DateTime.now(),
        );
      }
    } catch (error) {
      if (!mounted ||
          attempt != _attempt ||
          session != widget.client.sessionGeneration) {
        return;
      }
      if (error is OfflineException &&
          widget.client.offlineBoarding
              .journeys(widget.reservationId)
              .any((j) => j.trip == widget.tripId)) {
        _hide();
        OfflineBoardingPage.open(
          context,
          widget.client,
          reservationId: widget.reservationId,
        );
        return;
      }
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return TextButton(
      onPressed: _loading
          ? null
          : _code == null
          ? _reveal
          : _hide,
      style: TextButton.styleFrom(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        backgroundColor: Colors.white,
        foregroundColor: AppSemanticColors.light.surfaceStrong,
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 14),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            _code ?? '••••',
            style: AppTypography.title.copyWith(
              color: AppSemanticColors.light.surfaceStrong,
              fontSize: 28,
              fontWeight: FontWeight.bold,
            ),
          ),
          Text(
            _loading
                ? 'Loading code…'
                : _failed
                ? 'Retry code'
                : _code == null
                ? 'Show code'
                : 'Hide code',
            style: AppTypography.caption.copyWith(
              color: AppSemanticColors.light.actionSecondary,
            ),
          ),
        ],
      ),
    );
  }
}
