import 'dart:convert';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:trotxi_api_client/trotxi_api_client.dart';
export 'package:trotxi_api_client/trotxi_api_client.dart';
// A request body for a discriminated union (the work requests in #232) is
// generated as a OneOf, so building one needs this type. Exported here so an
// app never imports the generated client's own dependencies directly.
export 'package:one_of/one_of.dart' show OneOf, OneOf2;

class TrotxiException implements Exception {
  final String message;
  const TrotxiException(this.message);
}

class UnauthorizedException extends TrotxiException {
  const UnauthorizedException()
      : super('Session expired. Please log in again.');
}

class RateLimitException extends TrotxiException {
  final Duration retryAfter;
  const RateLimitException(this.retryAfter)
      : super('Too many requests. Please try again shortly.');
}

/// Too many wrong PINs on a driver credential (HTTP 423). Distinct from a
/// rate limit: the lock is on the credential, not the caller, so waiting on a
/// different handset does not help and the driver needs operations.
class CredentialLockedException extends TrotxiException {
  final Duration retryAfter;
  const CredentialLockedException(this.retryAfter)
      : super('Too many incorrect PINs. Try again later or call operations.');
}

/// Operations has suspended this account (HTTP 403 on sign-in). Nothing the
/// driver can do from the app, so the UI has to say so rather than offering a
/// retry that will never work.
class AccountSuspendedException extends TrotxiException {
  const AccountSuspendedException()
      : super('This driver account is suspended. Contact operations.');
}

/// Wrong credentials on a sign-in attempt (HTTP 401 on an /auth/ route).
/// Separate from [UnauthorizedException], which means a session that HAD been
/// valid has expired: telling a driver "please log in again" while they are
/// staring at the log-in screen is the wrong sentence.
class InvalidCredentialsException extends TrotxiException {
  const InvalidCredentialsException([
    String message = 'Check your details and try again.',
  ]) : super(message);
}

/// The server will not serve this build (HTTP 426). Per app and platform, so a
/// commuter release being too old says nothing about the driver app. Nothing
/// the rider can do in the app except update it.
class UpgradeRequiredException extends TrotxiException {
  const UpgradeRequiredException()
      : super('Please update the app to continue.');
}

class OfflineException extends TrotxiException {
  const OfflineException([String message = 'No internet connection.'])
      : super(message);
}

class ApiException extends TrotxiException {
  final int statusCode;

  /// Stable backend reason, so callers need not branch on translated prose.
  final String? code;
  const ApiException(this.statusCode, String message, {this.code})
      : super(message);
}

/// Interface for app-level storage of JWT tokens
/// Which application is calling, and which build of it.
///
/// The replacement contract validates this before it authorizes anything, so a
/// request without it is refused whoever sent it. It is transport, not an
/// argument every call site should have to remember.
class ClientMetadata {
  const ClientMetadata({required this.app, required this.build, this.platform})
      : assert(build > 0, 'A build number is a positive integer'),
        assert(
          app == 'ops' || app == 'worker' || platform != null,
          'commuter and driver builds ship on a platform and must say which',
        );

  /// `commuter`, `driver`, `ops` or `worker`.
  final String app;

  /// The build number of this release, which the server compares to its floor.
  final int build;

  /// `ios` or `android`. Absent for `ops` and `worker`, which have no store build.
  final String? platform;

  /// Runs in release builds too; constructor assertions are not a wire guard.
  void validate() {
    if (!const ['commuter', 'driver', 'ops', 'worker'].contains(app) ||
        build < 1 ||
        build > 999999999 ||
        ((app == 'ops' || app == 'worker')
            ? platform != null
            : !const ['ios', 'android'].contains(platform))) {
      throw ArgumentError('Invalid replacement client metadata');
    }
  }
}

/// Selects the features the server has made available for this installed build.
/// Each app opts in with an explicit check around code included in the release.
Set<String> mobileFeaturesFor(Bootstrap config, ClientMetadata client) {
  for (final app in config.applications) {
    if (app.app.name == client.app &&
        app.platform.name == client.platform &&
        client.build >= app.minSupportedBuild) {
      return Set.unmodifiable(
        app.featureRollouts
                ?.where((rollout) => client.build >= rollout.minimumBuild)
                .map((rollout) => rollout.key) ??
            const <String>[],
      );
    }
  }
  return const {};
}

