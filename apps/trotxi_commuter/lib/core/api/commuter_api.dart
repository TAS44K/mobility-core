import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:trotxi_client/commuter_data_client.dart';
import 'package:trotxi_client/commuter_checkout.dart';
import 'package:trotxi_client/commuter_session_client.dart';
import 'package:trotxi_client/scoped_token_store.dart';
import 'package:trotxi_client/trotxi_client.dart' as wire;
import 'package:trotxi_commuter/core/cache/public_cache.dart';
import 'package:trotxi_commuter/core/cache/offline_boarding.dart';

export 'package:trotxi_client/trotxi_client.dart'
    show
        Account,
        Session,
        TrotxiException,
        ApiException,
        OfflineException,
        UnauthorizedException,
        UpgradeRequiredException,
        RateLimitException;

enum CommuterStage { loading, signedOut, ready, failed }

/// The root replaces its navigator AND provider container on session change.
class CommuterApi extends CommuterDataClient {
  factory CommuterApi({
    required wire.TrotxiApiClient client,
    required ScopedTokenStore store,
    required wire.ClientMetadata metadata,
    PublicCache? publicCache,
  }) =>
      CommuterApi._(client, store, metadata, ValueNotifier(false), publicCache);

  CommuterApi._(
    wire.TrotxiApiClient transport,
    ScopedTokenStore tokens,
    wire.ClientMetadata metadata,
    this.upgradeRequired,
    this.publicCache,
  ) : auth = CommuterSessionClient(
        client: transport,
        store: tokens,
        metadata: metadata,
      ),
      super(
        client: transport,
        store: tokens,
        metadata: metadata,
        onUpgradeRequired: () => upgradeRequired.value = true,
      ) {
    store.onCleared = _cleared;
  }

  final CommuterSessionClient auth;

  /// Absent in tests and wherever the phone offers no cache directory.
  final PublicCache? publicCache;
  final ValueNotifier<bool> upgradeRequired;
  final stage = ValueNotifier(CommuterStage.loading);
  final identityRevision = ValueNotifier(0);
  final membershipRevision = ValueNotifier(0);
  wire.Account? _account;
  int? _accountGeneration;
  wire.Account? get currentAccount =>
      _accountGeneration == store.generation ? _account : null;
  set currentAccount(wire.Account? value) {
    _accountGeneration = store.generation;
    _account = value;
    offlineBoarding.attach(value?.id);
  }

  late final offlineBoarding = OfflineBoarding(store);

  bool get offlineStartup =>
      stage.value == CommuterStage.failed &&
      startupError is wire.OfflineException &&
      !upgradeRequired.value &&
      offlineBoarding.journeys().isNotEmpty;

  Future<T> _boardingRead<T>(String? id, Future<T> Function() read) async {
    final generation = sessionGeneration;
    try {
      return await read();
    } on wire.TrotxiException catch (error) {
      if (!_closed && generation == store.generation) {
        if (error is wire.UnauthorizedException ||
            error is wire.ApiException &&
                const [401, 403].contains(error.statusCode)) {
          offlineBoarding.clear();
          offlineBoarding.attach(currentAccount?.id);
        } else if (id != null &&
            error is wire.ApiException &&
            const [404, 409, 410].contains(error.statusCode)) {
          offlineBoarding.forget(id);
        }
      }
      rethrow;
    }
  }

  // The first pass may still be in flight when a journey changes. There is
  // no saved entry to invalidate yet, so check the request's snapshot too.
  final _issuing = <Object, wire.Reservation>{};

  // Ops can move a departure without changing the reservation version.
  bool _sameJourney(wire.Reservation seat, wire.Reservation current) =>
      seat.id == current.id &&
      seat.tripId == current.tripId &&
      seat.version == current.version &&
      seat.travelDate == current.travelDate &&
      seat.direction == current.direction &&
      seat.tripScheduledAt?.toUtc() == current.tripScheduledAt?.toUtc() &&
      SavedJourney.eligible(current);

  bool _departureChanged(DateTime? original, DateTime current) =>
      original != null && !original.isAtSameMomentAs(current);

  @override
  Future<wire.Pass> issuePass(
    String reservationId, {
    wire.Reservation? journey,
  }) async {
    final request = Object();
    if (journey != null) _issuing[request] = journey;
    try {
      final pass = await _boardingRead(
        reservationId,
        () => super.issuePass(reservationId),
      );
      if (journey != null && !_issuing.containsKey(request)) {
        throw const wire.ApiException(
          409,
          'Your journey has changed. Refresh your reservations.',
        );
      }
      offlineBoarding.removeWhere(
        (j) => j.id == reservationId && j.trip != pass.tripId,
      );
      return pass;
    } finally {
      _issuing.remove(request);
    }
  }

