import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:uuid/uuid.dart';

import 'scoped_token_store.dart';
import 'trotxi_client.dart';

class NotificationPreferencesSnapshot {
  const NotificationPreferencesSnapshot(this.preferences, this.editToken);
  final NotificationPreferences preferences;
  final String editToken;
}

/// Commuter data over the generated replacement contract. All reads are
/// session-bound; an old screen cannot consume a new rider's response or send
/// a queued command with that rider's bearer. Native sign-in lives separately
/// in CommuterSessionClient. Neither boundary imports legacy credentials.
class CommuterDataClient {
  CommuterDataClient({
    required this.client,
    required this.store,
    required this.metadata,
    this.onUpgradeRequired,
  }) {
    metadata.validate();
    final scope = SessionScope(
        baseUrl: client.dio.options.baseUrl,
        app: metadata.app,
        realm: store.scope.realm);
    if (metadata.app != 'commuter' ||
        scope.storageKey != store.scope.storageKey) {
      throw ArgumentError('Commuter data client and storage scopes differ');
    }
    _admission = InterceptorsWrapper(onRequest: (request, handler) {
      final generation = request.extra[_generationKey];
      // Auth has finished reading secure storage before this interceptor.
      if (generation != null && (_disposed || generation != store.generation)) {
        return handler.reject(DioException(
            requestOptions: request, error: const UnauthorizedException()));
      }
      handler.next(request);
    }, onError: (error, handler) {
      if (!_disposed &&
          (error.response?.statusCode == 426 ||
              error.error is UpgradeRequiredException)) {
        onUpgradeRequired?.call();
      }
      handler.next(error);
    });
    final index =
        client.dio.interceptors.indexWhere((i) => i is ErrorInterceptor);
    client.dio.interceptors
        .insert(index < 0 ? client.dio.interceptors.length : index, _admission);
  }

  final TrotxiApiClient client;
  final ScopedTokenStore store;
  final ClientMetadata metadata;
  final void Function()? onUpgradeRequired;
  late final Interceptor _admission;
  static const _generationKey = 'commuter.sessionGeneration';
  final _pending = <String, String>{};
  final _geometries = <String, Geometry>{};
  final _geometryReads = <String, Future<Geometry>>{};
  int? _generation;
  bool _disposed = false;
  int _activeReads = 0;

  int get sessionGeneration {
    if (_disposed) throw StateError('Commuter data client is disposed');
    if (_generation != store.generation) {
      _pending.clear();
      _geometries.clear();
      _geometryReads.clear();
      _generation = store.generation;
    }
    return store.generation;
  }

  void ensureSession(int generation) {
    if (_disposed || generation != store.generation) {
      throw const UnauthorizedException();
    }
  }

  void dispose() {
    _disposed = true;
    _pending.clear();
    _geometries.clear();
    _geometryReads.clear();
    if (_activeReads == 0) client.dio.interceptors.remove(_admission);
    // A queued request must still pass admission after disposal. Keep that
    // guard installed until all requests started by this boundary settle.
    // The transport is shared with sign-in/logout. Do not close its adapter.
  }

  Object _failure(DioException error) {
    if (error.error is TrotxiException) return error.error!;
    // In particular, serializer failures are NOT a connectivity failure.
    return const ApiException(502, 'The server returned an invalid response.');
  }

  Future<T> _read<T>(
      Future<Response<T>> Function(Map<String, dynamic> extra) send) async {
    final generation = sessionGeneration;
    final T? data;
    _activeReads++;
    try {
      data = (await send({_generationKey: generation})).data;
    } on DioException catch (error) {
      ensureSession(generation);
      throw _failure(error);
    } finally {
      _activeReads--;
      if (_disposed && _activeReads == 0) {
        client.dio.interceptors.remove(_admission);
      }
    }
    ensureSession(generation);
    if (data == null) {
      throw const ApiException(502, 'The server returned an empty response.');
    }
    return data;
  }