/// Puts the metadata on every request. The server reads it before it reads the
/// token, so this has to run whether or not the caller is signed in.
class MetadataInterceptor extends Interceptor {
  MetadataInterceptor(this._metadata) {
    _metadata.validate();
  }
  final ClientMetadata _metadata;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    // A request cannot accidentally retain headers from another app/platform.
    // Rebuild rather than remove/reinsert entries in Dio's custom equality
    // map: that sequence throws in the current Linux/Dart CI runtime.
    // Generated calls already supply these headers, so this is a real path.
    const owned = {'x-trotxi-client', 'x-trotxi-build', 'x-trotxi-platform'};
    options.headers = <String, dynamic>{
      for (final entry in options.headers.entries)
        if (!owned.contains(entry.key.toLowerCase())) entry.key: entry.value,
      'x-trotxi-client': _metadata.app,
      'x-trotxi-build': '${_metadata.build}',
      if (_metadata.platform != null) 'x-trotxi-platform': _metadata.platform,
    };
    handler.next(options);
  }
}

abstract class TokenStore {
  Future<String?> getAccessToken();
  Future<String?> getRefreshToken();
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
  });
  Future<void> clearTokens();
}

/// Cooldowns and reads belong to a login, not merely a transport instance.
abstract class SessionGenerationStore {
  int get generation;
}

/// Replacement app stores implement compare-and-write inside their storage
/// queue. A separate read then write can otherwise clobber a newer login that
/// arrives while the secure-storage read is completing.
abstract class ConditionalTokenStore implements TokenStore {
  Future<bool> saveTokensIfRefreshMatches({
    required String expectedRefreshToken,
    required String accessToken,
    required String refreshToken,
  });
  Future<bool> clearTokensIfRefreshMatches(String expectedRefreshToken);
}

/// 1. AuthInterceptor: Handles Bearer injection & Automatic 401 Token Refresh
class AuthInterceptor extends Interceptor {
  final Dio _dio;
  final TokenStore _tokenStore;
  final ClientMetadata _metadata;
  static const _retried = 'trotxi.auth.retried';
  static const _singleAttemptTimeout = Duration(seconds: 10);
  static final _passPath = RegExp(r'^/v1/me/reservations/[^/]+/pass$');
  static bool _issuesPass(RequestOptions request) =>
      request.method == 'POST' && _passPath.hasMatch(request.uri.path);

  /// The "whiteboard": null when no refresh is in progress. The first 401
  /// to arrive starts a refresh and writes its Future here; any 401 that
  /// arrives while this is non-null just awaits the same Future instead
  /// of starting a redundant refresh of its own.
  Future<String>? _refreshFuture;
  String? _rotatedFrom;
  String? _rotatedTo;

  AuthInterceptor({
    required Dio dio,
    required TokenStore tokenStore,
    required ClientMetadata metadata,
  })  : _dio = dio,
        _tokenStore = tokenStore,
        _metadata = metadata;

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    if (_issuesPass(options) ||
        (options.method == 'POST' && options.uri.path == '/v1/auth/refresh')) {
      options.receiveTimeout = _singleAttemptTimeout;
    }
    final String? accessToken;
    try {
      accessToken = await _tokenStore.getAccessToken();
    } catch (_) {
      // Never send an unauthenticated request after a failed secure read.
      return handler.reject(DioException(
        requestOptions: options,
        error: const ApiException(0,
            'Could not access your saved sign-in. Unlock your device and try again.',
            code: 'session_storage'),
      ));
    }
    if (accessToken != null && accessToken.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $accessToken';
    }
    return handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    // A retry re-enters this interceptor. Never refresh twice for one request,
    // or queue onError while awaiting a retry that needs that same queue.
    if (err.response?.statusCode != 401 ||
        err.requestOptions.extra[_retried] == true) {
      return handler.next(err);
    }

    // Guard: Prevent infinite loops if the refresh call itself returns 401
    final requestPath = err.requestOptions.path;
    if (Uri.parse(requestPath).path == '/v1/auth/refresh') {
      Object? payload = err.requestOptions.data;
      if (payload is String) {
        try {
          payload = jsonDecode(payload);
        } on FormatException {
          payload = null;
        }
      }
      if (payload is Map && payload['refreshToken'] is String) {
        await _clearIfCurrent(payload['refreshToken'] as String);
      }
      return handler.next(err);
    }

