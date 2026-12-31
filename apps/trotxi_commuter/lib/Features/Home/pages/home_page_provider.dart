import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderException;
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/api/commuter_api.dart';
import 'package:trotxi_commuter/main.dart';

typedef ReservationDto = wire.Reservation;

enum CommuteDirection { outbound, returning }

// Use one clock for service days and eligibility across both Home reads.
final homeClockProvider = Provider<DateTime Function()>((ref) => DateTime.now);

// Change the service day once at midnight, rather than polling for a new day.
final homeServiceDayProvider = Provider<wire.Date>((ref) {
  final now = ref.watch(homeClockProvider)().toUtc();
  final midnight = DateTime.utc(now.year, now.month, now.day + 1);
  final timer = Timer(midnight.difference(now), ref.invalidateSelf);
  ref.onDispose(timer.cancel);
  return wire.Date(now.year, now.month, now.day);
});

Duration? noHomeRetry(int retryCount, Object error) => null;

// Retain a last-successful read only for a transient failure, never an access
// refusal. Dependent provider Futures can wrap the original exception.
bool canRetainHomeData(AsyncValue<Object?> value) {
  Object? error = value.error;
  while (error is ProviderException) {
    error = error.exception;
  }
  return error == null ||
      error is wire.OfflineException ||
      error is wire.RateLimitException ||
      error is wire.ApiException &&
          (error.statusCode == 0 || error.statusCode >= 500);
}

class SelectedDirection extends Notifier<CommuteDirection> {
  @override
  CommuteDirection build() => CommuteDirection.outbound;
  void select(CommuteDirection direction) => state = direction;
}

final selectedDirectionProvider =
    NotifierProvider<SelectedDirection, CommuteDirection>(
      SelectedDirection.new,
    );

class EtaPhase {
  final Duration? eta;
  final bool isEstimated;
  const EtaPhase({this.eta, required this.isEstimated});
}

sealed class RideLifecycleState {
  const RideLifecycleState();
}

class RidePending extends RideLifecycleState {
  const RidePending({this.reservationId, this.reservationTripId});
  final String? reservationId;
  final String? reservationTripId;
}

class RideReserved extends RideLifecycleState {
  final String? tripId;
  final String? reservationId;
  // Includes the planned departure before physical seat allocation.
  final String? reservationTripId;
  // Authoritative even when optional reservation details are unavailable.
  final wire.ReservationTripStatusEnum? tripStatus;
  final EtaPhase etaPhase;
  const RideReserved({
    required this.tripId,
    required this.etaPhase,
    this.reservationId,
    this.reservationTripId,
    this.tripStatus,
  });
}

class RideBoarded extends RideLifecycleState {
  final String tripId;
  final String? reservationId;
  final DateTime? overnightCutoff;
  const RideBoarded({
    required this.tripId,
    this.reservationId,
    this.overnightCutoff,
  });
}

class RideCompleted extends RideLifecycleState {
  const RideCompleted({required this.reservationId});
  final String reservationId;
}

class RideDeclined extends RideLifecycleState {
  const RideDeclined();
}

class RideUnseated extends RideLifecycleState {
  const RideUnseated();
}

class RideNoShow extends RideLifecycleState {
  const RideNoShow();
}

class RideReleased extends RideLifecycleState {
  const RideReleased();
}

class RideOperatorCancelled extends RideLifecycleState {
  const RideOperatorCancelled();
}

// A scheduled bus can run late. Only a prompt expires at the planned time.
// Active trips and confirmations waiting for a replacement bus are governed
// by their status, not by the cancelled bus's original departure.
bool awaitingReallocation(wire.Reservation row) =>
    row.status == wire.ReservationStatusEnum.pending &&
    row.journeyConfirmed == true &&
    row.tripStatus == wire.ReservationTripStatusEnum.cancelled;

DateTime? lateJourneyCutoff(wire.Reservation row) =>
    row.tripStatus == wire.ReservationTripStatusEnum.scheduled &&
        (row.status == wire.ReservationStatusEnum.reserved ||
            row.status == wire.ReservationStatusEnum.boarded ||
            row.status == wire.ReservationStatusEnum.pending &&
                row.journeyConfirmed == true)
    ? row.tripScheduledAt?.add(const Duration(hours: 2))
    : null;

bool isLateJourney(wire.Reservation row, DateTime now) =>
    lateJourneyCutoff(row)?.isAfter(now) == true &&
    !row.tripScheduledAt!.isAfter(now);

int compareHomeJourneys(wire.Reservation a, wire.Reservation b) {
  final day = a.travelDate.compareTo(b.travelDate);
  if (day != 0) return day;
  final at = a.tripScheduledAt, bt = b.tripScheduledAt;
  if (at != null && bt != null) {
    final time = at.compareTo(bt);
    if (time != 0) return time;
  }
  return a.direction.name.compareTo(b.direction.name);
}

