import io
import json
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
import test_mobile_artifacts as fixtures
import mobile_artifacts
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mobile_privacy import (DEPENDENCIES, MAPPING, android_inventory, check_privacy,
                            fields, ios_inventory, maven_libraries, objc_classes)

ROOT = Path(__file__).resolve().parents[2]
SDK_LIBRARIES = ["com.google.firebase:firebase-crashlytics:1.0.0",
                 "com.google.firebase:firebase-messaging:1.0.0",
                 "com.google.firebase:firebase-perf:1.0.0",
                 "com.google.firebase:firebase-measurement-connector:1.0.0"]


def varint(value):
    result = bytearray()
    while value >= 128:
        result.append((value & 127) | 128)
        value >>= 7
    result.append(value)
    return bytes(result)


def field(number, value):
    return varint(number * 8 + 2) + varint(len(value)) + value


def metadata(coordinates):
    return b"".join(field(1, field(1, b"".join(field(key, value.encode())
        for key, value in zip((1, 2, 5), coordinate.split(":"))))) for coordinate in coordinates)


def manifests():
    inventory = json.loads((ROOT / "docs/mobile-privacy-manifest-inventory.json").read_text())
    return {entry["path"]: entry["declarations"] for entry in inventory[0]["manifests"]}


def objc(names):
    return "\n".join(f"        name           0x100100 {name}" for name in names)


class AndroidPrivacyTests(unittest.TestCase):
    def archive(self, libraries=None, extra_class=""):
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w") as archive:
            archive.writestr(DEPENDENCIES, metadata(SDK_LIBRARIES if libraries is None else libraries))
            archive.writestr(MAPPING, "com.google.firebase.analytics.connector.AnalyticsConnector -> a.b:\n" + extra_class)
        data.seek(0)
        return zipfile.ZipFile(data)

    def test_actual_coordinate_schema_and_connector_are_accepted(self):
        with self.archive() as archive:
            result = android_inventory(archive)
        self.assertEqual(result["libraries"], sorted(SDK_LIBRARIES))
        self.assertEqual(result["mappedClassCount"], 1)
        self.assertEqual(result["unapprovedSdkFindings"], [])
        self.assertEqual(result["interopClasses"], ["com.google.firebase.analytics.connector.AnalyticsConnector"])
        self.assertEqual(len(result["mappingSha256"]), 64)

    def test_collectors_fail_even_when_r8_has_no_named_collector(self):
        for coordinate in ["com.google.firebase:firebase-analytics:1.0.0",
                           "com.google.firebase:firebase-auth:1.0.0",
                           "com.google.android.gms:play-services-measurement-api:1.0.0",
                           "com.google.android.gms:play-services-ads-identifier:1.0.0"]:
            with self.subTest(sdk=coordinate), self.archive(SDK_LIBRARIES + [coordinate]) as archive:
                with self.assertRaisesRegex(ValueError, "Unapproved"):
                    android_inventory(archive)

    def test_named_collector_fails_even_when_dependency_list_omits_it(self):
        for name in ["com.google.firebase.analytics.FirebaseAnalytics", "com.google.firebase.auth.FirebaseAuth",
                     "com.google.android.gms.internal.measurement.Secret", "com.google.android.gms.ads.AdView"]:
            with self.subTest(name=name), self.archive(extra_class=f"{name} -> c.d:\n") as archive:
                with self.assertRaisesRegex(ValueError, "class"):
                    android_inventory(archive)

    def test_missing_or_incomplete_evidence_cannot_pass_as_absence(self):
        with self.archive(libraries=[SDK_LIBRARIES[0]]) as archive:
            with self.assertRaisesRegex(ValueError, "Expected"):
                android_inventory(archive)
        empty = io.BytesIO()
        with zipfile.ZipFile(empty, "w"):
            pass
        with zipfile.ZipFile(empty) as archive, self.assertRaisesRegex(ValueError, "required"):
            android_inventory(archive)

    def test_truncated_or_wrong_wire_metadata_fails(self):
        for data in [b"\x80", b"\x0a\x50short", b"\x00", b"\x0b", b"\x80" * 11]:
            with self.subTest(data=data), self.assertRaises(ValueError):
                list(fields(data))
        with self.assertRaises(ValueError):
            maven_libraries(b"")

    def test_real_cli_writes_report_and_exits_nonzero_for_bad_sdk(self):
        with tempfile.TemporaryDirectory() as directory:
            artifact = Path(directory) / "app.aab"
            report = Path(directory) / "report.json"
            for bad in [False, True]:
                with self.archive(SDK_LIBRARIES + (["com.google.firebase:firebase-auth:1.0.0"] if bad else [])) as source:
                    with zipfile.ZipFile(artifact, "w") as target:
                        for entry in source.namelist():
                            target.writestr(entry, source.read(entry))
                report.unlink(missing_ok=True)
                result = subprocess.run([sys.executable, str(ROOT / "tool/mobile_privacy.py"), "android",
                                         "--artifact", str(artifact), "--report", str(report)], capture_output=True)
                self.assertEqual(result.returncode == 0, not bad)
                self.assertEqual(report.exists(), not bad)


