import AVFoundation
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
    // Playback is heard with the silent switch on, and mixes with the driver's
    // music or navigation instead of stopping it.
    try? AVAudioSession.sharedInstance().setCategory(.playback, options: .mixWithOthers)
    let sounds = ["accepted", "refused"].reduce(into: [String: AVAudioPlayer]()) { players, name in
      let asset = FlutterDartProject.lookupKey(forAsset: "assets/sounds/\(name).wav")
      guard let url = Bundle.main.url(forResource: asset, withExtension: nil) else { return }
      players[name] = try? AVAudioPlayer(contentsOf: url)
    }
    FlutterMethodChannel(
      name: "trotxi/scan_feedback",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    ).setMethodCallHandler { call, result in
      guard ["accepted", "refused"].contains(call.method) else {
        return result(FlutterMethodNotImplemented)
      }
      sounds[call.method]?.play()
      UINotificationFeedbackGenerator().notificationOccurred(
        call.method == "accepted" ? .success : .error)
      result(nil)
    }
  }
}