    // A 401 from a SIGN-IN route means the credentials were wrong, not that a
    // session expired. Refreshing makes no sense (there is no session yet), and
    // clearing tokens on the way past would sign out a driver who mistyped a
    // PIN while already signed in on the same handset.
    if (_isSignInPath(requestPath) ||
        isWrongCurrentPin(err) ||
        isWrongCurrentPassword(err)) {
      return handler.next(err);
    }

    late final String newAccessToken;
    try {
      final currentToken = await _tokenStore.getAccessToken();
      // A delayed 401 may belong to a token another request already rotated.
      if (_refreshFuture != null) {
        newAccessToken = await _refreshFuture!;
      } else if (currentToken != null &&
          currentToken.isNotEmpty &&
          err.requestOptions.headers['Authorization'] !=
              'Bearer $currentToken') {
        // Do not replay an old session's operation under an unrelated new login.
        if (currentToken != _rotatedTo ||
            err.requestOptions.headers['Authorization'] !=
                'Bearer $_rotatedFrom') {
          throw StateError('Session changed while the request was in flight');
        }
        newAccessToken = currentToken;
      } else {
        newAccessToken = await (_refreshFuture ??= _refreshTokens(
          currentToken,
        ));
      }
    } on DioException catch (refreshError) {
      // Surface the refresh timeout/5xx, not the original access-token 401.
      // Refresh uses an isolated transport, but its refusal still belongs to
      // the originating session's shared cooldown (not a later login).
      refreshError.requestOptions.extra['trotxi.rateEpoch'] ??=
          err.requestOptions.extra['trotxi.rateEpoch'];
      return handler.next(refreshError);
    } catch (error, stackTrace) {
      // Missing/malformed tokens or storage failures aren't proof of revocation.
      return handler.next(
        DioException(
          requestOptions: err.requestOptions,
          error: const ApiException(
            0,
            'Unable to restore the session. Please retry.',
          ),
          stackTrace: stackTrace,
        ),
      );
    }

