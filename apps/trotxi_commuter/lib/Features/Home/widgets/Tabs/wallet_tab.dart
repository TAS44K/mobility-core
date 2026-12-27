import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Payments/purchase_labels.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Payments/purchase_details_sheet.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/auto_renewal_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/checkout_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/notifications_inbox_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/standby_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/plan_pause_page.dart';
import 'package:trotxi_commuter/Features/Home/widgets/Tabs/credit_history_page.dart';
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/layout/responsive_layout.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'package:trotxi_commuter/core/utils/money_format.dart';
import 'package:trotxi_commuter/core/widgets/app_surfaces.dart';
import 'package:trotxi_commuter/core/widgets/commuter_root_header.dart';

String _formatDay(DateTime date) => DateFormat('d MMM y').format(date.toUtc());
// An offer ends at the first excluded instant in Accra. Subtracting just
// one microsecond also preserves the date of a non-midnight end.
String _lastCoveredDay(DateTime end) =>
    _formatDay(end.toUtc().subtract(const Duration(microseconds: 1)));

String _formatDate(Date date) => _formatDay(date.toDateTime());

String _blockLabel(AccessBlock block) => switch (block.kind) {
  AccessBlockKindEnum.paused => 'Your plan is paused.',
  AccessBlockKindEnum.dispute => 'A payment dispute needs attention.',
  AccessBlockKindEnum.opsRestriction =>
    'Operations has temporarily restricted reservations.',
  _ => 'Reservations are temporarily unavailable.',
};

/// Figma's commute-plan destination, backed by the existing Ops offer model.
class WalletTab extends StatefulWidget {
  const WalletTab({super.key, required this.client});
  final CommuterApi client;

  @override
  State<WalletTab> createState() => _WalletTabState();
}

class _WalletTabState extends State<WalletTab> {
  Membership? _membership;
  List<Purchase> _purchases = const [];
  Object? _error;
  bool _loading = true;