  @override
  Future<List<wire.Reservation>> reservations({
    required wire.Date from,
    required wire.Date to,
  }) async {
    final rows = await _boardingRead(
      null,
      () => super.reservations(from: from, to: to),
    );
    // Only a complete paginated response can authoritatively remove a journey.
    bool covered(DateTime day) =>
        !day.isBefore(from.toDateTime(utc: true)) &&
        !day.isAfter(to.toDateTime(utc: true));
    _issuing.removeWhere(
      (_, seat) =>
          covered(seat.travelDate.toDateTime(utc: true)) &&
          !rows.any((r) => _sameJourney(seat, r)),
    );
    offlineBoarding.removeWhere((j) => covered(j.day) && !rows.any(j.matches));
    return rows;
  }

  @override
  Future<wire.ReservationDetail> reservationDetail(String id) async {
    final detail = await _boardingRead(id, () => super.reservationDetail(id));
    final row = detail.reservation;
    final trip = detail.trip;
    if (row.id != id ||
        !SavedJourney.eligible(row) ||
        trip != null &&
            (trip.id != row.tripId ||
                !const {'scheduled', 'active'}.contains(trip.status.name))) {
      _issuing.removeWhere((_, seat) => seat.id == id);
      offlineBoarding.forget(id);
    } else {
      // A partial detail without a trip can lag the list used by Try Again.
      // Only a resolved trip can supersede that allocation at the same version.
      _issuing.removeWhere(
        (_, seat) =>
            seat.id == id &&
            (row.version != seat.version ||
                trip != null &&
                    (!_sameJourney(seat, row) ||
                        _departureChanged(
                          seat.tripScheduledAt,
                          trip.scheduledAt,
                        ))),
      );
      offlineBoarding.removeWhere(
        (j) =>
            j.id == id &&
            (!j.matches(row) ||
                trip != null && trip.scheduledAt.toUtc() != j.departure),
      );
    }
    return detail;
  }

  void _observeTrip(wire.Trip trip) {
    final ended =
        trip.status == wire.TripStatusEnum.completed ||
        trip.status == wire.TripStatusEnum.cancelled;
    bool changed(String? id, DateTime? departure) =>
        id == trip.id &&
        (ended || _departureChanged(departure, trip.scheduledAt));
    _issuing.removeWhere(
      (_, seat) => changed(seat.tripId, seat.tripScheduledAt),
    );
    offlineBoarding.removeWhere(
      (j) => changed(j.trip, j.departure),
      invalidate: ended,
    );
  }

  @override
  Future<wire.LiveTrip> liveTrip(String id) async {
    final live = await super.liveTrip(id);
    _observeTrip(live.trip);
    return live;
  }

  @override
  Future<wire.Trip> trip(String id) async {
    final value = await super.trip(id);
    _observeTrip(value);
    return value;
  }

  // Only share simultaneous reads, never retain a settled booking across edits.
  final _homeReads = <(int, wire.Date), Future<List<wire.Reservation>>>{};
  void invalidateHomeReservations() => _homeReads.clear();

  @override
  Future<wire.ReservationDecisionResult> decideReservation(
    wire.ReservationDecision input,
  ) async {
    final result = await super.decideReservation(input);
    final row = result.reservation;
    _issuing.removeWhere(
      (_, seat) => seat.id == row.id && !_sameJourney(seat, row),
    );
    offlineBoarding.removeWhere(
      (j) => j.id == row.id && !j.matches(row),
      invalidate: true,
    );
    invalidateHomeReservations();
    return result;
  }

  Future<List<wire.Reservation>> homeReservations(wire.Date today) {
    final generation = sessionGeneration;
    final key = (generation, today);
    return _homeReads.putIfAbsent(key, () {
      final day = today.toDateTime(utc: true);
      // The server permits 31 inclusive days. Keep yesterday for overnight rides.
      final read = reservations(
        from: day.subtract(const Duration(days: 1)).toDate(),
        to: day.add(const Duration(days: 29)).toDate(),
      );
      late final Future<List<wire.Reservation>> pending;
      pending = read.whenComplete(() {
        // An earlier request can complete after a post-confirmation refresh.
        if (identical(_homeReads[key], pending)) _homeReads.remove(key);
      });
      return pending;
    });
  }