// Both Home surfaces use the same ordering and Ghana service-day boundary.
List<wire.Reservation> upcomingReservations(
  List<wire.Reservation> rows,
  wire.Date today,
  DateTime now,
) => rows.where((r) {
  if (r.status != wire.ReservationStatusEnum.reserved &&
      r.status != wire.ReservationStatusEnum.pending) {
    return false;
  }
  // A late scheduled departure can cross midnight.
  if (isLateJourney(r, now)) return true;
  if (r.travelDate.compareTo(today) < 0) return false;
  if (r.tripStatus == wire.ReservationTripStatusEnum.active) {
    return r.status == wire.ReservationStatusEnum.reserved;
  }
  if (r.tripStatus == wire.ReservationTripStatusEnum.completed) return false;
  if (r.tripStatus == wire.ReservationTripStatusEnum.cancelled) {
    return awaitingReallocation(r);
  }
  return r.tripScheduledAt?.isAfter(now) ?? true;
}).toList()..sort(compareHomeJourneys);

abstract class ReservationRepository {
  Future<ReservationDto?> fetchTodayReservation();
}

class DioReservationRepository implements ReservationRepository {
  DioReservationRepository(
    this.client,
    this.direction,
    this.today, {
    this.shareWindow = false,
    this.now = DateTime.now,
  });
  final bool shareWindow;
  final DateTime Function() now;
  final CommuterApi client;
  final CommuteDirection direction;
  final wire.Date today;
  @override
  Future<ReservationDto?> fetchTodayReservation() async {
    // Service calendars are Africa/Accra (UTC), regardless of phone timezone.
    final day = today.toDateTime(utc: true);
    final rows = shareWindow
        ? await client.homeReservations(today)
        : await client.reservations(
            from: day.subtract(const Duration(days: 1)).toDate(),
            to: day.add(const Duration(days: 1)).toDate(),
          );
    final selectedDirection = direction == CommuteDirection.outbound
        ? wire.ReservationDirectionEnum.outbound
        : wire.ReservationDirectionEnum.return_;
    final active = rows
        .where(
          (r) =>
              r.travelDate.compareTo(
                    day.add(const Duration(days: 1)).toDate(),
                  ) <=
                  0 &&
              r.tripId != null &&
              r.tripStatus == wire.ReservationTripStatusEnum.active &&
              (r.status == wire.ReservationStatusEnum.boarded ||
                  r.status == wire.ReservationStatusEnum.reserved),
        )
        .toList();
    final boarded = active
        .where((r) => r.status == wire.ReservationStatusEnum.boarded)
        .toList();
    if (boarded.length > 1) {
      throw const ApiException(
        502,
        'More than one boarded active journey was returned.',
      );
    }
    // The journey actually under way takes precedence over a direction tab or
    // the calendar date, including a midnight crossing or accepted early start.
    if (boarded.isNotEmpty) return boarded.single;
    // A scan can settle boarding before dispatch marks the run active.
    // After midnight an unstarted scan only wins during the late-journey window.
    final instant = now().toUtc();
    final boarding =
        rows
            .where(
              (r) =>
                  r.status == wire.ReservationStatusEnum.boarded &&
                  r.tripStatus == wire.ReservationTripStatusEnum.scheduled &&
                  r.tripId != null &&
                  (r.travelDate == today ||
                      r.travelDate.compareTo(today) < 0 &&
                          isLateJourney(r, instant)),
            )
            .toList()
          ..sort(compareHomeJourneys);
    if (boarding.isNotEmpty) return boarding.last;
    final selectedActive = active
        .where((r) => r.direction == selectedDirection)
        .toList();
    if (selectedActive.length == 1) return selectedActive.single;
    if (active.length == 1) return active.single;
    if (shareWindow) {
      final upcoming = upcomingReservations(rows, today, instant);
      if (upcoming.isNotEmpty &&
          upcoming.first.travelDate.compareTo(today) <= 0) {
        // Older reservation lists lack times. Only use the selected direction
        // to break ties when the server cannot give a chronological order.
        if (upcoming.first.tripScheduledAt == null) {
          return upcoming
                  .where(
                    (r) =>
                        r.travelDate == today &&
                        r.direction == selectedDirection,
                  )
                  .firstOrNull ??
              upcoming.first;
        }
        return upcoming.first;
      }
    }
    final matching = rows
        .where((r) => r.travelDate == today && r.direction == selectedDirection)
        .toList();
    // An Ops cancellation can leave history alongside the replacement.
    if (matching.length > 1) {
      final cancelled = matching.first;
      matching.removeWhere(
        (r) => r.status == wire.ReservationStatusEnum.operatorCancelled,
      );
      if (matching.isEmpty) return cancelled;
    }
    if (shareWindow) {
      // Scheduled decisions were handled above. Don't resurrect expired trips.
      matching.removeWhere(
        (r) =>
            r.status == wire.ReservationStatusEnum.reserved ||
            r.status == wire.ReservationStatusEnum.pending,
      );
    }
    if (matching.length > 1) {
      throw const ApiException(
        502,
        'More than one reservation was returned for this direction.',
      );
    }
    return matching.isEmpty ? null : matching.single;
  }
}