    // Session recovery may refresh credentials, but issuing a boarding
    // proof again must be an explicit action by the rider.
    if (_issuesPass(err.requestOptions)) {
      return handler.next(DioException(
        requestOptions: err.requestOptions,
        error: const ApiException(
          0,
          'Session refreshed. Please try your boarding pass again.',
          code: 'pass_retry_required',
        ),
      ));
    }
    final retry = err.requestOptions.copyWith(
      headers: {
        ...err.requestOptions.headers,
        'Authorization': 'Bearer $newAccessToken',
      },
      extra: {...err.requestOptions.extra, _retried: true},
      data: err.requestOptions.data is FormData
          ? (err.requestOptions.data as FormData).clone()
          : err.requestOptions.data,
    );
    try {
      return handler.resolve(await _dio.fetch(retry));
    } on DioException catch (retryError) {
      // Keep newly saved tokens even if the retried operation fails.
      return handler.next(retryError);
    }
  }

  /// Whether a path is one of the sign-in routes, where a 401 is a rejected
  /// credential rather than an expired session.
  /// A PIN change refused because the current PIN was wrong. The session is
  /// fine; refreshing it or calling it expired would both be wrong.
  static bool isWrongCurrentPin(DioException err) =>
      err.response?.statusCode == 401 &&
      Uri.parse(err.requestOptions.path).path == '/v1/auth/driver/pin' &&
      ErrorInterceptor._fieldOf(err.response!, 'code') ==
          'invalid_driver_credentials';

  static bool isWrongCurrentPassword(DioException err) =>
      err.response?.statusCode == 401 &&
      Uri.parse(err.requestOptions.path).path == '/v1/me/password' &&
      ErrorInterceptor._fieldOf(err.response!, 'code') == 'invalid_credentials';

  static bool _isSignInPath(String path) {
    return const {
      '/v1/auth/driver',
      '/v1/auth/google',
      '/v1/auth/apple',
      '/v1/auth/email/login',
      '/v1/auth/phone/password',
      '/v1/auth/phone/verify',
    }.contains(Uri.parse(path).path);
  }

  /// Performs the actual refresh call. Only ever invoked once per batch of
  /// concurrent 401s, via the `_refreshFuture ??=` guard in onError.
  Future<String> _refreshTokens(String? previousAccessToken) async {
    try {
      final refreshToken = await _tokenStore.getRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) {
        throw StateError('No refresh token available');
      }

      // This isolated client skips onRequest. Give token rotation the same
      // receive budget without changing the shared transport's defaults.
      final refreshClient = TrotxiApiClient(
        dio: _dio.clone(
          options: _dio.options.copyWith(receiveTimeout: _singleAttemptTimeout),
          interceptors: Interceptors(),
        ),
        interceptors: [],
      );

      final refreshRequest = RefreshInput(
        (b) => b..refreshToken = refreshToken,
      );

      // This client carries no interceptors, so the metadata the server checks
      // before it authorizes anything has to be passed explicitly here.
      late final Response<TokensResponse> response;
      try {
        response = await refreshClient.getPublicApi().refreshSession(
              refreshInput: refreshRequest,
              xTrotxiClient: _metadata.app,
              xTrotxiBuild: _metadata.build,
              xTrotxiPlatform: _metadata.platform,
            );
      } on DioException catch (error) {
        // One clear per shared refresh, only on authoritative rejection. Do not
        // clear a newer login that replaced this credential while we waited.
        if (error.response?.statusCode == 401) {
          await _clearIfCurrent(refreshToken);
        }
        rethrow;
      }

      final tokens = response.data?.data;
      final newAccessToken = tokens?.accessToken;
      final newRefreshToken = tokens?.refreshToken;

      if (newAccessToken == null ||
          newAccessToken.isEmpty ||
          newRefreshToken == null ||
          newRefreshToken.isEmpty) {
        throw StateError('Refresh response missing tokens');
      }

      final store = _tokenStore;
      if (store is ConditionalTokenStore) {
        final saved = await store.saveTokensIfRefreshMatches(
          expectedRefreshToken: refreshToken,
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
        );
        if (!saved) throw StateError('Session changed while refreshing');
      } else {
        if (await store.getRefreshToken() != refreshToken) {
          throw StateError('Session changed while refreshing');
        }
        await store.saveTokens(
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
        );
      }
      _rotatedFrom = previousAccessToken;
      _rotatedTo = newAccessToken;

      return newAccessToken;
    } finally {
      // Reset the whiteboard once this refresh settles (success or
      // failure), so the *next* distinct expiry event starts fresh
      // instead of reusing a completed/failed Future.
      _refreshFuture = null;
    }
  }

  Future<void> _clearIfCurrent(String refreshToken) async {
    final store = _tokenStore;
    if (store is ConditionalTokenStore) {
      await store.clearTokensIfRefreshMatches(refreshToken);
    } else if (await store.getRefreshToken() == refreshToken) {
      await store.clearTokens();
    }
  }
}

/// 2. ErrorInterceptor: Maps raw DioExceptions to typed Domain Exceptions
class ErrorInterceptor extends Interceptor {
  ErrorInterceptor(
      {int Function()? sessionGeneration, DateTime Function()? now})
      : _sessionGeneration = sessionGeneration ?? (() => 0),
        _now = now ?? DateTime.now;
  final int Function() _sessionGeneration;
  final DateTime Function() _now;
  int? _epoch;
  DateTime? _retryAt;

  void _sync() {
    if (_epoch != _sessionGeneration()) {
      _epoch = _sessionGeneration();
      _retryAt = null;
    }
  }

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    _sync();
    // Authentication may have awaited secure storage during an account switch.
    if (options.extra[_ReadPolicy._retried] == true &&
        options.extra[_ReadPolicy._epoch] != _epoch) {
      return handler.reject(
          DioException(requestOptions: options, type: DioExceptionType.cancel));
    }
    options.extra['trotxi.rateEpoch'] = _epoch;
    final remaining = _retryAt?.difference(_now()) ?? Duration.zero;
    // Local logout still clears credentials even while the server is busy.
    if (remaining > Duration.zero && !options.path.endsWith('/auth/logout')) {
      return handler.reject(DioException(
          requestOptions: options, error: RateLimitException(remaining)));
    }
    handler.next(options);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    // A retry through the shared Dio has already crossed this mapper once.
    if (err.error is TrotxiException) return handler.next(err);
    final response = err.response;

    if (response == null) {
      final timedOut = err.type == DioExceptionType.connectionTimeout ||
          err.type == DioExceptionType.sendTimeout ||
          err.type == DioExceptionType.receiveTimeout;
      if (err.type == DioExceptionType.connectionError || timedOut) {
        return handler.reject(
          DioException(
            requestOptions: err.requestOptions,
            error: timedOut
                ? const OfflineException(
                    'Trotxi is taking too long to respond. Please try again.')
                : const OfflineException(),
          ),
        );
      }
      if (err.type == DioExceptionType.unknown) {
        return handler.reject(DioException(
          requestOptions: err.requestOptions,
          error: const ApiException(
              0, 'Could not complete the request. Please try again.',
              code: 'request_failed'),
        ));
      }
      return handler.next(err);
    }