  String? authNotice;
  wire.TrotxiException? startupError;
  wire.Bootstrap? configuration;
  Set<String> _enabledFeatures = const {};
  bool _closed = false;
  int _loadAttempt = 0;
  bool _completingRegistration = false;

  bool isFeatureEnabled(String key) =>
      !upgradeRequired.value &&
      (stage.value == CommuterStage.ready ||
          stage.value == CommuterStage.signedOut) &&
      _enabledFeatures.contains(key);

  @override
  Future<wire.PersonalPause> createPause(
    wire.Date start,
    wire.Date resume,
  ) async {
    final result = await super.createPause(start, resume);
    bool paused(DateTime day) =>
        !day.isBefore(start.toDateTime(utc: true)) &&
        day.isBefore(resume.toDateTime(utc: true));
    _issuing.removeWhere(
      (_, seat) => paused(seat.travelDate.toDateTime(utc: true)),
    );
    offlineBoarding.removeWhere((j) => paused(j.day), invalidate: true);
    invalidateHomeReservations();
    membershipRevision.value++;
    return result;
  }

  @override
  Future<wire.PersonalPause> resumePause(String id, wire.Date resume) async {
    final result = await super.resumePause(id, resume);
    invalidateHomeReservations();
    membershipRevision.value++;
    return result;
  }

  void _cleared() {
    if (_closed) return;
    _loadAttempt++;
    currentAccount = null;
    identityRevision.value++;
    stage.value = _completingRegistration
        ? CommuterStage.loading
        : CommuterStage.signedOut;
  }

  Future<void> load() async {
    final attempt = ++_loadAttempt;
    stage.value = CommuterStage.loading;
    startupError = null;
    _enabledFeatures = const {};
    try {
      final response = await client.getPublicApi().getBootstrap();
      if (_closed || attempt != _loadAttempt) return;
      final config = response.data;
      if (config == null) {
        throw const wire.ApiException(502, 'Configuration was empty.');
      }
      configuration = config;
      for (final app in config.applications) {
        if (app.app.name == metadata.app &&
            app.platform.name == metadata.platform &&
            metadata.build < app.minSupportedBuild) {
          upgradeRequired.value = true;
          return;
        }
      }
      _enabledFeatures = wire.mobileFeaturesFor(config, metadata);
      final restored = await auth.restore();
      if (_closed || attempt != _loadAttempt) return;
      currentAccount = restored;
      if (restored != null) {
        await offlineBoarding.restore(account: restored.id);
        if (_closed || attempt != _loadAttempt) return;
      }
      stage.value = restored == null
          ? CommuterStage.signedOut
          : CommuterStage.ready;
    } catch (error) {
      if (_closed || attempt != _loadAttempt) return;
      final mapped = error is DioException ? error.error : error;
      if (mapped is wire.UpgradeRequiredException) upgradeRequired.value = true;
      startupError = mapped is wire.TrotxiException
          ? mapped
          : const wire.ApiException(
              0,
              'Could not restore your session. Please retry.',
            );
      if (startupError is wire.OfflineException && !upgradeRequired.value) {
        // Read-only fallback. Never manufacture an authenticated account.
        await offlineBoarding.restore(account: null);
        if (_closed || attempt != _loadAttempt) return;
      } else if (startupError is wire.UnauthorizedException ||
          startupError is wire.ApiException &&
              const [
                401,
                403,
              ].contains((startupError as wire.ApiException).statusCode)) {
        offlineBoarding.clear();
      }
      stage.value = CommuterStage.failed;
    }
  }

  Future<void> signInGoogle(Future<String> Function() obtainIdToken) async {
    _loadAttempt++; // An older restore must not replace this sign-in's result.
    final account = await auth.signInGoogle(obtainIdToken: obtainIdToken);
    if (_closed) return;
    currentAccount = account;
    identityRevision.value++;
    stage.value = CommuterStage.ready;
  }

  Future<bool> signOut() async {
    final result = await auth.signOut();
    await offlineBoarding.settled;
    return result;
  }

  Future<void> signInEmail(String email, String password) async {
    _loadAttempt++;
    final account = await auth.signInEmail(email, password);
    if (_closed) return;
    currentAccount = account;
    identityRevision.value++;
    stage.value = CommuterStage.ready;
  }

