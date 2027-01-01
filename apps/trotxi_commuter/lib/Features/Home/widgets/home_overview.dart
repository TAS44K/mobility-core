import 'dart:async';

import 'package:trotxi_client/mobile_design.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/core/config/theme/app_colors.dart';
import 'package:trotxi_commuter/core/config/theme/app_typography.dart';
import 'commuter_skeleton.dart';
import 'Trips/trip_details_page.dart';
import 'Trips/confirm_ride_page.dart';
import '../pages/home_page_provider.dart';

void refreshHomeOverview(WidgetRef ref, CommuterApi client) {
  client.invalidateHomeReservations();
  ref.invalidate(homeDetailProvider);
  ref.invalidate(homeMembershipProvider(client));
  ref.invalidate(homeJourneyWindowProvider(client));
  ref.invalidate(rideLifecycleProvider);
}

// Supplemental requests stay independent of the authoritative ride state.
// Session checks prevent late data from a previous sign-in being displayed.
final homeMembershipProvider = FutureProvider.autoDispose
    .family<wire.Membership, CommuterApi>((ref, client) async {
      final generation = client.sessionGeneration;
      ref.watch(homeServiceDayProvider);
      final result = await client.membership();
      client.ensureSession(generation);
      return result;
    }, retry: noHomeRetry);

// Keep reversible decisions with the upcoming ride, from the same snapshot.
// A later offer must not hide the rider's earlier decision.
typedef HomeJourneyWindow = ({
  wire.Reservation? next,
  wire.Reservation? following,
  List<wire.Reservation> declined,
});

/// The first trip that the card at the top of Home is not already showing.
wire.Reservation? upcomingBelow(HomeJourneyWindow? window, String? shownAbove) {
  final next = window?.next;
  return next != null && next.id == shownAbove ? window?.following : next;
}

final homeJourneyWindowProvider = FutureProvider.autoDispose
    .family<HomeJourneyWindow, CommuterApi>((ref, client) async {
      final generation = client.sessionGeneration;
      final today = ref.watch(homeServiceDayProvider);
      final clock = ref.watch(homeClockProvider);
      final rows = await client.homeReservations(today);
      client.ensureSession(generation);
      final now = clock().toUtc();
      unawaited(client.saveBoardingCodes(rows, now));
      final upcoming = upcomingReservations(rows, today, now);
      var next = upcoming.firstOrNull;
      var all = rows;
      if (next == null) {
        // Only a missing earlier candidate makes the final look-ahead day relevant.
        final last = today
            .toDateTime(utc: true)
            .add(const Duration(days: 30))
            .toDate();
        final tail = await client.reservations(from: last, to: last);
        client.ensureSession(generation);
        next = upcomingReservations(tail, today, now).firstOrNull;
        all = [...rows, ...tail.where((r) => r.travelDate == last)];
      }
      final declined =
          all
              .where(
                (r) =>
                    r.status == wire.ReservationStatusEnum.declined &&
                    r.tripStatus == wire.ReservationTripStatusEnum.scheduled &&
                    r.tripId != null &&
                    r.tripScheduledAt?.isAfter(now) == true,
              )
              .toList()
            ..sort(compareHomeJourneys);
      return (
        next: next,
        following: upcoming.elementAtOrNull(1),
        declined: declined,
      );
    }, retry: noHomeRetry);

final homeUpcomingDetailProvider = FutureProvider.autoDispose
    .family<wire.ReservationDetail?, CommuterApi>((ref, client) async {
      final generation = client.sessionGeneration;
      final reservation = (await ref.watch(
        homeJourneyWindowProvider(client).future,
      )).next;
      if (reservation == null) return null;
      final detail = await ref.watch(
        homeDetailProvider((client, reservation.id)).future,
      );
      client.ensureSession(generation);
      return detail;
    }, retry: noHomeRetry);

