import AudioToolbox
import Flutter
import FirebasePerformance
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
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
    let sounds = ["accepted", "refused"].reduce(into: [String: SystemSoundID]()) { ids, name in
      let asset = FlutterDartProject.lookupKey(forAsset: "assets/sounds/\(name).wav")
      guard let url = Bundle.main.url(forResource: asset, withExtension: nil) else { return }
      var id: SystemSoundID = 0
      if AudioServicesCreateSystemSoundID(url as CFURL, &id) == kAudioServicesNoError {
        ids[name] = id
      }
    }
    FlutterMethodChannel(
      name: "trotxi/scan_feedback",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    ).setMethodCallHandler { call, result in
      guard ["accepted", "refused"].contains(call.method) else {
        return result(FlutterMethodNotImplemented)
      }
      if let id = sounds[call.method] { AudioServicesPlaySystemSound(id) }
      UINotificationFeedbackGenerator().notificationOccurred(
        call.method == "accepted" ? .success : .error)
      result(nil)
    }
  }
}
