import 'package:trotxi_client/driver_session_client.dart';
import 'package:trotxi_client/scoped_token_store.dart';
import 'package:trotxi_client/terms.dart';
import 'package:trotxi_client/trotxi_client.dart' show Date;
import 'package:trotxi_driver/core/api/driver_api.dart';

/// The signed-in driver, as the app needs it after sign-in.
class DriverSession {
  const DriverSession({
    required this.driverId,
    required this.fullName,
    required this.mustChangePin,
    this.driverCode,
    this.rememberDevice = false,
    this.accountId,
    this.avatarUrl,
  });

  final String? driverId;
  final String? accountId;
  final String? avatarUrl;
  final String fullName;

  /// The operator-facing code that was authenticated for this session.
  ///
  /// Available on restore only when the fleet read succeeded.
  final String? driverCode;

  /// Preserve the explicit choice through PIN setup. A restored session has
  /// no such choice in memory and defaults to a shared device.
  final bool rememberDevice;

  /// Credential metadata from sign-in, unknown after account-only restore.
  /// Operator-managed recovery remains the UI; this is not an admission gate.
  final bool? mustChangePin;
}

/// Sign-in, PIN rotation and sign-out for the driver app.
///
/// Wraps the generated client so screens never touch Dio or built_value. Errors
/// arrive as typed replacement-client exceptions, which the sign-in screen
/// turns into the states the prototype draws: wrong PIN, locked, suspended.
class DriverAuthRepository {
  DriverAuthRepository({
    required DriverApi client,
    required ScopedTokenStore tokenStore,
  }) : _session = DriverSessionClient(
         client: client.client,
         store: tokenStore,
         metadata: client.metadata,
       ),
       _terms = TermsClient(client: client.client, metadata: client.metadata);
  final DriverSessionClient _session;
  final TermsClient _terms;

  /// Whether this driver has accepted the Driver Terms in force.
  Future<TermsCheck> termsStatus() => _terms.status();
  Future<TermsCheck> acceptTerms(Date version) => _terms.accept(version);
  Future<bool> hasStoredSession() => _session.hasStoredSession();
  Future<DriverSession?> currentDriver() async {
    final identity = await _session.restore();
    return identity == null ? null : _view(identity);
  }

  Future<DriverSession> signIn({
    required String driverCode,
    required String pin,
    required bool rememberDevice,
  }) async => _view(
    await _session.signIn(
      code: driverCode,
      pin: pin,
      ownDevice: rememberDevice,
    ),
    rememberDevice: rememberDevice,
  );

  Future<DriverSession> signInWithNewPin(
    DriverSession previous,
    String pin,
  ) async {
    final code = previous.driverCode;
    if (code == null ||
        code.isEmpty ||
        previous.accountId == null ||
        previous.driverId == null) {
      throw const ApiException(0, 'Please sign in again with your new PIN.');
    }
    return _view(
      await _session.signIn(
        code: code,
        pin: pin,
        ownDevice: previous.rememberDevice,
        expectedAccountId: previous.accountId,
        expectedDriverId: previous.driverId,
      ),
      rememberDevice: previous.rememberDevice,
    );
  }

  Future<void> changePin({
    required String currentPin,
    required String newPin,
    required String idempotencyKey,
  }) => _session.changePin(
    currentPin: currentPin,
    newPin: newPin,
    idempotencyKey: idempotencyKey,
  );
  Future<void> signOut() async {
    await _session.signOut();
  }

  DriverSession _view(DriverIdentity identity, {bool rememberDevice = false}) =>
      DriverSession(
        rememberDevice: rememberDevice,
        accountId: identity.accountId,
        avatarUrl: identity.avatarUrl,
        driverId: identity.fleetDriverId,
        fullName: identity.name,
        driverCode: identity.code,
        mustChangePin: identity.mustChangePin,
      );
}
