# Mobile privacy verification

Issues #276 and #277. Inspected on 23 November 2026. Source: merged commit
`f8ea3bbe2f7ba85b7b87748c0ee4102b75217927`.

This verifies the four unsigned staging **release** artifacts produced by CI,
including real iOS device archives built with Xcode 26.6 / iPhoneOS 26.5.
[Machine-readable evidence](mobile-privacy-release-evidence.json) records each
GitHub artifact ID, archive/AAB SHA-256, native SDK inventory and declarations.
It contains no signing material, provider credentials or user payloads.

## Results

| App      | Artifact                          | Evidence                                                                                                                                                      |
| -------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commuter | Android AAB, artifact 14856659503 | 134 resolved Maven libraries, 3,656 R8 class-mapping records. No device-location or advertising permission.                                                   |
| Driver   | Android AAB, artifact 14857736447 | 153 resolved Maven libraries, 6,949 R8 class-mapping records. Camera and active-trip location permissions present; advertising permissions absent.            |
| Commuter | iOS archive, artifact 14857372737 | 26 privacy manifests; device archive, automatic crash/Performance collection disabled in Info.plist. No commuter location capability or tracking prompt.      |
| Driver   | iOS archive, artifact 14857542528 | 29 privacy manifests; camera/photo and driver location descriptions, location background mode. Automatic crash/Performance collection disabled in Info.plist. |

Both platforms contain the approved Core, Messaging, Crashlytics and Performance
SDKs. No excluded Firebase Analytics collector, Firebase Auth, Google Mobile Ads
or Google measurement collector was found in the inspected dependency/class
and linked-framework evidence. The native manifest/capability checks also pass.
This is a reviewed SDK inventory, not proof that arbitrary future libraries
cannot collect data.

The Android Analytics connector and iOS Analytics interop/configuration classes
are integration interfaces, not the Analytics collector. Firebase Sessions,
Installations, Remote Config and A/B Testing support dependencies remain present.
Their presence must be considered in disclosures, even when Trotxi does not use
screen analytics or run product experiments.

The Android driver additionally bundles ML Kit barcode scanning 17.3.0. Its
technical diagnostics and usage metadata need disclosure. No ML Kit library was
observed in the iOS archive; the scanner's iOS path uses Apple's Vision APIs.
The public notice now describes Android scanner diagnostics, Firebase session
metadata and Performance's regional analysis. This PR does not change SDK
collection settings or authorize a new provider upload.

## iOS required-reason review

Each bundled manifest is checked for boolean tracking/linkage fields, known API
categories, nonempty well-formed reason lists and declared data purposes. The
observed API categories are File Timestamp, System Boot Time and User Defaults.
The exact per-SDK reasons are retained in the evidence; they are declarations to
review, not a claim that a syntax check proves their legal correctness.

The first-party native AppDelegate, SceneDelegate and Android activity wrappers
were reviewed. They register plugins and configure Performance; no direct
required-reason API calls were found there. Both apps currently have no
app-owned `PrivacyInfo.xcprivacy`. Flutter/SDK declarations account for their own
reported API use. Adding a blank first-party manifest or copying SDK reason
codes would not establish coverage of Trotxi's code.

The remaining first-party/Dart API attribution and Xcode aggregate-report review
must use the final release archive. SDK manifests alone do not describe all
Trotxi account, trip, payment, support or location processing. The store draft
below includes those product data flows explicitly.

## Store disclosure draft

These are review inputs for both store questionnaires. Required versus optional
is determined per feature, not by a single blanket answer. Keep provider-purpose
analytics distinct from advertising and Trotxi screen/event analytics.

