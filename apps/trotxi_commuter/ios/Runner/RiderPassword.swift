import AuthenticationServices
import Flutter
import Security
import UIKit

/// Only accepts a verified rider login that the rider opted to save.
/// The destination is fixed to this app's webcredentials entitlement.
enum RiderPassword {
  private static let host = "commuter.trotxi.com"

  static func install(on messenger: FlutterBinaryMessenger) {
    FlutterMethodChannel(name: "trotxi/rider_password", binaryMessenger: messenger)
      .setMethodCallHandler { call, result in
        guard call.method == "save" else { return result(FlutterMethodNotImplemented) }
        guard let input = call.arguments as? [String: String],
              let username = input["username"], !username.isEmpty,
              let password = input["password"], !password.isEmpty else {
          return result(FlutterError(code: "invalid", message: nil, details: nil))
        }
        Task { @MainActor in
          // The app supports one scene. Don't prompt while backgrounded.
          guard let window = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })?.keyWindow else {
            return result(FlutterError(code: "inactive", message: nil, details: nil))
          }
          do {
            try await save(username: username, password: password, window: window)
          } catch {
            // Don't retry a declined save or forward provider details to Dart.
            let failure = error as NSError
            if (error as? ASAuthorizationError)?.code != .canceled &&
              !(failure.domain == NSOSStatusErrorDomain && failure.code == errSecUserCanceled) {
              showHelp(in: window)
            }
          }
          result(nil)
        }
      }
  }

  @MainActor
  private static func save(username: String, password: String, window: UIWindow) async throws {
    // Older Xcode 26 SDKs do not declare the new password manager API.
    #if compiler(>=6.2.3)
    if #available(iOS 26.2, *) {
      try await ASCredentialDataManager().save(
        password: ASPasswordCredential(user: username, password: password),
        for: ASAutoFillURLScope(host: host), title: "Trotxi", anchor: window)
      return
    }
    #endif

    // Earlier iOS versions expose shared web credentials through Security.
    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
      SecAddSharedWebCredential(host as CFString, username as CFString, password as CFString) { error in
        if let error {
          continuation.resume(throwing: error)
        } else {
          continuation.resume()
        }
      }
    }
  }

  @MainActor
  private static func showHelp(in window: UIWindow) {
    guard window.isKeyWindow, window.windowScene?.activationState == .foregroundActive else { return }
    let alert = UIAlertController(
      title: "Signed in, but password not saved",
      message: "Check your AutoFill settings or add your phone number and password for commuter.trotxi.com in your password manager.",
      preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default))
    window.rootViewController?.present(alert, animated: true)
  }
}