final reservationRepositoryProvider = Provider<ReservationRepository>(
  (ref) => DioReservationRepository(
    ref.watch(trotxiClientProvider),
    ref.watch(selectedDirectionProvider),
    ref.watch(homeServiceDayProvider),
    shareWindow: true,
    now: ref.watch(homeClockProvider),
  ),
);

class RideLifecycleNotifier extends AsyncNotifier<RideLifecycleState?> {
  @override
  FutureOr<RideLifecycleState?> build() async {
    final today = ref.watch(homeServiceDayProvider);
    final r = await ref
        .watch(reservationRepositoryProvider)
        .fetchTodayReservation();
    if (r == null) return null;
    if (r.status == wire.ReservationStatusEnum.boarded && r.tripId == null) {
      throw const ApiException(502, 'Boarded reservation has no departure.');
    }
    if (r.status == wire.ReservationStatusEnum.pending &&
        r.journeyConfirmed != true) {
      return RidePending(reservationId: r.id, reservationTripId: r.tripId);
    }
    if (r.status == wire.ReservationStatusEnum.reserved ||
        r.journeyConfirmed == true &&
            r.status == wire.ReservationStatusEnum.pending) {
      return RideReserved(
        reservationTripId: r.tripId,
        tripStatus: r.tripStatus,
        tripId: r.status == wire.ReservationStatusEnum.reserved
            ? r.tripId
            : null,
        reservationId: r.id,
        etaPhase: const EtaPhase(isEstimated: true),
      );
    }
    if (r.status == wire.ReservationStatusEnum.boarded) {
      if (r.tripStatus == wire.ReservationTripStatusEnum.completed) {
        return RideCompleted(reservationId: r.id);
      }
      if (r.tripStatus == wire.ReservationTripStatusEnum.cancelled) {
        return const RideOperatorCancelled();
      }
      return RideBoarded(
        tripId: r.tripId!,
        reservationId: r.id,
        overnightCutoff: r.travelDate.compareTo(today) < 0
            ? lateJourneyCutoff(r)
            : null,
      );
    }
    if (r.status == wire.ReservationStatusEnum.declined) {
      return const RideDeclined();
    }
    if (r.status == wire.ReservationStatusEnum.unseated) {
      return const RideUnseated();
    }
    if (r.status == wire.ReservationStatusEnum.noShow) {
      return const RideNoShow();
    }
    if (r.status == wire.ReservationStatusEnum.operatorCancelled) {
      return const RideOperatorCancelled();
    }
    throw const ApiException(502, 'Unknown reservation state.');
  }
}

final rideLifecycleProvider =
    AsyncNotifierProvider<RideLifecycleNotifier, RideLifecycleState?>(
      RideLifecycleNotifier.new,
      retry: noHomeRetry,
    );

// Optional hero details must never delay the authoritative reservation state.
// Watch identity, rather than each status request's Future. Refreshing the
// same ride must not detach and recreate its shared detail request.
// The root ProviderScope is replaced on session changes.
final homeReservationDetailProvider =
    FutureProvider.autoDispose<wire.ReservationDetail?>((ref) async {
      final client = ref.watch(trotxiClientProvider);
      final identity = await ref.watch(
        rideLifecycleProvider.selectAsync((ride) {
          return switch (ride) {
            RideReserved(
              :final reservationId,
              :final tripId,
              :final reservationTripId,
            ) =>
              (reservationId, reservationTripId ?? tripId, ride.runtimeType),
            RidePending(:final reservationId, :final reservationTripId) => (
              reservationId,
              reservationTripId,
              ride.runtimeType,
            ),
            RideBoarded(:final reservationId, :final tripId) => (
              reservationId,
              tripId,
              ride.runtimeType,
            ),
            RideCompleted(:final reservationId) => (
              reservationId,
              null,
              ride.runtimeType,
            ),
            _ => (null, null, ride.runtimeType),
          };
        }),
      );
      final reservationId = identity.$1;
      if (reservationId == null) return null;
      return ref.watch(homeDetailProvider((client, reservationId)).future);
    }, retry: noHomeRetry);

// The hero and upcoming card can refer to the same reservation. Share that
// request rather than fetching it twice; session scope is part of the key.
final homeDetailProvider = FutureProvider.autoDispose
    .family<wire.ReservationDetail, (CommuterApi, String)>((ref, key) async {
      final (client, id) = key;
      final generation = client.sessionGeneration;
      final detail = await client.reservationDetail(id);
      client.ensureSession(generation);
      return detail;
    }, retry: noHomeRetry);
