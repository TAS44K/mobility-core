import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:trotxi_driver/Presentations/Boarding/models/scan_result.dart';
import 'package:trotxi_driver/Presentations/Boarding/widgets/boarding_keypad.dart';
import 'package:trotxi_driver/Presentations/Boarding/widgets/scan_outcome.dart';
import 'package:trotxi_driver/core/config/theme/app_colors.dart';
import 'package:trotxi_driver/core/config/theme/app_spacing.dart';
import 'package:trotxi_driver/core/config/theme/app_typography.dart';
import 'package:trotxi_driver/core/state/run_controller.dart';
import 'package:trotxi_driver/data/trips_repository.dart';

/// Board by code (prototype frames 32 to 34).
///
/// The server resolves the code within the assigned run. Match its returned
/// reservation to the manifest to display the rider, without a row selection.
class BoardByCodePage extends StatefulWidget {
  const BoardByCodePage({super.key, required this.runId});

  /// The run being boarded.
  final String runId;

  @override
  State<BoardByCodePage> createState() => _BoardByCodePageState();
}

class _BoardByCodePageState extends State<BoardByCodePage> {
  /// What has been keyed so far. A plain string rather than a controller: the
  /// keypad owns input now, so there is no text field to drive.
  String _code = '';
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  BoardingResult? _result;
  bool _busy = false;

  Future<void> _submit() async {
    if (_code.length != 4 || _busy) return;
    setState(() => _busy = true);

    final trips = context.read<TripsRepository>();
    final run = context.read<RunController>();
    final outcome = await trips.boardByCodeOnRun(
      runId: widget.runId,
      code: _code,
    );

    if (outcome.isAccepted ||
        outcome.outcome == BoardingOutcome.alreadyBoarded) {
      await run.refreshManifest();
    }
    if (!mounted) return;

    setState(() {
      _result = outcome;
      _busy = false;
      // Cleared on success so the next rider can be keyed straight away, and
      // kept on failure so a driver can correct one character rather than
      // retype all four.
      if (outcome.isAccepted ||
          outcome.outcome == BoardingOutcome.alreadyBoarded) {
        _code = '';
      }
    });
    if (_scroll.hasClients) {
      await _scroll.animateTo(
        0,
        duration: const Duration(milliseconds: 200),
        curve: Curves.easeOut,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.driverColors;

    final data = context.watch<RunController>().detail.valueOrNull;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Board by code'),
        actions: [
          if (data != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Center(child: Text('${data.boarded} / ${data.ceiling}')),
            ),
        ],
      ),
      body: SafeArea(child: _body(context, colors)),
    );
  }

  Widget _body(BuildContext context, AppColors colors) {
    final result = _result;
    final boarded =
        result != null &&
        (result.isAccepted || result.outcome == BoardingOutcome.alreadyBoarded);
    final data = context.watch<RunController>().detail.valueOrNull;

    return ListView(
      controller: _scroll,
      padding: const EdgeInsets.all(AppSpacing.space16),
      children: [
        Text(
          data?.currentStopName == null
              ? data?.run.routeName ?? 'Current trip'
              : '${data!.currentStopName} · Stop ${data.currentStopNumber} of ${data.stops.length}',
          style: AppTypography.bodySmall.copyWith(color: colors.textSecondary),
        ),
        const SizedBox(height: AppSpacing.space20),

        if (!boarded) BoardingCodeDisplay(code: _code),
        const SizedBox(height: AppSpacing.space8),
        if (!boarded)
          Text(
            "Enter the rider's 4-character boarding code",
            textAlign: TextAlign.center,
            style: AppTypography.caption.copyWith(color: colors.textSecondary),
          ),

        if (result != null) ...[
          const SizedBox(height: AppSpacing.space16),
          Semantics(
            liveRegion: true,
            child: ScanOutcome(
              result: result,
              data: data,
              tone: result.outcome == BoardingOutcome.alreadyBoarded
                  ? colors.warning
                  : boarded
                  ? colors.success
                  : colors.danger,
            ),
          ),
          if (boarded) ...[
            const SizedBox(height: AppSpacing.space16),
            FilledButton.icon(
              onPressed: () => setState(() => _result = null),
              icon: const Icon(Icons.dialpad),
              label: const Text('Board next rider'),
            ),
          ],
        ],

        const SizedBox(height: AppSpacing.space20),
        if (!boarded)
          BoardingKeypad(
            enabled: !_busy,
            canSubmit: _code.length == 4,
            onKey: (key) => setState(() {
              if (_code.length < 4) _code += key;
              // Any new keystroke means the driver has moved on from the last
              // answer, so the old result stops applying.
              _result = null;
            }),
            onBackspace: _code.isEmpty
                ? null
                : () => setState(() {
                    _code = _code.substring(0, _code.length - 1);
                    _result = null;
                  }),
            onClear: () => setState(() {
              _code = '';
              _result = null;
            }),
            onSubmit: _submit,
          ),

        if (_busy) ...[
          const SizedBox(height: AppSpacing.space16),
          const Center(child: CircularProgressIndicator()),
        ],
      ],
    );
  }
}
