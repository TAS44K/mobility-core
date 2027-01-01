import Flutter
import FirebasePerformance
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let sessionPrivacy = SessionPrivacy()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // Before Firebase initialization: no automatic URL/network instrumentation.
    Performance.sharedInstance().isInstrumentationEnabled = false
    Performance.sharedInstance().isDataCollectionEnabled = false
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    sessionPrivacy.install(on: engineBridge.applicationRegistrar.messenger())
    RiderPassword.install(on: engineBridge.applicationRegistrar.messenger())
  }
}
