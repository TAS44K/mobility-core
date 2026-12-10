"""Exercise the local release entry point without real credentials or signing."""
from contextlib import contextmanager
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import mobile_package as package
import production_ci_gate as ci
import production_manual_reserve as manual

SHA = "a" * 40


class ManualAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.environment = patch.dict(os.environ, {}, clear=True)
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.runs = [{"name": name, "head_sha": SHA, "event": "push", "head_branch": "main",
                      "head_repository": {"full_name": manual.REPOSITORY, "id": ci.REPOSITORY_ID}, "run_number": 10,
                      "status": "completed", "conclusion": "success"} for name in ci.REQUIRED]
        self.commands = {
            ("gh", "api", "user"): json.dumps({"id": 106110515}),
            ("git", "remote", "get-url", "origin"): f"https://github.com/{manual.REPOSITORY}.git",
            ("git", "status", "--porcelain", "--untracked-files=normal"): "",
            ("git", "rev-parse", "HEAD"): SHA,
            ("git", "ls-remote", "origin", "refs/heads/main"): SHA + "\trefs/heads/main",
            ("gh", "api", "--paginate", "--slurp", ci.runs_path(SHA, manual.REPOSITORY)):
                json.dumps([{"workflow_runs": self.runs}]),
            ("gh", "api", f"repos/{manual.REPOSITORY}/git/ref/tags/mobile-build-12"):
                json.dumps({"ref": "refs/tags/mobile-build-12", "object": {"type": "commit", "sha": SHA}}),
        }

    def capture(self, args):
        return self.commands[tuple(args)]

    def test_owner_ci_and_tag_requests_pin_public_github_despite_ambient_host(self):
        with patch.dict(os.environ, {"GH_HOST": "enterprise.example.invalid"}), \
                patch.object(manual.subprocess, "run") as request:
            request.return_value.stdout = " response \n"
            for command in self.commands:
                if command[:2] == ("gh", "api"):
                    self.assertEqual(manual.capture(list(command)), "response")
                    self.assertEqual(request.call_args.args[0], ["gh", "api", "--hostname", "github.com", *command[2:]])

    def test_owner_current_main_full_ci_and_reserved_revision_allow_packaging(self):
        with patch.object(manual, "capture", side_effect=self.capture) as commands:
            self.assertEqual(manual.check_reserved_package("12", "1.0.0"), SHA)
            self.assertEqual(commands.call_count, len(self.commands))
            self.assertTrue(all("POST" not in call.args[0] for call in commands.call_args_list))

    def test_other_owner_dirty_source_wrong_repo_or_moved_main_reject_package(self):
        failures = [
            (("gh", "api", "user"), json.dumps({"id": 1})),
            (("git", "status", "--porcelain", "--untracked-files=normal"), " M changed"),
            (("git", "remote", "get-url", "origin"), "https://github.com/someone/fork.git"),
            (("git", "ls-remote", "origin", "refs/heads/main"), "b" * 40 + "\trefs/heads/main"),
        ]
        for command, value in failures:
            with self.subTest(command=command), patch.dict(self.commands, {command: value}), \
                    patch.object(manual, "capture", side_effect=self.capture), self.assertRaises(ValueError):
                manual.check_reserved_package("12", "1.0.0")

    def test_each_missing_or_failed_full_workflow_blocks_package(self):
        command = ("gh", "api", "--paginate", "--slurp", ci.runs_path(SHA, manual.REPOSITORY))
        for name in ci.REQUIRED:
            for outcome in ["missing", "failure", "cancelled", "in_progress"]:
                runs = deepcopy(self.runs)
                run = next(item for item in runs if item["name"] == name)
                if outcome == "missing":
                    runs.remove(run)
                elif outcome == "in_progress":
                    run["status"] = outcome
                else:
                    run["conclusion"] = outcome
                with self.subTest(name=name, outcome=outcome), \
                        patch.dict(self.commands, {command: json.dumps([{"workflow_runs": runs}])}), \
                        patch.object(manual, "capture", side_effect=self.capture), self.assertRaises(ValueError):
                    manual.check_reserved_package("12", "1.0.0")

    def test_missing_wrong_or_annotated_reservation_is_not_reused(self):
        command = ("gh", "api", f"repos/{manual.REPOSITORY}/git/ref/tags/mobile-build-12")
        for ref in [{}, {"ref": "refs/tags/mobile-build-13", "object": {"type": "commit", "sha": SHA}},
                    {"ref": "refs/tags/mobile-build-12", "object": {"type": "commit", "sha": "b" * 40}},
                    {"ref": "refs/tags/mobile-build-12", "object": {"type": "tag", "sha": SHA}}]:
            with self.subTest(ref=ref), patch.dict(self.commands, {command: json.dumps(ref)}), \
                    patch.object(manual, "capture", side_effect=self.capture), self.assertRaises(ValueError):
                manual.check_reserved_package("12", "1.0.0")
        with patch.object(manual, "capture", side_effect=subprocess.CalledProcessError(1, "gh")), \
                self.assertRaises(subprocess.CalledProcessError):
            manual.check_reserved_package("12", "1.0.0")

    def test_manual_path_is_never_an_alternative_ci_gate(self):
        for key in ["CI", "GITHUB_ACTIONS", "GITHUB_RUN_ID", "GITHUB_EVENT_NAME"]:
            with self.subTest(key=key), patch.dict(os.environ, {key: "true"}), \
                    patch.object(manual, "capture") as commands, self.assertRaises(ValueError):
                manual.check_reserved_package("12", "1.0.0")
            commands.assert_not_called()


class ManualPackagingTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.root_patch = patch.object(package, "ROOT", self.root)
        self.root_patch.start()
        self.addCleanup(self.root_patch.stop)
        self.environment = patch.dict(os.environ, {
            "MOBILE_CONFIG_JSON": '{"APP_ENVIRONMENT":"production"}',
            "ANDROID_FIREBASE_JSON": '{"test":"public-provider"}',
        }, clear=True)
        self.environment.start()
        self.addCleanup(self.environment.stop)

    def arguments(self, platform="android", app="commuter"):
        return [platform, "--app", app, "--mode", "store", "--number", "12", "--version", "1.0.0", "--manual-owner"]

    def paths(self, app):
        directory = self.root / "apps" / f"trotxi_{app}" / "config"
        return directory / "production.json", directory / "production/google-services.json"

    def test_all_four_packages_use_native_guards_signing_inspection_and_cleanup(self):
        for app in package.APPS:
            for platform in ["android", "ios"]:
                with self.subTest(app=app, platform=platform):
                    self.package_one(platform, app)

    def package_one(self, platform, app):
        config, provider = self.paths(app)
        events = []

        def authorize(number, version):
            self.assertEqual((number, version), ("12", "1.0.0"))
            self.assertFalse(config.exists())
            events.append("owner-ci-reservation")
            return SHA

        def validate(*command, **kwargs):
            self.assertEqual(command, ("dart", str(self.root / "tool/validate_mobile_build.dart"),
                                      str(config.parent.parent), "release", str(config)))
            self.assertEqual(json.loads(config.read_text())["APP_ENVIRONMENT"], "production")
            self.assertEqual(config.stat().st_mode & 0o777, 0o600)
            self.assertEqual(provider.stat().st_mode & 0o777, 0o600)
            events.append("production-policy-and-provider")

        @contextmanager
        def signing(selected_platform, selected_app, directory):
            self.assertEqual((selected_platform, selected_app), (platform, app))
            events.append("signing")
            yield os.environ.copy(), ["approved-signing-selector"]

        def build(args, directory, env, signing_args):
            self.assertEqual(signing_args, ["approved-signing-selector"])
            self.assertTrue(provider.exists())
            output = self.root / "release-artifacts"
            output.mkdir()
            (output / "validation.json").write_text('{"mode":"store","privacy":{"verified":true}}')
            events.append("build-and-inspect")

        with patch.object(package, "check_reserved_package", side_effect=authorize), \
                patch.object(package, "run", side_effect=validate), \
                patch.object(package, "signing", side_effect=signing), patch.object(package, "build", side_effect=build):
            package.main(self.arguments(platform, app))
        self.assertEqual(events, ["owner-ci-reservation", "production-policy-and-provider", "signing", "build-and-inspect"])
        self.assertFalse(config.exists())
        self.assertFalse(provider.exists())
        report = self.root / "release-artifacts/validation.json"
        data = json.loads(report.read_text())
        self.assertEqual(data["release"], {"sourceCommit": SHA, "authorization": "manual-owner"})
        self.assertTrue(data["privacy"]["verified"])
        report.unlink()
        report.parent.rmdir()

    def test_failed_authorization_never_reads_inputs_or_imports_signing_keys(self):
        with patch.object(package, "check_reserved_package", side_effect=ValueError("refused")), \
                patch.object(package, "secret") as inputs, patch.object(package, "signing") as signing, \
                self.assertRaises(ValueError):
            package.main(self.arguments())
        inputs.assert_not_called()
        signing.assert_not_called()

    def test_staging_policy_or_wrong_provider_refuses_before_signing_and_cleans_files(self):
        with patch.object(package, "check_reserved_package", return_value=SHA), \
                patch.object(package, "run", side_effect=subprocess.CalledProcessError(1, "dart")), \
                patch.object(package, "signing") as signing, self.assertRaises(subprocess.CalledProcessError):
            package.main(self.arguments())
        signing.assert_not_called()
        self.assertTrue(all(not path.exists() for path in self.paths("commuter")))

    def test_build_failure_cleans_temporary_configuration(self):
        with patch.object(package, "check_reserved_package", return_value=SHA), patch.object(package, "run"), \
                patch.object(package, "signing") as signing, \
                patch.object(package, "build", side_effect=ValueError("build failed")), self.assertRaises(ValueError):
            signing.return_value.__enter__.return_value = ({}, [])
            package.main(self.arguments())
        self.assertTrue(all(not path.exists() for path in self.paths("commuter")))
        signing.return_value.__exit__.assert_called_once()

    def test_existing_production_file_is_never_overwritten_or_removed(self):
        for path in self.paths("commuter"):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("existing")
            with patch.object(package, "check_reserved_package", return_value=SHA), \
                    patch.object(package, "signing") as signing, self.assertRaises(ValueError):
                package.main(self.arguments())
            self.assertEqual(path.read_text(), "existing")
            signing.assert_not_called()
            path.unlink()

    def test_local_store_without_explicit_manual_flag_is_still_blocked(self):
        with patch.object(package, "check_reserved_package") as authorize, \
                patch.object(package, "signing") as signing, self.assertRaises(ValueError):
            package.main(self.arguments()[:-1])
        authorize.assert_not_called()
        signing.assert_not_called()

    def test_manual_flag_cannot_be_combined_with_unsigned_validation(self):
        args = self.arguments()
        args[args.index("store")] = "validation"
        with patch.object(package, "build") as build, self.assertRaises(ValueError):
            package.main(args)
        build.assert_not_called()

    def test_workflow_reruns_and_other_branches_remain_blocked(self):
        valid = {"GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1"}
        for field, value in [("GITHUB_REF", "refs/heads/feature"), ("GITHUB_EVENT_NAME", "pull_request"),
                             ("GITHUB_RUN_ATTEMPT", "2")]:
            with self.subTest(field=field), patch.dict(os.environ, dict(valid, **{field: value})), \
                    patch.object(package, "signing") as signing, self.assertRaises(ValueError):
                package.main(self.arguments()[:-1])
            signing.assert_not_called()


if __name__ == "__main__":
    unittest.main()