  Future<void> signInPhonePassword(String phone, String password) async {
    _loadAttempt++;
    authNotice = null;
    final account = await auth.signInPhonePassword(phone, password);
    if (_closed) return;
    currentAccount = account;
    identityRevision.value++;
    stage.value = CommuterStage.ready;
  }

  Future<bool> finishPhoneRegistration({
    required String? phone,
    required String firstName,
    required String lastName,
    String? otherNames,
    required String email,
    required String password,
    required bool acceptedTerms,
    required String termsVersion,
  }) async {
    _loadAttempt++;
    final generation = store.generation;
    _completingRegistration = true;
    try {
      await completePhoneRegistration(
        firstName: firstName,
        lastName: lastName,
        otherNames: otherNames,
        email: email,
        password: password,
        acceptedTerms: acceptedTerms,
        termsVersion: termsVersion,
      );
    } catch (_) {
      if (!_closed &&
          stage.value == CommuterStage.loading &&
          currentAccount == null) {
        stage.value = CommuterStage.signedOut;
      }
      rethrow;
    } finally {
      _completingRegistration = false;
    }
    // The API revokes the verified signup session. Exchange the credentials
    // still in the form for a regular session without asking for them twice.
    if (_closed || store.generation != generation + 1) return false;
    if (phone != null) {
      try {
        await signInPhonePassword(phone, password);
        return !_closed && stage.value == CommuterStage.ready;
      } on Exception {
        if (_closed || store.generation != generation + 1) return false;
      }
    }
    authNotice =
        'Account created. Sign in with your phone and password. Check your email to verify your contact address.';
    identityRevision.value++;
    stage.value = CommuterStage.signedOut;
    return false;
  }

  Future<void> saveFullName(String first, String last, String? other) async {
    final account = await updateFullName(first, last, other);
    if (_closed) return;
    currentAccount = account;
    identityRevision.value++;
  }

  Future<wire.PhoneChallenge> requestPhoneCode(String phone) =>
      auth.requestPhoneCode(phone);

  /// Exchanges the code for a session without changing the app stage; call
  /// [completeSignIn] with the result. The root then shows the profile screen
  /// instead of Home while the account still has a placeholder name.
  Future<wire.Account> verifyPhone(String challengeId, String code) {
    _loadAttempt++; // An older restore must not replace this sign-in's result.
    return auth.signInPhone(challengeId, code);
  }

  void completeSignIn(wire.Account account) {
    if (_closed) return;
    currentAccount = account;
    identityRevision.value++;
    stage.value = CommuterStage.ready;
  }

  /// The API names accounts with a placeholder until the rider sets a name:
  /// "New commuter" for phone sign-up, "New user" when the name is blank.
  static bool needsName(wire.Account account) {
    final name = account.displayName.trim().toLowerCase();
    return name.isEmpty || name == 'new commuter' || name == 'new user';
  }

  @override
  Future<void> eraseAccount() async {
    final generation = sessionGeneration;
    final id = currentAccount?.id ?? (await account()).id;
    ensureSession(generation);
    Object? localFailure;
    try {
      await super.eraseAccount();
    } on wire.ApiException catch (e) {
      if (e.code != 'erasure_accepted_local_clear_failed') rethrow;
      localFailure = e;
    }
    try {
      await CommuterCheckout.clearErasedAccount(this, id);
    } catch (_) {
      const error = wire.ApiException(
        0,
        'The server accepted erasure, but this device could not remove its checkout recovery data. Contact support.',
        code: 'erasure_accepted_local_cleanup_failed',
      );
      if (!_closed &&
          currentAccount == null &&
          store.generation == generation + 1) {
        startupError = error;
        stage.value = CommuterStage.failed;
      }
      throw error;
    }
    if (localFailure != null) throw localFailure;
  }

  @override
  void dispose() {
    _closed = true;
    _loadAttempt++;
    store.onCleared = null;
    offlineBoarding.dispose();
    super.dispose();
    stage.dispose();
    identityRevision.dispose();
    membershipRevision.dispose();
    upgradeRequired.dispose();
  }
}

/// Generated operation groups used by the commuter's detailed flows. They
/// share the current session-scoped transport; this does not construct a
/// second client or token store.
extension CommuterGeneratedOperations on CommuterApi {
  wire.RiderOwnApi getRiderOwnApi() => client.getRiderOwnApi();
  wire.PublicApi getPublicApi() => client.getPublicApi();
}
