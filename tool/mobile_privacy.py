"""Read-only release-artifact privacy evidence, without running application code.

These checks identify reviewed SDK dependencies/classes and manifest declarations.
They do not establish runtime collection, Apple's aggregate report or store approval.
"""

import argparse
import hashlib
import json
from pathlib import Path
import plistlib
import re
import subprocess
import zipfile


DEPENDENCIES = "BUNDLE-METADATA/com.android.tools.build.libraries/dependencies.pb"
MAPPING = "BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map"
# Interface-only integration points are not the Analytics or Auth collectors.
INTEROP_LIBRARIES = {"firebase-analytics-interop", "firebase-auth-interop"}
FORBIDDEN_CLASSES = (
    "com.google.firebase.analytics.", "com.google.firebase.auth.",
    "com.google.android.gms.measurement.", "com.google.android.gms.internal.measurement.",
    "com.google.android.gms.ads.", "com.google.android.gms.internal.ads.",
    "com.google.android.gms.ads.identifier.",
)
INTEROP_CLASSES = ("com.google.firebase.analytics.connector.", "com.google.firebase.auth.internal.Interop")
# Apple manifest keys. Purpose/type enums are checked separately from any
# owner/provider review of why the declaration is accurate.
PURPOSES = {"NSPrivacyCollectedDataTypePurpose" + name for name in [
    "AppFunctionality", "Analytics", "DeveloperAdvertising", "ThirdPartyAdvertising",
    "ProductPersonalization", "OtherPurposes",
]}
# Reviewed data declarations in the current SDK inventory. A dependency adding
# another type needs an explicit disclosure/policy review before packaging.
DATA_TYPES = {"NSPrivacyCollectedDataType" + name for name in [
    "DeviceID", "OtherDataTypes", "CrashData", "OtherDiagnosticData", "PerformanceData",
]}
CATEGORIES = {
    "NSPrivacyAccessedAPICategoryFileTimestamp", "NSPrivacyAccessedAPICategorySystemBootTime",
    "NSPrivacyAccessedAPICategoryDiskSpace", "NSPrivacyAccessedAPICategoryActiveKeyboards",
    "NSPrivacyAccessedAPICategoryUserDefaults",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fields(data):
    """Bounded protobuf wire reader; repositories/digests never enter reports.

    Schema: AndroidX aabReport app_bundle_dependencies_metadata.proto.
    https://github.com/androidx/androidx/blob/androidx-main/development/aabReport/src/main/proto/app_bundle_dependencies_metadata.proto
    Only Library.maven_library.{groupId,artifactId,version} is consumed.
    """
    require(len(data) <= 4 * 1024 * 1024, "Oversized dependency metadata.")
    offset = 0

    def varint():
        nonlocal offset
        result = 0
        for shift in range(0, 70, 7):
            require(offset < len(data), "Truncated dependency metadata.")
            byte = data[offset]
            offset += 1
            result |= (byte & 127) << shift
            if byte < 128:
                return result
        raise ValueError("Invalid dependency metadata varint.")

    while offset < len(data):
        tag = varint()
        number, wire = tag >> 3, tag & 7
        require(number > 0, "Invalid dependency metadata field.")
        if wire == 0:
            value = varint()
        else:
            require(wire in {1, 2, 5}, "Unsupported dependency metadata wire type.")
            size = varint() if wire == 2 else (8 if wire == 1 else 4)
            require(size <= len(data) - offset, "Truncated dependency metadata payload.")
            value = data[offset:offset + size]
            offset += size
        yield number, wire, value


def maven_libraries(data):
    result = set()
    for number, wire, library in fields(data):
        if number != 1:
            continue
        require(wire == 2, "Malformed dependency library.")
        for kind, kind_wire, maven in fields(library):
            if kind != 1:
                continue
            require(kind_wire == 2, "Malformed Maven library.")
            values = {}
            for key, value_wire, value in fields(maven):
                if key in {1, 2, 5}:
                    require(value_wire == 2, "Malformed Maven coordinate.")
                    values[key] = value.decode("utf-8")
            require(all(values.get(key) for key in (1, 2, 5)), "Incomplete Maven coordinate.")
            coordinate = ":".join(values[key] for key in (1, 2, 5))
            require(bool(re.fullmatch(r"[A-Za-z0-9_.+:-]+", coordinate)), "Invalid Maven coordinate.")
            result.add(coordinate)
    require(result, "No Maven dependency evidence found.")
    return sorted(result)


def forbidden_library(coordinate):
    group, name, _ = coordinate.split(":")
    return (
        group == "com.google.firebase" and name not in INTEROP_LIBRARIES and
        name.startswith(("firebase-analytics", "firebase-auth"))
    ) or (
        group == "com.google.android.gms" and
        name.startswith(("play-services-measurement", "play-services-ads"))
    )


def android_inventory(archive):
    require(DEPENDENCIES in archive.namelist() and MAPPING in archive.namelist(),
            "Dependency and shrinker evidence required for release privacy checks.")
    require(archive.getinfo(DEPENDENCIES).file_size <= 4 * 1024 * 1024, "Oversized dependency metadata.")
    require(archive.getinfo(MAPPING).file_size <= 256 * 1024 * 1024, "Oversized shrinker evidence.")
    libraries = maven_libraries(archive.read(DEPENDENCIES))
    require(not any(forbidden_library(value) for value in libraries),
            "Unapproved Analytics, Auth or advertising SDK dependency.")
    mapping_digest = hashlib.sha256()
    classes = []
    with archive.open(MAPPING) as mapping:
        while line := mapping.readline(1024 * 1024):
            require(len(line) < 1024 * 1024, "Oversized shrinker mapping record.")
            mapping_digest.update(line)
            match = re.fullmatch(rb"(\S+) -> \S+:\r?\n?", line)
            if match:
                classes.append(match[1].decode("utf-8"))
    require(classes, "No retained class mapping evidence found.")
    require(not any(name.startswith(FORBIDDEN_CLASSES) and not name.startswith(INTEROP_CLASSES)
                    for name in classes), "Unapproved Analytics, Auth or advertising class.")
    require(any(value.startswith("com.google.firebase:firebase-crashlytics:") for value in libraries)
            and any(value.startswith("com.google.firebase:firebase-messaging:") for value in libraries)
            and any(value.startswith("com.google.firebase:firebase-perf:") for value in libraries),
            "Expected messaging and diagnostics SDK evidence missing.")
    return {
        "method": "AAB dependency metadata and R8 retained-class mapping",
        "libraries": libraries,
        "mappedClassCount": len(classes),
        "mappingSha256": mapping_digest.hexdigest(),
        "interopClasses": sorted(name for name in classes if name.startswith(INTEROP_CLASSES)),
        "unapprovedSdkFindings": [],
        "limitations": ["Static evidence does not establish runtime payloads or collection state."],
    }


def check_privacy(manifests):
    for sdk in ["firebasecore", "firebasemessaging", "firebasecrashlytics",
                "flutter.framework", "maplibre.framework", "flutter_secure_storage"]:
        require(any(sdk in path.lower() for path in manifests), f"Missing {sdk} privacy manifest.")
    for contents in manifests.values():
        require(isinstance(contents, dict), "Invalid privacy manifest object.")
        require(type(contents.get("NSPrivacyTracking", False)) is bool and
                contents.get("NSPrivacyTracking", False) is False, "Tracking declared in a release manifest.")
        domains = contents.get("NSPrivacyTrackingDomains", [])
        require(isinstance(domains, list) and not domains, "Tracking domains declared.")
        accesses = contents.get("NSPrivacyAccessedAPITypes", [])
        require(isinstance(accesses, list), "Invalid required-reason declaration array.")
        for entry in accesses:
            require(isinstance(entry, dict), "Invalid required-reason declaration.")
            require(entry.get("NSPrivacyAccessedAPIType") in CATEGORIES, "Unknown required-reason API category.")
            reasons = entry.get("NSPrivacyAccessedAPITypeReasons")
            require(isinstance(reasons, list) and reasons and
                    all(isinstance(reason, str) and re.fullmatch(r"[0-9A-F]{4}\.[1-9][0-9]*", reason)
                        for reason in reasons), "Required-reason API lacks well-formed reasons.")
        collected = contents.get("NSPrivacyCollectedDataTypes", [])
        require(isinstance(collected, list), "Invalid collected-data declaration array.")
        for entry in collected:
            require(isinstance(entry, dict) and isinstance(entry.get("NSPrivacyCollectedDataType"), str)
                    and entry["NSPrivacyCollectedDataType"] in DATA_TYPES,
                    "Collected-data type requires disclosure/policy review.")
            for key in ["NSPrivacyCollectedDataTypeLinked", "NSPrivacyCollectedDataTypeTracking"]:
                require(type(entry.get(key)) is bool, "Collected-data linkage/tracking must be boolean.")
            require(entry["NSPrivacyCollectedDataTypeTracking"] is False, "Collected data used for tracking.")
            purposes = entry.get("NSPrivacyCollectedDataTypePurposes")
            require(isinstance(purposes, list) and purposes and
                    all(isinstance(value, str) and value in PURPOSES for value in purposes), "Collected-data purposes missing.")
    return manifests


def objc_classes(metadata):
    # Class names have eight-space indentation; method/ivar names are deeper.
    return sorted(set(re.findall(r"(?m)^ {8}name\s+0x[0-9a-fA-F]+\s+([A-Za-z_$][\w.$]*)\s*$", metadata)))


def capture(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True).stdout


def ios_inventory(directory, manifests):
    check_privacy(manifests)
    info = plistlib.loads((directory / "Info.plist").read_bytes())
    binaries = []
    classes = set()
    frameworks = set()
    for path in sorted(directory.rglob("*")):
        if not path.is_file() or path.is_symlink():
            continue
        with path.open("rb") as source:
            magic = source.read(4)
        # Device archives currently contain thin arm64 or universal Mach-O.
        if magic not in {b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf", b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"}:
            continue
        names = objc_classes(capture("otool", "-ov", str(path)))
        classes.update(names)
        linked = [line.strip().split(" (", 1)[0] for line in capture("otool", "-L", str(path)).splitlines()[1:] if line.strip()]
        frameworks.update(linked)
        with path.open("rb") as binary:
            digest = hashlib.file_digest(binary, "sha256").hexdigest()
        binaries.append({"path": path.relative_to(directory).as_posix(),
                         "sha256": digest,
                         "objectiveCClassCount": len(names)})
    require(binaries and {"FIRApp", "FIRMessaging", "FIRCrashlytics", "FIRPerformance"} <= classes,
            "Expected native SDK class evidence missing; cannot establish SDK inventory.")
    require(not any(name in {"FIRAnalytics", "FIRAuth", "GADMobileAds", "ASIdentifierManager"}
                    or name.startswith("APM") for name in classes), "Unapproved Analytics, Auth or advertising Objective-C class.")
    banned = {"FirebaseAnalytics", "FirebaseAuth", "GoogleAppMeasurement", "GoogleMobileAds", "AppTrackingTransparency", "AdSupport"}
    require(not any(any(f"/{sdk}.framework/" in value for sdk in banned) for value in frameworks),
            "Unapproved Analytics, Auth or advertising linked framework.")
    declarations = {}
    for path, manifest in sorted(manifests.items()):
        for entry in manifest.get("NSPrivacyCollectedDataTypes", []):
            declarations.setdefault(entry["NSPrivacyCollectedDataType"], []).append({"manifest": path, **entry})
    return {
        "method": "Mach-O Objective-C metadata, linked libraries and bundled privacy manifests",
        "bundleId": info["CFBundleIdentifier"], "sdk": info.get("DTSDKName"), "xcode": info.get("DTXcode"),
        "binaries": binaries, "linkedLibraries": sorted(frameworks),
        "objectiveCClassCount": len(classes), "manifestCount": len(manifests),
        "requiredReasonDeclarations": [
            {"manifest": path, **entry} for path, value in sorted(manifests.items())
            for entry in value.get("NSPrivacyAccessedAPITypes", [])
        ],
        "collectedDataDeclarations": declarations,
        "appOwnedManifest": "PrivacyInfo.xcprivacy" in manifests,
        "unapprovedSdkFindings": [],
        "limitations": ["Not Xcode's aggregate privacy report or an App Store validation result.",
                        "SDK declarations do not cover all first-party app processing or prove runtime payloads.",
                        "Required-reason syntax is checked; legal correctness and API coverage require review."],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=["android", "ios"])
    parser.add_argument("--artifact", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    if args.platform == "android":
        with zipfile.ZipFile(args.artifact) as archive:
            report = android_inventory(archive)
    else:
        directory = args.artifact
        manifests = {path.relative_to(directory).as_posix(): plistlib.loads(path.read_bytes())
                     for path in directory.rglob("PrivacyInfo.xcprivacy")}
        report = ios_inventory(directory, manifests)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(f"Verified {args.platform} static privacy evidence: {args.report}")


if __name__ == "__main__":
    main()