class HomePlanSummary extends ConsumerWidget {
  const HomePlanSummary({super.key, required this.client, this.onOpen});
  final CommuterApi client;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;
    final value = ref.watch(homeMembershipProvider(client));
    final hasValue = value.hasValue && canRetainHomeData(value);
    if (value.isLoading && !hasValue) {
      return const CommuterSkeleton.summary('Loading your plan');
    }
    final membership = hasValue ? value.value : null;
    final active =
        membership?.coverage?.state == wire.MembershipCoverageStateEnum.open;
    final blocked =
        (membership?.access.blocks.isNotEmpty ?? false) ||
        (membership?.coverage?.paused ?? false);
    final title = value.hasError && !hasValue
        ? 'Plan unavailable'
        : active
        ? (blocked ? 'Check your commute plan' : 'Commute plan active')
        : membership?.upcomingCoverage != null
        ? 'Your next plan is ready'
        : 'Plan your commute';
    final subtitle = value.hasError && !hasValue
        ? 'Tap to try again'
        : membership == null
        ? 'Your balance will appear here'
        : active
        ? '${membership.entitlements.remainingRides} rides remaining'
        : membership.upcomingCoverage != null
        ? 'View your upcoming coverage'
        : 'Choose a route and request an offer';
    final stacked = MediaQuery.textScalerOf(context).scale(12) > 15;
    final action = Text(
      value.hasError ? 'Retry' : 'View plan',
      textAlign: TextAlign.right,
      style: TextStyle(
        fontFamily: 'Poppins',
        fontSize: 12,
        color: colors.actionSecondary,
        fontWeight: FontWeight.w600,
      ),
    );
    return Material(
      color: colors.surfaceElevated,
      shape: MobileDesign.cardShape(colors.borderSubtle),
      child: Semantics(
        button: true,
        child: InkWell(
          borderRadius: BorderRadius.circular(MobileDesign.cardRadius),
          onTap: value.hasError
              ? () => ref.invalidate(homeMembershipProvider(client))
              : onOpen,
          child: Semantics(
            excludeSemantics: true,
            label:
                "$title. $subtitle. ${value.hasError ? 'Retry' : 'View plan'}",
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 11,
                    backgroundColor: colors.backgroundSubtle,
                    child: Icon(
                      active && !blocked
                          ? Icons.check_rounded
                          : Icons.directions_bus_outlined,
                      size: 14,
                      color: colors.actionSecondary,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: AppTypography.label.copyWith(
                            fontFamily: 'Poppins',
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          subtitle,
                          style: AppTypography.caption.copyWith(
                            fontFamily: 'Poppins',
                            color: colors.textSecondary,
                          ),
                        ),
                        if (stacked) action,
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  if (!stacked) action,
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class HomeUpcoming extends ConsumerWidget {
  const HomeUpcoming({
    super.key,
    required this.client,
    this.onSeeAll,
    this.title = 'Upcoming',
    this.shownAbove,
    this.now = DateTime.now,
  });
  final CommuterApi client;
  final VoidCallback? onSeeAll;
  final String title;

  /// The reservation in the card at the top of Home, which is not repeated.
  final String? shownAbove;
  final DateTime Function() now;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;
    final upcoming = ref.watch(homeJourneyWindowProvider(client));
    final hasValue = upcoming.hasValue && canRetainHomeData(upcoming);
    final today = ref.watch(homeServiceDayProvider);
    final previous = upcomingBelow(
      hasValue ? upcoming.value : null,
      shownAbove,
    );
    final reservation =
        previous != null && previous.travelDate.compareTo(today) >= 0
        ? previous
        : null;
    final detailAsync = reservation == null
        ? null
        : ref.watch(homeDetailProvider((client, reservation.id)));
    final candidate = detailAsync == null || !canRetainHomeData(detailAsync)
        ? null
        : detailAsync.value;
    final detail =
        candidate?.reservation.id == reservation?.id &&
            candidate?.reservation.tripId == reservation?.tripId &&
            candidate?.reservation.status == reservation?.status &&
            (reservation?.status != wire.ReservationStatusEnum.pending ||
                (candidate?.reservation.journeyConfirmed == true) ==
                    (reservation?.journeyConfirmed == true))
        ? candidate
        : null;
    final date = reservation?.travelDate.toDateTime();
    final scheduled = detail?.trip?.scheduledAt.toUtc();
    final utc = now().toUtc();
    final heading =
        title == 'Upcoming' &&
            date == DateTime(utc.year, utc.month, utc.day + 1)
        ? 'Tomorrow'
        : title;
    final cancelled =
        detail?.trip?.status ==
            wire.ReservationDetailTripStatusEnum.cancelled &&
        !(reservation?.status == wire.ReservationStatusEnum.pending &&
            reservation?.journeyConfirmed == true);
    final pending =
        reservation?.status == wire.ReservationStatusEnum.pending &&
        reservation?.journeyConfirmed != true;
    final held =
        !cancelled &&
        reservation?.status == wire.ReservationStatusEnum.reserved;
    final confirmed =
        held ||
        (!cancelled &&
            reservation?.status == wire.ReservationStatusEnum.pending &&
            reservation?.journeyConfirmed == true);
    final subtitle = upcoming.hasError && reservation == null
        ? 'Could not load upcoming trips. Tap to retry.'
        : reservation == null
        ? 'Your next reservation will appear here.'
        : cancelled
        ? 'Trip cancelled'
        : pending
        ? 'Awaiting confirmation'
        : 'Journey confirmed';
    final stacked = MediaQuery.textScalerOf(context).scale(12) > 15;
    final status = Text(
      'Confirmed',
      style: AppTypography.caption.copyWith(color: colors.actionSecondary),
    );
    final header = Row(
      children: [
        Expanded(
          child: Text(
            heading,
            style: AppTypography.label.copyWith(
              fontSize: 16,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        TextButton(
          onPressed: onSeeAll,
          child: const Text('See all', style: TextStyle(fontSize: 12)),
        ),
      ],
    );
    if (upcoming.isLoading && !hasValue) {
      return Column(
        children: [
          header,
          const SizedBox(height: 4),
          const CommuterSkeleton.summary('Loading upcoming trips'),
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        header,
        const SizedBox(height: 4),
        Material(
          color: colors.surfaceElevated,
          shape: MobileDesign.cardShape(colors.borderSubtle),
          child: Semantics(
            button: true,
            child: InkWell(
              borderRadius: BorderRadius.circular(MobileDesign.cardRadius),
              onTap: upcoming.hasError
                  ? () => ref.invalidate(homeJourneyWindowProvider(client))
                  : reservation == null
                  ? onSeeAll
                  : () async {
                      await Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => pending && !cancelled
                              ? ConfirmRidePage(
                                  client: client,
                                  reservationId: reservation.id,
                                )
                              : TripDetailsPage(
                                  client: client,
                                  reservationId: reservation.id,
                                ),
                        ),
                      );
                      if (context.mounted) refreshHomeOverview(ref, client);
                    },
              child: Semantics(
                excludeSemantics: true,
                label: [
                  if (date != null) DateFormat('EEEE, d MMM').format(date),
                  if (detail?.pickupStop != null && detail?.dropoffStop != null)
                    '${detail!.pickupStop!.name} to ${detail.dropoffStop!.name}'
                  else if (detail?.route != null)
                    detail!.route!.name,
                  if (reservation != null)
                    reservation.direction ==
                            wire.ReservationDirectionEnum.outbound
                        ? 'Going'
                        : 'Coming back',
                  subtitle,
                  if (scheduled != null)
                    "Departs ${DateFormat('h:mm a').format(scheduled)}",
                ].join('. '),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      if (date != null) ...[
                        Container(
                          constraints: const BoxConstraints(minWidth: 52),
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          decoration: BoxDecoration(
                            color: colors.backgroundSubtle,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Column(
                            children: [
                              Text(
                                DateFormat('EEE').format(date).toUpperCase(),
                                style: AppTypography.caption.copyWith(
                                  color: colors.actionSecondary,
                                ),
                              ),
                              Text(
                                DateFormat('d').format(date),
                                style: AppTypography.title.copyWith(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 14),
                      ],
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (detail?.pickupStop != null &&
                                          detail?.dropoffStop != null
                                      ? '${detail!.pickupStop!.name} → ${detail.dropoffStop!.name}'
                                      : detail?.route?.name) ??
                                  (reservation == null
                                      ? upcoming.hasError
                                            ? 'Trips unavailable'
                                            : 'No trip to show yet'
                                      : reservation.direction ==
                                            wire
                                                .ReservationDirectionEnum
                                                .outbound
                                      ? 'Going'
                                      : 'Coming back'),
                              style: AppTypography.label.copyWith(
                                fontWeight: FontWeight.w600,
                                fontFamilyFallback: const ['Inter'],
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              [
                                if (held)
                                  'Seat held'
                                else if (!confirmed || scheduled == null)
                                  subtitle,
                                if (scheduled != null)
                                  'Departs ${DateFormat('h:mm a').format(scheduled)}',
                              ].join(' · '),
                              style: AppTypography.caption.copyWith(
                                color: cancelled
                                    ? colors.error
                                    : colors.textSecondary,
                              ),
                            ),
                            if (confirmed && stacked) status,
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          if (confirmed && !stacked) status,
                          Icon(
                            upcoming.hasError
                                ? Icons.refresh_rounded
                                : Icons.chevron_right_rounded,
                            size: 20,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