class IosPrivacyTests(unittest.TestCase):
    def test_current_manifest_inventory_passes(self):
        check_privacy(manifests())

    def test_schema_and_tracking_regressions_are_rejected(self):
        base = manifests()
        variants = [
            {"NSPrivacyTracking": "false"}, {"NSPrivacyTracking": True},
            {"NSPrivacyTrackingDomains": ""}, {"NSPrivacyTrackingDomains": ["ads.example.invalid"]},
            {"NSPrivacyAccessedAPITypes": {}},
            {"NSPrivacyAccessedAPITypes": [{"NSPrivacyAccessedAPIType": "unknown", "NSPrivacyAccessedAPITypeReasons": ["CA92.1"]}]},
            {"NSPrivacyAccessedAPITypes": [{"NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryUserDefaults", "NSPrivacyAccessedAPITypeReasons": "CA92.1"}]},
            {"NSPrivacyAccessedAPITypes": [{"NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryUserDefaults", "NSPrivacyAccessedAPITypeReasons": ["not a reason"]}]},
            {"NSPrivacyCollectedDataTypes": [{"NSPrivacyCollectedDataType": "NSPrivacyCollectedDataTypeDeviceID", "NSPrivacyCollectedDataTypeLinked": "false"}]},
            {"NSPrivacyCollectedDataTypes": [{"NSPrivacyCollectedDataType": "NSPrivacyCollectedDataTypeInvented"}]},
            {"NSPrivacyCollectedDataTypes": [{"NSPrivacyCollectedDataType": "NSPrivacyCollectedDataTypeDeviceID", "NSPrivacyCollectedDataTypeLinked": False, "NSPrivacyCollectedDataTypeTracking": True, "NSPrivacyCollectedDataTypePurposes": ["NSPrivacyCollectedDataTypePurposeAppFunctionality"]}]},
            {"NSPrivacyCollectedDataTypes": [{"NSPrivacyCollectedDataType": "NSPrivacyCollectedDataTypeDeviceID", "NSPrivacyCollectedDataTypeLinked": False, "NSPrivacyCollectedDataTypeTracking": False, "NSPrivacyCollectedDataTypePurposes": ["NSPrivacyCollectedDataTypePurposeInvented"]}]},
        ]
        for value in variants:
            with self.subTest(value=value), self.assertRaises(ValueError):
                check_privacy({**base, "invalid/PrivacyInfo.xcprivacy": value})

    def test_objective_c_class_extractor_ignores_methods_and_fails_closed_without_sdk_anchors(self):
        self.assertEqual(objc_classes(objc(["FIRApp", "FIRAnalyticsInterop"]) +
                                     "\n            name 0x123 FIRAnalytics"), ["FIRAnalyticsInterop", "FIRApp"])
        with tempfile.TemporaryDirectory() as directory, patch("mobile_privacy.capture", return_value=""):
            root = Path(directory)
            (root / "Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": "fixture"}))
            (root / "Runner").write_bytes(b"\xcf\xfa\xed\xfeexample")
            with self.assertRaisesRegex(ValueError, "Expected native"):
                ios_inventory(root, manifests())

    def test_binary_checks_include_embedded_frameworks_and_keep_interop(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": "fixture", "DTXcode": "2660", "DTSDKName": "iphoneos26.5"}))
            (root / "Runner").write_bytes(b"\xcf\xfa\xed\xfeexample")
            framework = root / "Frameworks/Extra.framework/Extra"
            framework.parent.mkdir(parents=True)
            framework.write_bytes(b"\xcf\xfa\xed\xfesecond")
            anchors = ["FIRApp", "FIRMessaging", "FIRCrashlytics", "FIRPerformance", "FIRAnalyticsInterop"]
            def output(*args):
                if args[1] == "-L":
                    return "binary:\n\t@rpath/Flutter.framework/Flutter (compatibility version 1.0)\n"
                return objc(anchors) if args[2].endswith("Runner") else objc(["ExampleClass"])
            with patch("mobile_privacy.capture", side_effect=output):
                result = ios_inventory(root, manifests())
            self.assertEqual(len(result["binaries"]), 2)
            self.assertFalse(result["appOwnedManifest"])
            for name in ["FIRAnalytics", "FIRAuth", "GADMobileAds", "APMMeasurement", "ASIdentifierManager"]:
                def bad(*args):
                    return objc(anchors if args[2].endswith("Runner") else [name]) if args[1] == "-ov" else output(*args)
                with self.subTest(name=name), patch("mobile_privacy.capture", side_effect=bad), self.assertRaisesRegex(ValueError, "Unapproved"):
                    ios_inventory(root, manifests())

    def test_real_packaging_entry_point_retains_android_privacy_results(self):
        config = {"APP_ENVIRONMENT": "staging", "API_BASE_URL": "https://api.example.invalid",
                  "PUBLIC_SITE_URL": "https://site.example.invalid", "API_SESSION_REALM": "staging-test",
                  "FIREBASE_PROJECT_ID": "test-project"}
        receipt = {"app": "trotxi_commuter", "environment": "staging", "apiOrigin": config["API_BASE_URL"],
                   "publicSiteOrigin": config["PUBLIC_SITE_URL"], "realm": config["API_SESSION_REALM"],
                   "firebaseProject": config["FIREBASE_PROJECT_ID"], "buildNumber": "12", "version": "1.0.0"}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            artifact, policy, report = root / "app.aab", root / "config.json", root / "validation.json"
            policy.write_text(json.dumps(config))
            with zipfile.ZipFile(artifact, "w") as archive:
                archive.writestr("base/assets/trotxi_build.json", json.dumps(receipt))
                archive.writestr(DEPENDENCIES, metadata(SDK_LIBRARIES))
                archive.writestr(MAPPING, "com.example.Class -> a.b:\n")
            argv = ["mobile_artifacts.py", "android", "--app", "commuter", "--mode", "validation",
                    "--number", "12", "--version", "1.0.0", "--config", str(policy),
                    "--artifact", str(artifact), "--report", str(report)]
            with patch.object(sys, "argv", argv), patch.dict("os.environ", {"BUNDLETOOL_JAR": "fixture"}), \
                 patch("mobile_artifacts.capture", return_value=fixtures.ArtifactTests().manifest().encode()):
                mobile_artifacts.main()
            self.assertEqual(json.loads(report.read_text())["privacy"]["libraries"], sorted(SDK_LIBRARIES))

    def test_real_ios_inspector_retains_privacy_results(self):
        config = {"APP_ENVIRONMENT": "staging", "API_BASE_URL": "https://api.example.invalid",
                  "PUBLIC_SITE_URL": "https://site.example.invalid", "API_SESSION_REALM": "staging-test",
                  "FIREBASE_PROJECT_ID": "test-project"}
        receipt = {"app": "trotxi_commuter", "environment": "staging", "apiOrigin": config["API_BASE_URL"],
                   "publicSiteOrigin": config["PUBLIC_SITE_URL"], "realm": config["API_SESSION_REALM"],
                   "firebaseProject": config["FIREBASE_PROJECT_ID"], "buildNumber": "12", "version": "1.0.0"}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "Info.plist").write_bytes(plistlib.dumps(fixtures.ArtifactTests().ios_info()))
            (root / "trotxi_build.json").write_text(json.dumps(receipt))
            (root / "Runner").write_bytes(b"\xcf\xfa\xed\xfeexample")
            for name, data in manifests().items():
                path = root / name; path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(plistlib.dumps(data))
            def output(*args):
                return objc(["FIRApp", "FIRMessaging", "FIRCrashlytics", "FIRPerformance"]) if args[1] == "-ov" else "binary:\n"
            with patch("mobile_privacy.capture", side_effect=output):
                result = mobile_artifacts.inspect_ios(root, SimpleNamespace(app="commuter", mode="validation", number="12", version="1.0.0"), config)
            self.assertEqual(result["privacy"]["objectiveCClassCount"], 4)


if __name__ == "__main__":
    unittest.main()
