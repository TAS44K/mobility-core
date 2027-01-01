import 'package:trotxi_commuter/core/config/theme/app_spacing.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/utils/money_format.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';

String creditReason(wire.CreditEntryReasonEnum reason) => switch (reason) {
  wire.CreditEntryReasonEnum.monthEndConversion => 'Unused rides converted',
  wire.CreditEntryReasonEnum.purchaseApplied => 'Applied to a payment',
  wire.CreditEntryReasonEnum.refundRestored => 'Credit restored',
  wire.CreditEntryReasonEnum.refundConversionRecovered =>
    'Recovered after refund',
  wire.CreditEntryReasonEnum.conversionReversed => 'Conversion reversed',
  wire.CreditEntryReasonEnum.adjustment => 'Credit adjustment',
  _ => 'Credit update',
};

String _amount(int minor) =>
    '${minor < 0 ? '−' : '+'}${formatMoney(minor.abs())}';

class CreditHistoryPage extends StatefulWidget {
  const CreditHistoryPage({super.key, required this.client});
  final CommuterApi client;

  @override
  State<CreditHistoryPage> createState() => _CreditHistoryPageState();
}

class _CreditHistoryPageState extends State<CreditHistoryPage> {
  final _entries = <wire.CreditEntry>[];
  final _seenCursors = <String>{};
  wire.Membership? _membership;
  String? _cursor, _error;
  bool _loading = true, _loadingMore = false;
  int _revision = 0;
  late final int _session = widget.client.sessionGeneration;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool more = false}) async {
    if (_session != widget.client.sessionGeneration ||
        _loadingMore ||
        more && _cursor == null) {
      return;
    }
    final revision = ++_revision;
    setState(() {
      if (more) {
        _loadingMore = true;
      } else {
        _loading = true;
      }
      _error = null;
    });
    try {
      // Only the next ledger page is fetched. Opening a wallet never drains
      // the rider's complete financial history into the client.
      final pageFuture = widget.client.creditHistory(
        cursor: more ? _cursor : null,
      );
      final membershipFuture = more
          ? Future.value(_membership)
          : widget.client.membership();
      final result = await (pageFuture, membershipFuture).wait;
      widget.client.ensureSession(_session);
      if (!mounted || revision != _revision) return;
      final page = result.$1;
      final next = page.page.nextCursor;
      if (more && next != null && _seenCursors.contains(next)) {
        throw const wire.ApiException(
          502,
          'Could not load the next page. Refresh your history.',
        );
      }
      setState(() {
        if (!more) {
          _entries.clear();
          _seenCursors.clear();
        }
        final ids = _entries.map((e) => e.id).toSet();
        _entries.addAll(page.data.where((e) => ids.add(e.id)));
        if (next != null) _seenCursors.add(next);
        _cursor = next;
        _membership = result.$2;
      });
    } catch (error) {
      if (mounted &&
          revision == _revision &&
          _session == widget.client.sessionGeneration) {
        setState(
          () => _error = error is wire.TrotxiException
              ? error.message
              : 'Could not load credit activity. Try again.',
        );
      }
    } finally {
      if (mounted &&
          revision == _revision &&
          _session == widget.client.sessionGeneration) {
        setState(() {
          _loading = false;
          _loadingMore = false;
        });
      }
    }
  }

  Future<void> _details(wire.CreditEntry entry) => showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('Ride Credit details', style: AppTypography.heading3),
            const SizedBox(height: 20),
            Text(_amount(entry.deltaMinor), style: AppTypography.heading2),
            const SizedBox(height: 12),
            Text(creditReason(entry.reason), style: AppTypography.label),
            const SizedBox(height: 8),
            Text(
              '${DateFormat('d MMM y · h:mm a').format(entry.createdAt.toUtc())} · Ghana time',
            ),
            const SizedBox(height: 20),
            const Text('Reference', style: AppTypography.caption),
            SelectableText(entry.id),
            const SizedBox(height: 20),
            Text(
              entry.deltaMinor > 0
                  ? 'This entry added value to your Ride Credits. Your available balance reflects later payments and adjustments too.'
                  : 'This entry reduced your Ride Credits. Your current available balance is shown at the top of the history.',
            ),
            const SizedBox(height: 12),
            const Text(
              'Select “Use my ride credit” when requesting your next plan. Your offer shows the eligible credit before you pay.',
            ),
          ],
        ),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final c = context.appColors;
    return Scaffold(
      appBar: CommuterDetailBar(title: const Text('Ride Credits')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const AppPageInsets(top: 24, bottom: 24),
              children: [
                if (_membership?.entitlements.availableCredit.amountMinor ==
                    0) ...[
                  const AppPageHeading(
                    title: 'No Ride Credits available',
                    subtitle:
                        'When eligible subscription value goes unused, the credit appears here.',
                  ),
                  const SizedBox(height: 16),
                ],
                AppSurface(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'AVAILABLE CREDIT',
                        style: AppTypography.caption.copyWith(
                          color: c.actionSecondary,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        _membership?.entitlements.availableCredit.formatted ??
                            'Loading…',
                        style: AppTypography.heading2,
                      ),
                      const SizedBox(height: 8),
                      const Text(
                        'Available for eligible plan payments.',
                        style: AppTypography.bodySmall,
                      ),
                      if ((_membership?.entitlements.heldCredit.amountMinor ??
                              0) >
                          0) ...[
                        const SizedBox(height: 8),
                        Text(
                          '${_membership!.entitlements.heldCredit.formatted} is held for pending payments.',
                          style: AppTypography.caption,
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 28),
                if (_membership?.entitlements.availableCredit.amountMinor ==
                    0) ...[
                  Text('How you earn Ride Credits', style: AppTypography.title),
                  const SizedBox(height: 8),
                  const AppSurface(
                    child: Text(
                      'Eligible unused rides are converted to credit when your plan period closes. Choose “Use my ride credit” in your next plan request to apply available credit.',
                    ),
                  ),
                  const SizedBox(height: 24),
                ],
                Text('Credit activity', style: AppTypography.title),
                const SizedBox(height: 12),
                if (_loading) const LinearProgressIndicator(),
                if (!_loading && _entries.isEmpty && _error == null)
                  const Text(
                    'No credit activity yet. Credits and their use will appear here.',
                  ),
                for (final entry in _entries)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: AppSurface(
                      child: InkWell(
                        onTap: () => _details(entry),
                        child: Row(
                          children: [
                            Icon(
                              entry.deltaMinor > 0
                                  ? Icons.add_circle_outline_rounded
                                  : Icons.remove_circle_outline_rounded,
                              color: entry.deltaMinor > 0
                                  ? c.actionSecondary
                                  : c.textSecondary,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    creditReason(entry.reason),
                                    style: AppTypography.label,
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    DateFormat(
                                      'd MMM y',
                                    ).format(entry.createdAt.toUtc()),
                                    style: AppTypography.caption.copyWith(
                                      color: c.textSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                _amount(entry.deltaMinor),
                                textAlign: TextAlign.right,
                                style: AppTypography.label.copyWith(
                                  color: entry.deltaMinor > 0
                                      ? c.actionSecondary
                                      : c.textPrimary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                if (_error != null) ...[
                  Text(_error!, style: TextStyle(color: c.error)),
                  TextButton(
                    onPressed: _loading || _loadingMore
                        ? null
                        : () => _load(
                            more: _entries.isNotEmpty && _cursor != null,
                          ),
                    child: const Text('Try again'),
                  ),
                ],
                if (_cursor != null)
                  OutlinedButton(
                    onPressed: _loading || _loadingMore
                        ? null
                        : () => _load(more: true),
                    child: Text(
                      _loadingMore ? 'Loading…' : 'Load earlier activity',
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