| Data or processing                                           | Commuter                     | Driver                       | Purpose / review point                                                                                                                        |
| ------------------------------------------------------------ | ---------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, phone/email, account ID                                | Yes                          | Yes                          | Account and service functionality; linked.                                                                                                    |
| Installation IDs and push registrations                      | Yes                          | Yes                          | Notifications and provider diagnostics; registration associates tokens with accounts.                                                         |
| Selected profile photo                                       | Optional                     | Optional                     | Profile functionality; linked. Permission does not mean every user uploads a photo.                                                           |
| Trip, boarding and selected route/stop records               | Yes                          | Yes                          | Journey operation; linked. Classify user-supplied places separately from device GPS.                                                          |
| Purchase and payment-reference history                       | Yes                          | No driver payment feature    | Service billing; linked. Hosted Paystack card entry is distinct from records Trotxi retains.                                                  |
| Support messages and incident evidence                       | Yes                          | Yes                          | Support/safety; linked. User-entered content may contain personal information.                                                                |
| Device GPS                                                   | No                           | During active trips          | Driver tracking/safety, including supported background operation; linked.                                                                     |
| Crash, performance and app-session metadata                  | Release diagnostics          | Release diagnostics          | Reliability. Native SDK identifiers/metadata remain; inspect payload/linkage on physical devices.                                             |
| Network IP / approximate region                              | Provider/network processing  | Provider/network processing  | Performance regional analysis and network delivery. Review store location classification and provider retention.                              |
| Scanner installation/device/app metadata and events          | No scanner SDK               | Android ML Kit               | Scanner diagnostics and usage analysis; declare separately from Trotxi's custom traces. Camera inputs are processed on-device by the scanner. |
| Firebase Analytics / ad identifiers / cross-company tracking | Absent in inspected evidence | Absent in inspected evidence | No advertising purpose or ATT prompt introduced.                                                                                              |

First-party handling is evidenced by the current API/app flows and public notice.
The SDK-specific statements are checked against
[Firebase Apple disclosures](https://firebase.google.com/docs/ios/app-store-data-collection),
[Firebase Android disclosures](https://firebase.google.com/docs/android/play-data-disclosure),
[ML Kit Android disclosures](https://developers.google.com/ml-kit/android-data-disclosure)
and [ML Kit processing terms](https://developers.google.com/ml-kit/terms).
Their documentation does not replace Trotxi's own store answers.

## Reproduce without starting an app

Download the identified artifacts from the repository's Actions artifacts.
Unpack the outer artifact ZIP and the iOS `Runner.xcarchive.tar.gz` into a local
scratch directory, preserving framework paths. Inspection runs offline after
the download, uses no signing keys and does not initialize Firebase.

```sh
python3 tool/mobile_privacy.py android --artifact /absolute/app-release.aab --report /absolute/android-privacy.json
python3 tool/mobile_privacy.py ios --artifact /absolute/Runner.xcarchive/Products/Applications/Runner.app --report /absolute/ios-privacy.json
python3 -m unittest discover -s tool/tests -p 'test_mobile_*.py'
```

iOS inspection needs macOS `otool`. Android metadata decoding uses only Python's
standard library and the published
[AndroidX metadata schema](https://github.com/androidx/androidx/blob/androidx-main/development/aabReport/src/main/proto/app_bundle_dependencies_metadata.proto).
The existing packaging entry point invokes these checks automatically and
retains results under `validation.json.privacy`. No extra CI job or duplicate
mobile build is added.

## Acceptance still outstanding

- Generate and review Xcode's aggregate Privacy Report for the final production
  archives. The JSON inventory here is not that report. Resolve any API-use or
  linked-SDK declaration gaps using actual source/usage, not speculative reasons.
- On physical devices, inspect startup, sign-in, trip, scanner and notification
  traffic, release crash/handled-error payloads and Performance traces. Verify
  legacy-report cleanup and symbolication, including after an upgrade.
- Review provider retention and the historical data from older installed apps.
  Account deletion does not automatically erase provider-held diagnostics.
- Review first-party place/trip records against each store's location definitions.
  No commuter device-GPS collection does not mean no location-related records.
- Approve the final App Store privacy labels / Play Data Safety answers against
  the exact production artifacts and enabled services, then resolve store upload
  warnings. #276 and #277 remain open for these acceptance checks.

References: [Apple privacy manifests](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files),
[Apple required-reason APIs](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api),
[Apple data declarations](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacycollecteddatatypes).
