"""Keep dependency resolution pinned and fail before packaging on drift/fetch failure."""
from copy import deepcopy
import json
from pathlib import Path
from types import SimpleNamespace
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mobile_package as package


class SwiftPackageTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.app = self.root / "apps/trotxi_commuter"
        self.locks = [self.app / "ios/Runner.xcworkspace/xcshareddata/swiftpm/Package.resolved",
                      self.app / "ios/Runner.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"]
        self.graph = {"version": 2, "pins": [{"identity": "sample-sdk", "kind": "remoteSourceControl",
                       "location": "https://github.com/example/sample-sdk.git",
                       "state": {"revision": "a" * 40, "version": "1.2.3"}}]}
        for lock in self.locks:
            lock.parent.mkdir(parents=True)
            lock.write_text(json.dumps(self.graph))

    def test_real_app_entry_points_use_identical_pins(self):
        for app in package.APPS:
            package.swift_package_locks(package.ROOT / "apps" / f"trotxi_{app}")

    def test_lock_drift_missing_pins_and_floating_revisions_are_rejected(self):
        variants = []
        changed = deepcopy(self.graph)
        changed["pins"][0]["state"]["revision"] = "b" * 40
        variants.append(changed)
        variants.append({"version": 2, "pins": []})
        floating = deepcopy(self.graph)
        floating["pins"][0]["state"] = {"branch": "main"}
        variants.append(floating)
        duplicate = deepcopy(self.graph)
        duplicate["pins"].append(deepcopy(duplicate["pins"][0]))
        variants.append(duplicate)
        for graph in variants:
            with self.subTest(graph=graph):
                self.locks[1].write_text(json.dumps(graph))
                with self.assertRaises(ValueError):
                    package.swift_package_locks(self.app)

    def test_resolver_uses_reviewed_versions_cache_and_no_security_validation_bypass(self):
        with patch.object(package, "run") as run:
            expected = package.resolve_swift_packages(self.app, {"PATH": "/bin"})
        command = run.call_args.args
        self.assertEqual(command[:2], ("xcodebuild", "-resolvePackageDependencies"))
        self.assertIn("-onlyUsePackageVersionsFromResolvedFile", command)
        self.assertIn("-skipPackageUpdates", command)
        self.assertEqual(command[command.index("-clonedSourcePackagesDirPath") + 1],
                         str(self.app / "build/ios/SourcePackages"))
        self.assertNotIn("-skipPackageSignatureValidation", command)
        self.assertNotIn("-skipPackagePluginValidation", command)
        self.assertEqual(expected, package.swift_package_locks(self.app))
        self.assertEqual(run.call_args.kwargs["cwd"], self.app / "ios")

    def test_even_matching_locks_changed_by_resolution_are_rejected(self):
        def drift(*command, **kwargs):
            changed = deepcopy(self.graph)
            changed["pins"][0]["state"]["revision"] = "b" * 40
            for lock in self.locks:
                lock.write_text(json.dumps(changed))
        with patch.object(package, "run", side_effect=drift), self.assertRaisesRegex(ValueError, "changed reviewed pins"):
            package.resolve_swift_packages(self.app, {})

    def test_fetch_failure_stops_before_archive_without_retry(self):
        (self.app / "config").mkdir()
        (self.app / "config/staging.json").write_text('{"APP_ENVIRONMENT":"staging"}')
        (self.app / "pubspec.lock").write_text("reviewed Pub lock")
        commands = []
        def execute(*command, **kwargs):
            commands.append(command)
            if command[:2] == ("xcodebuild", "-resolvePackageDependencies"):
                raise subprocess.CalledProcessError(1, command)
        with patch.object(package, "ROOT", self.root), patch.object(package, "capture", return_value=b"Xcode 26\n"), \
                patch.object(package, "run", side_effect=execute), self.assertRaises(subprocess.CalledProcessError):
            package.build(SimpleNamespace(platform="ios", app="commuter", mode="validation", number="1", version="0.0.0"), self.root, {}, [])
        self.assertEqual(sum(c[:2] == ("xcodebuild", "-resolvePackageDependencies") for c in commands), 1)
        self.assertFalse(any("archive" in c or "-exportArchive" in c for c in commands))
        self.assertIn(("dart", "pub", "get", "--enforce-lockfile"), commands)
        self.assertFalse(any(c[:3] == ("flutter", "pub", "get") for c in commands))
        flutter_builds = [c for c in commands if c[:2] == ("flutter", "build")]
        self.assertEqual(len(flutter_builds), 1)
        self.assertIn("--config-only", flutter_builds[0])


    def test_validation_and_store_archive_after_completed_setup_and_locked_resolution(self):
        for mode in ["validation", "store"]:
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as output:
                config = self.app / "config"
                config.mkdir(exist_ok=True)
                environment = "staging" if mode == "validation" else "production"
                (config / (environment + ".json")).write_text(json.dumps({"APP_ENVIRONMENT": environment}))
                (self.app / "pubspec.lock").write_text("reviewed Pub lock")
                archive = self.app / "build/ios/archive/Runner.xcarchive"
                archive.mkdir(parents=True, exist_ok=True)
                commands = []
                def execute(*command, **kwargs):
                    commands.append(command)
                    if "-exportArchive" in command:
                        export = self.app / "build/ios/ipa"
                        export.mkdir(parents=True, exist_ok=True)
                        (export / "Runner.ipa").write_bytes(b"fixture")
                with patch.object(package, "ROOT", self.root), patch.object(package, "capture", return_value=b"Xcode 26\n"), \
                        patch.object(package, "run", side_effect=execute):
                    package.build(SimpleNamespace(platform="ios", app="commuter", mode=mode, number="1", version="0.0.0"), Path(output), {}, ["APPROVED_SIGNING_SELECTOR"])
                setup = next(i for i,c in enumerate(commands) if "--config-only" in c)
                resolution = next(i for i,c in enumerate(commands) if "-resolvePackageDependencies" in c)
                archive_index = next(i for i,c in enumerate(commands) if "archive" in c)
                self.assertLess(setup, resolution)
                self.assertLess(resolution, archive_index)
                archive_command = commands[archive_index]
                self.assertIn("-onlyUsePackageVersionsFromResolvedFile", archive_command)
                self.assertIn("-skipPackageUpdates", archive_command)
                self.assertIn(str(self.app / "build/ios/SourcePackages"), archive_command)
                self.assertEqual("CODE_SIGNING_ALLOWED=NO" in archive_command, mode == "validation")
                self.assertEqual("APPROVED_SIGNING_SELECTOR" in archive_command, mode == "store")
                self.assertFalse(any(c[:3] == ("flutter", "build", "ipa") for c in commands))
                import shutil
                shutil.rmtree(self.root / "release-artifacts")


if __name__ == "__main__":
    unittest.main()