  /// Same in-flight intent keeps its UUID after uncertain delivery (including
  /// malformed success responses). Success or definitive refusal releases it.
  /// This is not a durable offline queue: after restart, reload server state.
  Future<T> _command<T>(String operation, Object? input,
      Future<Response<T>> Function(String key, Map<String, dynamic> extra) send,
      {void Function(T)? validate}) async {
    final generation = sessionGeneration;
    final intent = jsonEncode([operation, input]);
    final key = _pending.putIfAbsent(intent, () => const Uuid().v4());
    final T data;
    try {
      data = await _read((extra) => send(key, extra));
      ensureSession(generation);
      validate?.call(data);
      if (_pending[intent] == key) _pending.remove(intent);
    } on DioException catch (error) {
      // _read unwraps transport failures, so normally the typed branch below
      // handles them. Keep this path for a synchronous generated-call failure.
      ensureSession(generation);
      throw _failure(error);
    } on ApiException catch (error) {
      ensureSession(generation);
      if (error.statusCode >= 400 &&
          error.statusCode < 500 &&
          error.statusCode != 429 &&
          _pending[intent] == key) {
        _pending.remove(intent);
      }
      rethrow;
    }
    return data;
  }

  Future<List<T>> _pages<P, T>(
    Future<Response<P>> Function(String? cursor, Map<String, dynamic> extra)
        send,
    Iterable<T> Function(P page) rows,
    String? Function(P page) next,
  ) async {
    final generation = sessionGeneration;
    final result = <T>[];
    final seen = <String>{};
    String? cursor;
    do {
      ensureSession(generation);
      final page = await _read((extra) => send(cursor, extra));
      ensureSession(generation);
      result.addAll(rows(page));
      cursor = next(page);
      if (cursor != null && !seen.add(cursor)) {
        throw const ApiException(502, 'The server repeated a page cursor.');
      }
    } while (cursor != null);
    return List.unmodifiable(result);
  }