    final isSignIn = AuthInterceptor._isSignInPath(err.requestOptions.path);

    switch (response.statusCode) {
      case 401:
        return handler.reject(
          DioException(
            requestOptions: err.requestOptions,
            error: AuthInterceptor.isWrongCurrentPin(err) ||
                    AuthInterceptor.isWrongCurrentPassword(err)
                ? InvalidCredentialsException(_messageOf(response) ??
                    (AuthInterceptor.isWrongCurrentPin(err)
                        ? 'Current PIN is incorrect.'
                        : 'Current password is incorrect.'))
                : isSignIn
                    ? InvalidCredentialsException(
                        _messageOf(response) ??
                            (Uri.parse(err.requestOptions.path).path ==
                                    '/v1/auth/driver'
                                ? 'Invalid driver code or PIN.'
                                : 'Unable to sign in. Please try again.'),
                      )
                    : const UnauthorizedException(),
          ),
        );
      case 403:
        // Only a suspension is a suspension. An expired temporary PIN is also
        // a 403 here, and telling that driver their account is suspended
        // would send them to the wrong conversation with operations.
        if (Uri.parse(err.requestOptions.path).path == '/v1/auth/driver' &&
            (_fieldOf(response, 'code') ?? 'driver_suspended') ==
                'driver_suspended') {
          return handler.reject(
            DioException(
              requestOptions: err.requestOptions,
              error: const AccountSuspendedException(),
            ),
          );
        }
        break;
      case 423:
        return handler.reject(
          DioException(
            requestOptions: err.requestOptions,
            error: CredentialLockedException(_parseRetryAfter(response)),
          ),
        );
      case 426:
        return handler.reject(
          DioException(
            requestOptions: err.requestOptions,
            error: const UpgradeRequiredException(),
            response: response,
          ),
        );
      case 429:
        final retryAfter = _parseRetryAfter(response);
        _sync();
        if (err.requestOptions.extra['trotxi.rateEpoch'] == _epoch) {
          final until = _now().add(retryAfter);
          if (_retryAt == null || until.isAfter(_retryAt!)) _retryAt = until;
        }
        return handler.reject(
          DioException(
            requestOptions: err.requestOptions,
            error: RateLimitException(retryAfter),
          ),
        );
      default:
        break;
    }

    return handler.reject(
      DioException(
        requestOptions: err.requestOptions,
        error: ApiException(
          response.statusCode ?? 0,
          _messageOf(response) ?? response.statusMessage ?? 'Unknown error',
          code: _fieldOf(response, 'code'),
        ),
        response: response,
      ),
    );
  }

  /// Every refusal carries `{ error: { code, message, requestId } }`, and the
  /// message is written to be shown. Falling back to the status line loses
  /// that, so read the envelope first.
  static String? _messageOf(Response response) {
    return _fieldOf(response, 'message');
  }

  static String? _fieldOf(Response response, String field) {
    Object? body = response.data;
    if (body is String) {
      try {
        body = jsonDecode(body);
      } on FormatException {
        return null;
      }
    }
    if (body is! Map) return null;
    final error = body['error'];
    if (error is! Map) return null;
    final message = error[field];
    return message is String && message.isNotEmpty ? message : null;
  }

  Duration _parseRetryAfter(Response response) {
    final header = response.headers.value('retry-after');
    final seconds = int.tryParse(header ?? '');
    if (seconds != null && seconds >= 0) return Duration(seconds: seconds);
    // HTTP-date Retry-After is supported by servers as well as delta seconds.
    try {
      final match = RegExp(
              r'^\w{3}, (\d{2}) (\w{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$')
          .firstMatch(header ?? '');
      if (match == null) throw const FormatException('Invalid HTTP date');
      const months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec'
      ];
      final month = months.indexOf(match[2]!) + 1;
      if (month == 0) throw const FormatException('Invalid month');
      final until = DateTime.utc(
          int.parse(match[3]!),
          month,
          int.parse(match[1]!),
          int.parse(match[4]!),
          int.parse(match[5]!),
          int.parse(match[6]!));
      final delay = until.difference(_now().toUtc());
      return delay > Duration.zero ? delay : Duration.zero;
    } catch (_) {
      return const Duration(seconds: 5);
    }
  }
}

