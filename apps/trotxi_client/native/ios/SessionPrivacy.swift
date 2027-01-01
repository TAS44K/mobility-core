import Flutter
import UIKit

/// Native notifications still arrive when Flutter isn't rendering frames.
final class SessionPrivacy: NSObject {
  private var lockVersion: Int64 = 0
  private let cover = UIView()

  func install(on messenger: FlutterBinaryMessenger) {
    let center = NotificationCenter.default
    for event in [UIApplication.protectedDataWillBecomeUnavailableNotification,
                  UIApplication.protectedDataDidBecomeAvailableNotification] {
      center.addObserver(self, selector: #selector(deviceLocked), name: event, object: nil)
    }
    center.addObserver(self, selector: #selector(hidePreview(_:)),
                       name: UIScene.willDeactivateNotification, object: nil)
    center.addObserver(self, selector: #selector(showApp(_:)),
                       name: UIScene.didActivateNotification, object: nil)
    FlutterMethodChannel(name: "trotxi/session_privacy", binaryMessenger: messenger)
      .setMethodCallHandler { [weak self] call, result in
        guard call.method == "lockVersion" else { return result(FlutterMethodNotImplemented) }
        guard let self, UIApplication.shared.isProtectedDataAvailable else { return result(-1) }
        result(self.lockVersion)
      }
  }

  @objc private func deviceLocked() {
    lockVersion += 1
  }

  // Cover the window before UIKit captures an app-switcher snapshot.
  @objc private func hidePreview(_ note: Notification) {
    guard let scene = note.object as? UIWindowScene,
          let window = scene.windows.first(where: { $0.isKeyWindow }) else { return }
    cover.frame = window.bounds
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.backgroundColor = .systemBackground
    window.addSubview(cover)
  }

  @objc private func showApp(_ note: Notification) {
    guard let scene = note.object as? UIWindowScene, scene === cover.window?.windowScene else { return }
    cover.removeFromSuperview()
  }
}