  Future<Account> account() async =>
      (await _read((extra) => client.getSelfApi().getAccount(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<Account> updateAccount(String displayName) async => (await _command(
          'updateAccount',
          displayName,
          (key, extra) => client.getSelfApi().updateAccount(
              idempotencyKey: key,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              profileUpdate: ProfileUpdate((b) => b.displayName = displayName),
              extra: extra)))
      .data;

  Future<Account> updateFullName(
          String firstName, String lastName, String? otherNames) async =>
      (await _command(
              'updateAccount',
              [firstName, lastName, otherNames],
              (key, extra) => client.getSelfApi().updateAccount(
                  idempotencyKey: key,
                  xTrotxiClient: metadata.app,
                  xTrotxiBuild: metadata.build,
                  profileUpdate: ProfileUpdate((b) => b
                    ..firstName = firstName
                    ..lastName = lastName
                    ..otherNames = otherNames),
                  extra: extra)))
          .data;

  Future<EmailAccessStatus> emailAccess() async =>
      (await _read((extra) => client.getSelfApi().getEmailAccess(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<void> completePhoneRegistration({
    required String firstName,
    required String lastName,
    String? otherNames,
    required String email,
    required String password,
    required bool acceptedTerms,
    required String termsVersion,
  }) async {
    final generation = sessionGeneration;
    try {
      await client.getSelfApi().completePhoneRegistration(
        xTrotxiClient: metadata.app,
        xTrotxiBuild: metadata.build,
        phoneRegistration: PhoneRegistration((b) => b
          ..firstName = firstName
          ..lastName = lastName
          ..otherNames = otherNames
          ..email = email
          ..password = password
          ..acceptedTerms = acceptedTerms
          ..termsVersion = termsVersion),
        extra: {_generationKey: generation},
      );
      ensureSession(generation);
      await store.clearTokensIfGenerationMatches(generation);
    } on DioException catch (error) {
      ensureSession(generation);
      throw _failure(error);
    }
  }

  Future<String> resendContactEmail() async =>
      (await _read((extra) => client.getSelfApi().resendContactEmail(
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                extra: extra,
              )))
          .data
          .message;

  Future<String> startEmailLink(String email) async =>
      (await _read((extra) => client.getSelfApi().startEmailLink(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              emailAddress: EmailAddress((b) => b.email = email),
              extra: extra)))
          .data
          .message;

  Future<void> finishEmailLink(String token, String password) async {
    final generation = sessionGeneration;
    try {
      await client.getSelfApi().finishEmailLink(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          emailAccessComplete: EmailAccessComplete((b) => b
            ..token = token
            ..password = password),
          extra: {_generationKey: generation});
      ensureSession(generation);
      await store.clearTokensIfGenerationMatches(generation);
    } on DioException catch (e) {
      ensureSession(generation);
      throw _failure(e);
    }
  }

  Future<void> changePassword(String currentPassword, String password) async {
    final generation = sessionGeneration;
    try {
      await client.getSelfApi().changePassword(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          passwordChange: PasswordChange((b) => b
            ..currentPassword = currentPassword
            ..password = password),
          extra: {_generationKey: generation});
      ensureSession(generation);
      await store.clearTokensIfGenerationMatches(generation);
    } on DioException catch (e) {
      ensureSession(generation);
      throw _failure(e);
    }
  }

  /// The rider's own photo, as a signed URL that expires.
  ///
  /// The server hands back a short-lived link rather than the object itself, so
  /// a cached one stops working. Read [Avatar.expiresAt] and fetch again rather
  /// than holding the URL: the boarding screen a driver looks at shows this
  /// picture, and a dead link there reads as a rider with no photo.
  Future<Avatar> avatar() async =>
      (await _read((extra) => client.getSelfApi().getAvatar(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra)))
          .data;

  /// Replace the rider's photo.
  ///
  /// [contentType] must be `image/jpeg`, `image/png` or `image/webp` and must
  /// describe the bytes: the server reads the file's own header rather than
  /// trusting the declaration, and refuses a mismatch with 415. Oversize files
  /// come back as 413. Both are the caller's to show.
  ///
  /// The idempotency key is derived from the bytes, so tapping upload twice on
  /// one picture is one upload, while choosing a different picture is a new
  /// one. That matters on a bad connection, which is the case this is for.
  Future<Avatar> uploadAvatar(
    Uint8List bytes, {
    required String contentType,
    String filename = 'avatar',
  }) async =>
      (await _command(
        'uploadAvatar',
        sha256.convert(bytes).toString(),
        (key, extra) => client.getSelfApi().uploadAvatar(
              idempotencyKey: key,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              file: MultipartFile.fromBytes(
                bytes,
                filename: filename,
                contentType: DioMediaType.parse(contentType),
              ),
              extra: extra,
            ),
      ))
          .data;

  /// Remove the rider's current photo without disturbing the account or its
  /// session. A retry after an uncertain response uses the same command key.
  Future<void> deleteAvatar() async {
    await _command(
      'deleteAvatar',
      null,
      (key, extra) => _ack(client.getSelfApi().deleteAvatar(
            idempotencyKey: key,
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            xTrotxiPlatform: metadata.platform,
            extra: extra,
          )),
    );
  }

  Future<List<Session>> sessions() => _pages(
      (cursor, extra) => client.getSelfApi().listSessions(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          limit: 200,
          cursor: cursor,
          extra: extra),
      (page) => page.data,
      (page) => page.page.nextCursor);

  Future<Response<bool>> _ack(Future<Response<void>> request) async {
    final response = await request;
    if (response.statusCode != 204) {
      throw const ApiException(
          502, 'The server did not acknowledge the request.');
    }
    return Response(
        requestOptions: response.requestOptions, statusCode: 204, data: true);
  }

  Future<void> revokeSession(Session session) async {
    final generation = sessionGeneration;
    await _command(
        'revokeSession',
        session.id,
        (key, extra) => _ack(client.getSelfApi().revokeSession(
            id: session.id,
            idempotencyKey: key,
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            extra: extra)));
    if (session.current)
      await _clearAcknowledgedSession(generation, 'revocation');
  }

  /// 204 acknowledges account erasure and queued external cleanup. It does
  /// not prove that every private object/backup has already been removed.
  Future<void> eraseAccount() async {
    final generation = sessionGeneration;
    await _command(
        'eraseAccount',
        null,
        (key, extra) => _ack(client.getSelfApi().eraseAccount(
            idempotencyKey: key,
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            extra: extra)));
    await _clearAcknowledgedSession(generation, 'erasure');
  }

  Future<void> _clearAcknowledgedSession(
      int generation, String operation) async {
    try {
      await store.clearTokensIfGenerationMatches(generation);
    } catch (_) {
      // The server already accepted the command. Do not describe an OS
      // keystore failure as a failed erasure/revocation or undo that fact.
      throw ApiException(0,
          'The server accepted $operation, but this device could not clear its session. Please sign out again.',
          code: '${operation}_accepted_local_clear_failed');
    }
  }

  Future<Membership> membership() async =>
      (await _read((extra) => client.getRiderOwnApi().getMembership(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<PersonalPause?> personalPause() async {
    final value =
        (await _read((extra) => client.getRiderOwnApi().getPersonalPause(
                  xTrotxiClient: metadata.app,
                  xTrotxiBuild: metadata.build,
                  xTrotxiPlatform: metadata.platform,
                  extra: extra,
                )))
            .data;
    // OpenAPI generates the nullable response as a separate model.
    return value == null
        ? null
        : PersonalPause((b) => b
          ..id = value.id
          ..startDate = value.startDate
          ..resumeDate = value.resumeDate
          ..status = PersonalPauseStatusEnum.valueOf(value.status.name)
          ..projectedEndsAt = value.projectedEndsAt
          ..extensionApplied = value.extensionApplied);
  }

  Future<PersonalPausePreview> previewPause(Date start, Date resume) async =>
      (await _read((extra) => client.getRiderOwnApi().previewPersonalPause(
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                personalPauseInput: PersonalPauseInput((b) => b
                  ..startDate = start
                  ..resumeDate = resume),
                extra: extra,
              )))
          .data;

  Future<PersonalPause> createPause(Date start, Date resume) async =>
      (await _command(
        'createPersonalPause',
        [start.toString(), resume.toString()],
        (key, extra) => client.getRiderOwnApi().createPersonalPause(
              idempotencyKey: key,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              personalPauseInput: PersonalPauseInput((b) => b
                ..startDate = start
                ..resumeDate = resume),
              extra: extra,
            ),
      ))
          .data;

  Future<PersonalPause> resumePause(String id, Date resume) async =>
      (await _command(
        'resumePersonalPause',
        [id, resume.toString()],
        (key, extra) => client.getRiderOwnApi().resumePersonalPause(
              id: id,
              idempotencyKey: key,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              personalResumeInput:
                  PersonalResumeInput((b) => b..resumeDate = resume),
              extra: extra,
            ),
      ))
          .data;

  Future<CreditEntryPage> creditHistory({String? cursor}) => _read(
        (extra) => client.getRiderOwnApi().listCreditEntries(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              cursor: cursor,
              limit: 25,
              extra: extra,
            ),
      );

  Future<AutoRenewal> autoRenewal() async =>
      (await _read((extra) => client.getRiderOwnApi().getAutoRenewal(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra)))
          .data;

  Future<AutoRenewal> setAutoRenewal(bool enabled) async =>
      (await _read((extra) => client.getRiderOwnApi().setAutoRenewal(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              autoRenewalInput: AutoRenewalInput((b) => b..enabled = enabled),
              extra: extra)))
          .data;

  Future<void> removeAutoRenewalCard() async {
    await _read((extra) => _ack(client.getRiderOwnApi().removeAutoRenewalCard(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          xTrotxiPlatform: metadata.platform,
          extra: extra,
        )));
  }

  Future<void> registerPushDevice(String token) async {
    await _command(
      'registerDevice',
      [metadata.platform, token],
      (key, extra) => client.getSelfApi().registerDevice(
            idempotencyKey: key,
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            xTrotxiPlatform: metadata.platform,
            deviceInput: DeviceInput((b) => b
              ..token = token
              ..platform = metadata.platform == 'ios'
                  ? DeviceInputPlatformEnum.ios
                  : DeviceInputPlatformEnum.android),
            extra: extra,
          ),
    );
  }

  /// Load one bounded page; the screen requests the next cursor on demand.
  Future<TripShare?> reservationSharing(String id) async {
    final value =
        (await _read((extra) => client.getRiderOwnApi().getReservationSharing(
                  id: id,
                  xTrotxiClient: metadata.app,
                  xTrotxiBuild: metadata.build,
                  xTrotxiPlatform: metadata.platform,
                  extra: extra,
                )))
            .data
            .share;
    if (value == null) return null;
    return TripShare((b) => b
      ..id = value.id
      ..reservationId = value.reservationId
      ..shareUrl = value.shareUrl
      ..editToken = value.editToken
      ..state = TripShareStateEnum.valueOf(value.state.name)
      ..expiresAt = value.expiresAt
      ..revokedAt = value.revokedAt
      ..requests.replace(value.requests)
      ..createdAt = value.createdAt
      ..updatedAt = value.updatedAt
      ..version = value.version);
  }

  Future<TripShare> createTripShare(String id) async => (await _read(
        (extra) => client.getRiderOwnApi().createTripShare(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data;

  Future<TripShare> revokeTripShare(TripShare share) async => (await _read(
        (extra) => client.getRiderOwnApi().revokeTripShare(
              id: share.id,
              ifMatch: share.editToken,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data;

  Future<TripShareAccess> decideTripShareAccess(
    TripShareAccess access,
    TripShareDecisionDecisionEnum decision,
  ) async =>
      (await _read(
        (extra) => client.getRiderOwnApi().decideTripShareAccess(
              id: access.id,
              ifMatch: access.editToken,
              tripShareDecision:
                  TripShareDecision((b) => b..decision = decision),
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data;

  Future<SharedTrip> sharedTrip(String id) async => (await _read(
        (extra) => client.getRiderOwnApi().getSharedTrip(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data;

  Future<SharedTrip> withdrawSharedTrip(String id) async => (await _read(
        (extra) => client.getRiderOwnApi().withdrawSharedTrip(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data;

  Future<DriverContact> driverContact(String id) async => (await _read(
        (extra) => client.getRiderOwnApi().getReservationDriverContact(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data;

  Future<int> notificationUnreadCount() async => (await _read(
        (extra) => client.getRiderOwnApi().getNotificationUnreadCount(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              extra: extra,
            ),
      ))
          .data
          .unreadCount;

  Future<RiderNotificationPage> notificationPage({
    String? cursor,
    bool unreadOnly = false,
  }) async =>
      await _read((extra) => client.getRiderOwnApi().listNotifications(
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            xTrotxiPlatform: metadata.platform,
            cursor: cursor,
            limit: 30,
            unreadOnly: unreadOnly,
            includeSharing: true,
            extra: extra,
          ));

  Future<RiderNotification> markNotificationRead(String id) async =>
      (await _read((extra) => client.getRiderOwnApi().markNotificationRead(
                id: id,
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                extra: extra,
              )))
          .data;

  Future<int> markAllNotificationsRead() async =>
      (await _read((extra) => client.getRiderOwnApi().markAllNotificationsRead(
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                extra: extra,
              )))
          .data
          .readCount;

  Future<VerificationStatus> verificationStatus() async =>
      (await _read((extra) => client.getRiderOwnApi().getVerification(
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                extra: extra,
              )))
          .data;

  Future<PhoneChallenge> startPhoneVerification(String phone) async =>
      (await _read((extra) => client.getRiderOwnApi().startPhoneVerification(
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                phoneVerificationStart:
                    PhoneVerificationStart((b) => b..phone = phone),
                extra: extra,
              )))
          .data;

  Future<PhoneVerificationResult> confirmPhoneVerification(
          String challengeId, String code) async =>
      (await _read((extra) => client.getRiderOwnApi().confirmPhoneVerification(
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                phoneVerificationConfirm: PhoneVerificationConfirm((b) => b
                  ..challengeId = challengeId
                  ..code = code),
                extra: extra,
              )))
          .data;

  Future<List<RouteInterest>> routeInterests() => _pages(
      (cursor, extra) => client.getRiderOwnApi().listMyRouteInterests(
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            xTrotxiPlatform: metadata.platform,
            cursor: cursor,
            extra: extra,
          ),
      (page) => page.data,
      (page) => page.page.nextCursor);

  Future<RouteInterest> requestNewRoute(RouteInterestInput selection) async =>
      (await _command(
              'requestNewRoute',
              selection.toString(),
              (key, extra) => client.getRiderOwnApi().requestNewRoute(
                    idempotencyKey: key,
                    xTrotxiClient: metadata.app,
                    xTrotxiBuild: metadata.build,
                    xTrotxiPlatform: metadata.platform,
                    routeInterestInput: selection,
                    extra: extra,
                  )))
          .data;

  Future<RouteInterest> withdrawRouteInterest(String id) async =>
      (await _command(
              'withdrawRouteInterest',
              id,
              (key, extra) => client.getRiderOwnApi().withdrawRouteInterest(
                    id: id,
                    xTrotxiClient: metadata.app,
                    xTrotxiBuild: metadata.build,
                    xTrotxiPlatform: metadata.platform,
                    extra: extra,
                  )))
          .data;

  Future<List<StandbyApplication>> standbyApplications() => _pages(
      (cursor, extra) => client.getRiderOwnApi().listMyStandby(
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            xTrotxiPlatform: metadata.platform,
            cursor: cursor,
            extra: extra,
          ),
      (page) => page.data,
      (page) => page.page.nextCursor);

  Future<StandbyApplication> joinStandby(StandbyJoinInput selection) async =>
      (await _command(
              'joinStandby',
              selection.toString(),
              (key, extra) => client.getRiderOwnApi().joinStandby(
                    idempotencyKey: key,
                    xTrotxiClient: metadata.app,
                    xTrotxiBuild: metadata.build,
                    xTrotxiPlatform: metadata.platform,
                    standbyJoinInput: selection,
                    extra: extra,
                  )))
          .data;

  Future<StandbyApplication> withdrawStandby(String id) async =>
      (await _command(
              'withdrawStandby',
              id,
              (key, extra) => client.getRiderOwnApi().withdrawStandby(
                    id: id,
                    xTrotxiClient: metadata.app,
                    xTrotxiBuild: metadata.build,
                    xTrotxiPlatform: metadata.platform,
                    extra: extra,
                  )))
          .data;

  /// CommuterCheckout persists the key before acceptance. A successful
  /// response may still need the same key to recover a missing payment link.
  Future<Purchase> acceptStandbyOffer(String id, {required String key}) async =>
      (await _read((extra) => client.getRiderOwnApi().acceptStandbyOffer(
                id: id,
                idempotencyKey: key,
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                extra: extra,
              )))
          .data;

  Future<NotificationPreferencesSnapshot> notificationPreferences() async {
    String? editToken;
    final response = await _read((extra) async {
      final result = await client.getRiderOwnApi().getNotificationPreferences(
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            xTrotxiPlatform: metadata.platform,
            extra: extra,
          );
      editToken = result.headers.value('etag');
      return result;
    });
    if (editToken == null) {
      throw const ApiException(502, 'Notification settings had no edit token.');
    }
    return NotificationPreferencesSnapshot(response.data, editToken!);
  }

  Future<NotificationPreferencesSnapshot> updateNotificationPreferences(
    NotificationPreferencesInput input,
    String editToken,
  ) async {
    String? nextToken;
    final response = await _read((extra) async {
      final result =
          await client.getRiderOwnApi().updateNotificationPreferences(
                ifMatch: editToken,
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                notificationPreferencesInput: input,
                extra: extra,
              );
      nextToken = result.headers.value('etag');
      return result;
    });
    if (nextToken == null) {
      throw const ApiException(502, 'Notification settings had no edit token.');
    }
    return NotificationPreferencesSnapshot(response.data, nextToken!);
  }

  /// Date bounds are mandatory. The backend's default window is not the
  /// app's "today", and the phone's timezone must not select a direction.
  Future<List<Reservation>> reservations(
          {required Date from, required Date to}) =>
      _pages(
          (cursor, extra) => client.getRiderOwnApi().listReservations(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              fromDate: from,
              toDate: to,
              limit: 200,
              cursor: cursor,
              extra: extra),
          (page) => page.data,
          (page) => page.page.nextCursor);

  /// Rider-scoped reservation detail, including its scheduled trip and stops.
  Future<ReservationDetail> reservationDetail(String id) async =>
      (await _read((extra) => client.getRiderOwnApi().getReservation(
                id: id,
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                xTrotxiPlatform: metadata.platform,
                extra: extra,
              )))
          .data;

  /// One private rating for this rider's boarded, completed reservation.
  /// _command preserves the request key across an uncertain network result.
  Future<RideRating> rateReservation(String id, int stars) async =>
      (await _command(
        'rateReservation',
        {'id': id, 'stars': stars},
        (key, extra) => client.getRiderOwnApi().rateReservation(
              id: id,
              idempotencyKey: key,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              xTrotxiPlatform: metadata.platform,
              rideRatingInput: RideRatingInput((b) => b.stars = stars),
              extra: extra,
            ),
      ))
          .data;

  Future<List<CommuteRequest>> commuteRequests(
          {CommuteRequestStatusEnum? status}) =>
      _pages(
          (cursor, extra) => client.getRiderOwnApi().listCommuteRequests(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              status: status?.name,
              limit: 200,
              cursor: cursor,
              extra: extra),
          (page) => page.data,
          (page) => page.page.nextCursor);

  /// Both omitted means all purchase history, including unresolved attempts
  /// older than a display window. The purchase service has no default cutoff.
  Future<List<Purchase>> purchases({Date? from, Date? to}) => _pages(
      (cursor, extra) => client.getRiderOwnApi().listPurchases(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          fromDate: from,
          toDate: to,
          limit: 200,
          cursor: cursor,
          extra: extra),
      (page) => page.data,
      (page) => page.page.nextCursor);

  /// The newest purchases, one page only. For lists a rider scans, where
  /// [purchases] with no dates would page through their whole history.
  Future<List<Purchase>> recentPurchases({int limit = 20}) async {
    final page = await _read((extra) => client.getRiderOwnApi().listPurchases(
        xTrotxiClient: metadata.app,
        xTrotxiBuild: metadata.build,
        limit: limit,
        extra: extra));
    return List.unmodifiable(page.data);
  }

  /// The caller must persist this key BEFORE sending; never auto-generate a
  /// new key when the result is uncertain or a provider URL is not yet ready.
  Future<Purchase> createPurchase(PurchaseInput input,
          {required String key}) async =>
      (await _read((extra) => client.getRiderOwnApi().createPurchase(
                idempotencyKey: key,
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                purchaseInput: input,
                extra: extra,
              )))
          .data;

  Future<Purchase> purchase(String id) async =>
      (await _read((extra) => client.getRiderOwnApi().getPurchase(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<Purchase> verifyPurchasePayment(String id) async => (await _read(
        (extra) => client.getRiderOwnApi().verifyPurchasePayment(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra,
            ),
      ))
          .data;

  Future<List<Route>> routes() => _pages(
      (cursor, extra) => client.getPublicApi().listRoutes(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          limit: 200,
          cursor: cursor,
          extra: extra),
      (page) => page.data,
      (page) => page.page.nextCursor);

  /// Every current route with its open departures, in one read per page.
  Future<List<RouteCatalogEntry>> routeCatalog() => _pages(
      (cursor, extra) => client.getPublicApi().listRouteCatalog(
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          limit: 100,
          cursor: cursor,
          extra: extra),
      (page) => page.data,
      (page) => page.page.nextCursor);

  Future<List<Schedule>> schedules(String routeId) => _pages(
      (cursor, extra) => client.getPublicApi().listRouteSchedules(
          id: routeId,
          xTrotxiClient: metadata.app,
          xTrotxiBuild: metadata.build,
          limit: 200,
          cursor: cursor,
          extra: extra),
      (page) => page.data,
      (page) => page.page.nextCursor);

  Future<Pattern> pattern(String id) async =>
      (await _read((extra) => client.getPublicApi().getPattern(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<PatternVersion> patternVersion(
          String patternId, String versionId) async =>
      (await _read((extra) => client.getPublicApi().getPatternVersion(
              id: patternId,
              versionId: versionId,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<List<Trip>> trips(
          {required Date from, required Date to, String? routeId}) =>
      _pages(
          (cursor, extra) => client.getSignedInCatalogApi().listTrips(
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              fromDate: from,
              toDate: to,
              routeId: routeId,
              limit: 200,
              cursor: cursor,
              extra: extra),
          (page) => page.data,
          (page) => page.page.nextCursor);

  Future<Route> route(String id) async =>
      (await _read((extra) => client.getPublicApi().getRoute(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<Geometry> geometry(String id) async {
    final generation = sessionGeneration;
    final cached = _geometries[id];
    if (cached != null) return cached;
    final existing = _geometryReads[id];
    if (existing != null) return existing;
    final pending = _loadGeometry(id, generation);
    _geometryReads[id] = pending;
    try {
      return await pending;
    } finally {
      if (identical(_geometryReads[id], pending)) _geometryReads.remove(id);
    }
  }

  Future<Geometry> _loadGeometry(String id, int generation) async {
    final result = (await _read((extra) => client.getPublicApi().getGeometry(
            id: id,
            xTrotxiClient: metadata.app,
            xTrotxiBuild: metadata.build,
            extra: extra)))
        .data;
    ensureSession(generation);
    if (result.id != id)
      throw const ApiException(502, 'Geometry identity mismatch.');
    if (_geometries.length >= 64) _geometries.remove(_geometries.keys.first);
    _geometries[id] = result;
    return result;
  }

  /// Never substitute a cached location for a fresh authorization decision.
  Future<LiveTrip> liveTrip(String id) async =>
      (await _read((extra) => client.getLiveEligibleApi().getLiveTrip(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<Trip> trip(String id) async =>
      (await _read((extra) => client.getSignedInCatalogApi().getTrip(
              id: id,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
          .data;

  Future<CommuteRequest> submitCommute(CommuteRequestInput input) async =>
      (await _command(
              'createCommuteRequest',
              client.serializers
                  .serializeWith(CommuteRequestInput.serializer, input),
              (key, extra) => client.getRiderOwnApi().createCommuteRequest(
                  idempotencyKey: key,
                  xTrotxiClient: metadata.app,
                  xTrotxiBuild: metadata.build,
                  commuteRequestInput: input,
                  extra: extra)))
          .data;

  Future<CommuteRequest> withdrawCommute(String id) async => (await _command(
          'withdrawCommuteRequest',
          id,
          (key, extra) => client.getRiderOwnApi().withdrawCommuteRequest(
              id: id,
              idempotencyKey: key,
              xTrotxiClient: metadata.app,
              xTrotxiBuild: metadata.build,
              extra: extra)))
      .data;

  Future<ReservationDecisionResult> decideReservation(
          ReservationDecision input) async =>
      (await _command(
              'decideReservation',
              client.serializers
                  .serializeWith(ReservationDecision.serializer, input),
              (key, extra) => client.getRiderOwnApi().decideReservation(
                  idempotencyKey: key,
                  xTrotxiClient: metadata.app,
                  xTrotxiBuild: metadata.build,
                  reservationDecision: input,
                  extra: extra)))
          .data;

  /// Pass identity is the reservation, never the user or just the trip.
  Future<Pass> issuePass(String reservationId) async {
    final pass = (await _command(
            'issuePass',
            reservationId,
            (key, extra) => client.getRiderOwnApi().issuePass(
                id: reservationId,
                idempotencyKey: key,
                xTrotxiClient: metadata.app,
                xTrotxiBuild: metadata.build,
                extra: extra), validate: (response) {
      if (response.data.reservationId != reservationId) {
        throw const ApiException(
            502, 'The server returned a pass for a different reservation.');
      }
    }))
        .data;
    return pass;
  }
}