/// Only repeat side-effect-free reads. A new endpoint must opt in explicitly.
/// The existing cooldown and 401 handlers retain ownership of their responses.
class _ReadPolicy extends Interceptor {
  _ReadPolicy(this.dio, this.store);
  final Dio dio;
  final TokenStore store;
  final _random = Random();
  static const _retried = 'trotxi.read.retried';
  static const _epoch = 'trotxi.read.epoch';
  static final _safe = RegExp(
    r'^/(bootstrap|v1/(me(/(reservations(/[^/]+)?|membership|notifications(/unread-count)?|route-interests|commute-requests))?|driver/(me|trips(/[^/]+/(manifest|summary))?|available-routes)|trips(/[^/]+(/live)?)?|routes(/[^/]+(/schedules)?)?|route-patterns/[^/]+(/versions/[^/]+)?|route-geometries/[^/]+))$',
  );

  int? get generation => store is SessionGenerationStore
      ? (store as SessionGenerationStore).generation
      : null;

  @override
  void onRequest(RequestOptions o, RequestInterceptorHandler handler) {
    if (o.method == 'GET') {
      if (o.receiveTimeout == const Duration(seconds: 3)) {
        o.receiveTimeout = const Duration(seconds: 10);
      }
      o.extra.putIfAbsent(_epoch, () => generation);
    }
    handler.next(o);
  }

  @override
  Future<void> onError(DioException e, ErrorInterceptorHandler handler) async {
    final o = e.requestOptions;
    final transient = e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        const [502, 504].contains(e.response?.statusCode);
    if (!transient ||
        o.method != 'GET' ||
        o.data != null ||
        !_safe.hasMatch(o.uri.path) ||
        o.extra[_retried] == true ||
        o.extra[AuthInterceptor._retried] == true ||
        e.error is TrotxiException ||
        e.response?.headers['retry-after'] != null ||
        generation == null ||
        generation != o.extra[_epoch]) {
      return handler.next(e);
    }
    await Future<void>.delayed(
        Duration(milliseconds: 200 + _random.nextInt(401)));
    if (o.cancelToken?.isCancelled == true || generation != o.extra[_epoch]) {
      return handler.next(e);
    }
    try {
      handler.resolve(
          await dio.fetch(o.copyWith(extra: {...o.extra, _retried: true})));
    } on DioException catch (failure) {
      handler.next(failure);
    }
  }
}

/// 3. Factory: Assembles the client with correct interceptor order
class TrotxiClientFactory {
  static TrotxiApiClient create({
    required String baseUrl,
    required TokenStore tokenStore,
    required ClientMetadata metadata,
    DateTime Function()? now,
  }) {
    metadata.validate();
    final client = TrotxiApiClient(basePathOverride: baseUrl);

    // Metadata first: the server validates it before it authorizes anything,
    // so a request that reaches auth without it has already been refused.
    client.dio.interceptors.add(MetadataInterceptor(metadata));

    client.dio.interceptors.add(_ReadPolicy(client.dio, tokenStore));

    // CRITICAL: AuthInterceptor MUST come BEFORE ErrorInterceptor.
    // Otherwise ErrorInterceptor transforms 401s to UnauthorizedException
    // before AuthInterceptor can trigger the refresh flow.
    client.dio.interceptors.add(
      AuthInterceptor(
        dio: client.dio,
        tokenStore: tokenStore,
        metadata: metadata,
      ),
    );
    client.dio.interceptors.add(ErrorInterceptor(
        now: now,
        sessionGeneration: tokenStore is SessionGenerationStore
            ? () => (tokenStore as SessionGenerationStore).generation
            : null));

    // A photo upload carries an image body to a distant region over a mobile
    // uplink. The client default (3s receive, no send budget) aborts it while
    // the server is still storing the object and about to answer 200, which
    // the rider sees as a failed upload even though the photo was saved.
    client.dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) {
        if (options.method == 'PUT' && options.path.endsWith('/me/avatar')) {
          options.sendTimeout = const Duration(seconds: 30);
          options.receiveTimeout = const Duration(seconds: 30);
        }
        handler.next(options);
      },
    ));

    return client;
  }
}