  int _loadRevision = 0;
  late final int _session = widget.client.sessionGeneration;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_session != widget.client.sessionGeneration) return;
    final revision = ++_loadRevision;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final (membership, purchases) = await (
        widget.client.membership(),
        widget.client.recentPurchases(limit: 30),
      ).wait;
      widget.client.ensureSession(_session);
      if (!mounted || revision != _loadRevision) return;
      setState(() {
        _membership = membership;
        _purchases = purchases;
        _loading = false;
      });
    } catch (error) {
      if (!mounted ||
          revision != _loadRevision ||
          _session != widget.client.sessionGeneration) {
        return;
      }
      setState(() {
        _error = error;
        _loading = false;
      });
    }
  }

  Purchase? _purchaseFor(MembershipCoverage? coverage) {
    if (coverage == null) return null;
    for (final purchase in _purchases) {
      if (purchase.billingPeriodId == coverage.id) return purchase;
    }
    return null;
  }

  Future<void> _openNotifications() => Navigator.of(context).push<void>(
    MaterialPageRoute(
      builder: (_) => NotificationsInboxPage(client: widget.client),
    ),
  );

  Future<void> _openOffers() async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute(builder: (_) => StandbyPage(client: widget.client)),
    );
    if (mounted) await _load();
  }

  Future<void> _openPayments() async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute(builder: (_) => CheckoutPage(client: widget.client)),
    );
    if (mounted) await _load();
  }

  Future<void> _openAutoRenewal() async {
    var changed = false;
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => AutoRenewalPage(
          client: widget.client,
          onChanged: () => changed = true,
        ),
      ),
    );
    if (mounted && changed) await _load();
  }

  Future<void> _openPause() async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute(builder: (_) => PlanPausePage(client: widget.client)),
    );
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final layout = ResponsiveLayoutInfo.of(context);
    final horizontalPadding = layout.select(
      phone: 24.0,
      tabletPortrait: 28.0,
      tabletLandscape: 32.0,
    );
    final maxWidth = layout.select(
      phone: 560.0,
      tabletPortrait: 700.0,
      tabletLandscape: 880.0,
    );
    return Scaffold(
      backgroundColor: context.appColors.backgroundDefault,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxWidth),
            child: RefreshIndicator(
              onRefresh: _load,
              color: context.appColors.actionPrimaryDefault,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: EdgeInsets.fromLTRB(
                  horizontalPadding,
                  16,
                  horizontalPadding,
                  36,
                ),
                children: _buildBody(context),
              ),
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _buildBody(BuildContext context) {
    final membership = _membership;
    final header = CommuterRootHeader(
      title: 'Wallet',
      subtitle: 'Manage credits, payments and your plan.',
      onNotifications: _openNotifications,
    );
    if (_loading) {
      return [header, const SizedBox(height: 20), const _PlanLoading()];
    }
    if (_error != null || membership == null) {
      return [header, const SizedBox(height: 20), _PlanError(onRetry: _load)];
    }

    final coverage = membership.coverage;
    final purchase = _purchaseFor(coverage);
    final waitingForStart =
        coverage == null && membership.upcomingCoverage != null;
    final blocks = membership.access.canReserve
        ? const <AccessBlock>[]
        : membership.access.blocks.toList();
    void openPlan() => Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => _PlanDetailsPage(
          client: widget.client,
          membership: membership,
          purchase: purchase,
        ),
      ),
    );
    Future<void> openCredits() => Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => CreditHistoryPage(client: widget.client),
      ),
    );
    final c = context.appColors;
    return [
      header,
      const SizedBox(height: 24),
      if (blocks.isNotEmpty) ...[
        _AccessNotice(blocks: blocks),
        const SizedBox(height: 14),
      ],
      Material(
        color: Color.alphaBlend(
          c.actionPrimaryDefault.withValues(alpha: .12),
          c.backgroundDefault,
        ),
        borderRadius: BorderRadius.circular(20),
        child: InkWell(
          onTap: openCredits,
          borderRadius: BorderRadius.circular(20),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'RIDE CREDITS',
                  style: AppTypography.caption.copyWith(
                    fontSize: 10,
                    color: c.actionSecondary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  membership.entitlements.availableCredit.formatted,
                  style: AppTypography.heading2.copyWith(
                    fontSize: 28,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'Choose credit when requesting your next plan.',
                  style: AppTypography.caption.copyWith(
                    fontSize: 11,
                    color: c.textSecondary,
                  ),
                ),
                const SizedBox(height: 10),
                Align(
                  alignment: Alignment.centerRight,
                  child: Text(
                    'View credit activity ›',
                    style: AppTypography.caption.copyWith(
                      fontSize: 11,
                      color: c.actionSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
      const SizedBox(height: 24),
      Text(
        'Commute plan',
        style: AppTypography.label.copyWith(fontWeight: FontWeight.w600),
      ),
      const SizedBox(height: 10),
      if (!waitingForStart)
        _ActivePlanCard(
          membership: membership,
          purchase: purchase,
          onGetPlan: _openOffers,
          onView: openPlan,
        ),
      if (membership.upcomingCoverage case final upcoming?) ...[
        if (!waitingForStart) const SizedBox(height: 12),
        _UpcomingCoverage(coverage: upcoming),
      ],
      const SizedBox(height: 24),
      Text(
        'Payment & renewal',
        style: AppTypography.label.copyWith(fontWeight: FontWeight.w600),
      ),
      const SizedBox(height: 10),
      _PlanAction(
        title: 'Billing & payments',
        subtitle: 'Payment history and receipts',
        onTap: _openPayments,
      ),
      const SizedBox(height: 8),
      _PlanAction(
        title: 'Card auto-renewal',
        subtitle:
            coverage?.renewalMode == MembershipCoverageRenewalModeEnum.automatic
            ? 'Automatic renewal'
            : 'Manual renewal',
        onTap: _openAutoRenewal,
      ),
      if (_purchases.isNotEmpty) ...[
        const SizedBox(height: 24),
        Text(
          'Recent activity',
          style: AppTypography.label.copyWith(fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 10),
        for (final purchase in _purchases.take(3))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _PlanAction(
              title:
                  '${purchasePlanLabel(purchase.plan)} · ${purchaseStateLabel(purchase.state, collectionState: purchase.collectionState)}',
              subtitle:
                  '${purchase.cashDue.formatted} · ${_formatDay(purchase.createdAt)}',
              onTap: () async {
                final latest = await showPurchaseDetailsSheet(
                  context,
                  client: widget.client,
                  purchaseId: purchase.id,
                );
                if (mounted &&
                    latest != null &&
                    latest.state != purchase.state) {
                  await _load();
                }
              },
            ),
          ),
      ],
      const SizedBox(height: 24),
      Text(
        'Manage plan',
        style: AppTypography.label.copyWith(fontWeight: FontWeight.w600),
      ),
      const SizedBox(height: 10),
      _PlanAction(
        title: waitingForStart
            ? 'Waitlist and offers'
            : coverage == null
            ? 'Get a commute plan'
            : 'Change plan',
        subtitle: waitingForStart
            ? 'Review your requests and offers'
            : 'Request a route, schedule or plan through Trotxi',
        onTap: _openOffers,
      ),
      if (coverage != null) ...[
        const SizedBox(height: 8),
        _PlanAction(
          title: 'Pause & resume',
          subtitle: 'Preserve unused rides while taking a break',
          onTap: _openPause,
        ),
      ],
    ];
  }
}

class _ActivePlanCard extends StatelessWidget {
  const _ActivePlanCard({
    required this.membership,
    required this.purchase,
    required this.onGetPlan,
    required this.onView,
  });
  final Membership membership;
  final Purchase? purchase;
  final VoidCallback onGetPlan, onView;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final coverage = membership.coverage;
    if (coverage == null) {
      return AppSurface(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'NO ACTIVE PLAN',
              style: AppTypography.caption.copyWith(
                color: colors.actionSecondary,
                fontWeight: FontWeight.w700,
                letterSpacing: .5,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'Start your commute plan',
              style: AppTypography.heading3.copyWith(color: colors.textPrimary),
            ),
            const SizedBox(height: 6),
            Text(
              'Tell us your route and travel days. Operations will send an offer for you to review.',
              style: AppTypography.caption.copyWith(
                color: colors.textSecondary,
              ),
            ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: onGetPlan,
              child: const Text('Join the waitlist'),
            ),
          ],
        ),
      );
    }

    final plan = purchase?.plan;
    final renewal = coverage.endsAt == null
        ? 'Manual renewal'
        : coverage.renewalMode == MembershipCoverageRenewalModeEnum.automatic
        ? 'Renews ${_formatDay(coverage.endsAt!)}'
        : 'Coverage ends ${_lastCoveredDay(coverage.endsAt!)}';
    return Material(
      color: colors.surfaceElevated,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: colors.borderSubtle),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onView,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Icon(
                Icons.confirmation_number_outlined,
                color: colors.actionSecondary,
                size: 26,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${membership.entitlements.remainingRides} rides remaining',
                      style: AppTypography.label.copyWith(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      plan == null
                          ? renewal
                          : '${commutePlanLabel(plan.name)} · $renewal',
                      style: AppTypography.caption.copyWith(
                        fontSize: 10,
                        color: colors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  AppStatusBadge(
                    label: coverage.paused ? 'Paused' : 'Active',
                    color: coverage.paused
                        ? colors.warning
                        : colors.actionSecondary,
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'View plan ›',
                    style: AppTypography.caption.copyWith(
                      fontSize: 11,
                      color: colors.actionSecondary,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PlanAction extends StatelessWidget {
  const _PlanAction({
    required this.title,
    required this.subtitle,
    required this.onTap,
  });
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Material(
      color: colors.surfaceElevated,
      shape: RoundedRectangleBorder(
        side: BorderSide(color: colors.borderSubtle),
        borderRadius: BorderRadius.circular(14),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: AppTypography.label.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      subtitle,
                      style: AppTypography.caption.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(
                Icons.chevron_right_rounded,
                size: 20,
                color: colors.iconSubtle,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AccessNotice extends StatelessWidget {
  const _AccessNotice({required this.blocks});
  final List<AccessBlock> blocks;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.warning.withValues(alpha: .1),
        border: Border.all(color: colors.warning.withValues(alpha: .35)),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.info_outline_rounded, color: colors.warning, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Reservations need attention',
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                const SizedBox(height: 4),
                for (final block in blocks)
                  Text(
                    _blockLabel(block),
                    style: AppTypography.caption.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _UpcomingCoverage extends StatelessWidget {
  const _UpcomingCoverage({required this.coverage});
  final MembershipCoverage coverage;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.actionPrimaryDefault.withValues(alpha: .08),
        border: Border.all(
          color: colors.actionPrimaryDefault.withValues(alpha: .24),
        ),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.event_available_rounded, color: colors.actionSecondary),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Upcoming coverage paid',
                  style: AppTypography.label.copyWith(
                    color: colors.textPrimary,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Starts ${_formatDay(coverage.startsAt)}${coverage.endsAt == null ? '' : ' · Through ${_lastCoveredDay(coverage.endsAt!)}'}',
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'These rides become available when this coverage starts.',
                  style: AppTypography.caption.copyWith(
                    color: colors.textSecondary,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _PlanDetailsPage extends StatelessWidget {
  const _PlanDetailsPage({
    required this.client,
    required this.membership,
    required this.purchase,
  });
  final CommuterApi client;
  final Membership membership;
  final Purchase? purchase;

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final coverage = membership.coverage;
    final commute = membership.commute;
    return Scaffold(
      backgroundColor: colors.backgroundDefault,
      appBar: CommuterDetailBar(title: const Text('Plan details')),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(24, 20, 24, 36),
          children: [
            AppPageHeading(
              title: purchase == null
                  ? 'Your commute plan'
                  : 'Trotxi ${commutePlanLabel(purchase!.plan.name)}',
              subtitle: coverage == null
                  ? 'You do not have active coverage.'
                  : 'Your route, rides and renewal in one place.',
            ),
            const SizedBox(height: 20),
            AppSurface(
              child: Column(
                children: [
                  AppDetailRow(
                    label: 'Status',
                    value: coverage == null
                        ? 'No active plan'
                        : coverage.paused
                        ? 'Paused'
                        : 'Active',
                  ),
                  if (coverage != null) ...[
                    const Divider(height: 24),
                    AppDetailRow(
                      label: 'Coverage',
                      value: coverage.endsAt == null
                          ? 'From ${_formatDay(coverage.startsAt)}'
                          : '${_formatDay(coverage.startsAt)} to ${_lastCoveredDay(coverage.endsAt!)}',
                    ),
                  ],
                  const Divider(height: 24),
                  AppDetailRow(
                    label: 'Rides remaining',
                    value: '${membership.entitlements.remainingRides}',
                  ),
                  const Divider(height: 24),
                  AppDetailRow(
                    label: 'Available Ride Credit',
                    value: membership.entitlements.availableCredit.formatted,
                  ),
                  const Divider(height: 24),
                  AppDetailRow(
                    label: 'Total Ride Credit',
                    value: membership.entitlements.credit.formatted,
                  ),
                  if (membership.entitlements.heldCredit.amountMinor > 0) ...[
                    const Divider(height: 24),
                    AppDetailRow(
                      label: 'Credit being processed',
                      value: membership.entitlements.heldCredit.formatted,
                    ),
                  ],
                ],
              ),
            ),
            if (commute != null) ...[
              const SizedBox(height: 20),
              Text(
                'Your commute',
                style: AppTypography.label.copyWith(color: colors.textPrimary),
              ),
              const SizedBox(height: 12),
              AppSurface(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      commute.routeName,
                      style: AppTypography.heading3.copyWith(
                        color: colors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 10),
                    for (final leg in commute.legs)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          '${leg.direction == CommuteLegViewDirectionEnum.outbound ? 'Outbound' : 'Return'} · ${leg.localDeparture}\n${leg.pickupName} → ${leg.dropoffName}',
                          style: AppTypography.caption.copyWith(
                            color: colors.textSecondary,
                          ),
                        ),
                      ),
                    const SizedBox(height: 10),
                    Text(
                      commute.effectiveTo == null
                          ? 'From ${_formatDate(commute.effectiveFrom)}'
                          : '${_formatDate(commute.effectiveFrom)} to ${_formatDate(commute.effectiveTo!)}',
                      style: AppTypography.caption.copyWith(
                        color: colors.textTertiary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 20),
            _PlanAction(
              title: 'Card auto-renewal',
              subtitle: 'Manage renewal and saved-card controls',
              onTap: () => Navigator.of(context).push<void>(
                MaterialPageRoute(
                  builder: (_) => AutoRenewalPage(client: client),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PlanLoading extends StatelessWidget {
  const _PlanLoading();

  @override
  Widget build(BuildContext context) => AppSurface(
    child: SizedBox(
      height: 120,
      child: Center(
        child: CircularProgressIndicator(
          color: context.appColors.actionPrimaryDefault,
        ),
      ),
    ),
  );
}

class _PlanError extends StatelessWidget {
  const _PlanError({required this.onRetry});
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => AppSurface(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Could not load your commute plan',
          style: AppTypography.label.copyWith(
            color: context.appColors.textPrimary,
          ),
        ),
        const SizedBox(height: 8),
        TextButton(onPressed: onRetry, child: const Text('Try again')),
      ],
    ),
  );
}
