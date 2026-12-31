import base64
import json
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import production_launch as launch
import production_keygen as keygen


def manifest():
    values = launch.load(launch.TEMPLATE)
    values.update(apiOrigin="https://api.production.trotxi.com", opsOrigin="https://ops.trotxi.com",
                  realm="production-1", googleClientId="123456789012-reviewed.apps.googleusercontent.com")
    values["render"].update(apiServiceId="srv-" + "a" * 20)
    values["database"].update(host="production-database.render.com", name="trotxi", ownerRole="trotxi")
    values["firebase"].update(projectId="trotxi-production", senderId="123456789012")
    for index, app in enumerate(launch.APPS):
        for platform in ["android", "ios"]:
            values["firebase"]["apps"][app][platform + "AppId"] = f"1:123456789012:{platform}:{index + 1:016x}"
            values["firebase"]["apps"][app][platform + "ApiKey"] = "AI" + "za" + secrets.token_urlsafe(30)[:35]
    return values


class LaunchTests(unittest.TestCase):
    def test_only_matching_render_private_runtime_host_is_allowed(self):
        values = manifest()
        db = values['database']
        private = 'dpg-' + 'a' * 20 + '-a'
        db['host'] = private + '.frankfurt-postgres.render.com'
        db['runtimeHost'] = private
        launch.validate(values)
        for wrong in [private + 'b', 'localhost', '127.0.0.1', None, db['host']]:
            db['runtimeHost'] = wrong
            with self.assertRaises(ValueError):
                launch.validate(values)
        db['runtimeHost'] = private
        values['render']['region'] = 'oregon'
        with self.assertRaises(ValueError):
            launch.validate(values)

    def test_unfilled_template_refuses_production(self):
        with self.assertRaises(ValueError):
            launch.validate(launch.load(launch.TEMPLATE))

    def test_both_generated_apps_match_public_policy_and_native_identity(self):
        values = manifest()
        launch.validate(values)
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "launch"
            launch.generate(values, output)
            for app, bundle in launch.APPS.items():
                config = launch.load(output / app / "production.json")
                native = launch.load(output / app / "google-services.json")
                self.assertEqual(config["PUBLIC_SITE_URL"], values["publicSiteOrigin"])
                self.assertEqual(config["FIREBASE_IOS_BUNDLE_ID"], bundle)
                self.assertEqual(config["FIREBASE_PROJECT_ID"], native["project_info"]["project_id"])
                self.assertEqual(config["FIREBASE_ANDROID_APP_ID"], native["client"][0]["client_info"]["mobilesdk_app_id"])
                self.assertEqual(native["client"][0]["client_info"]["android_client_info"]["package_name"], "com.trotxi.trotxi_" + app)
            runtime = launch.load(output / "runtime.template.json")
            self.assertEqual(runtime["SCHEDULER_ENABLED"], "false")
            self.assertEqual(runtime["ALLOW_LIVE_PAYMENTS"], "no")
            self.assertEqual(runtime["PAYSTACK_SECRET_KEY"], "")
            blueprint = launch.load(output / "render.production.json")
            self.assertEqual(len(blueprint["services"]), 1)
            self.assertEqual(blueprint["services"][0]["repo"], "https://github.com/TAS44K/mobility-core")
            self.assertFalse(blueprint["services"][0]["autoDeploy"])
            self.assertEqual(blueprint["services"][0]["healthCheckPath"], "/readyz")
            for item in blueprint["services"][0]["envVars"]:
                if item["key"].endswith("_KEY") or item["key"] == "RUNTIME_DATABASE_URL":
                    self.assertEqual(item, {"key": item["key"], "sync": False})
            ops = launch.load(output / "ops.pages.json")
            self.assertEqual(ops["projectName"], "trotxi-ops-prod")
            self.assertEqual(ops["opsOrigin"], values["opsOrigin"])
            self.assertEqual(ops["apiOrigin"], values["apiOrigin"])
            self.assertEqual(ops["googleClientId"], values["googleClientId"])
            self.assertNotIn("staging", json.dumps(blueprint))
            with self.assertRaises(ValueError):
                launch.generate(values, output)

    def test_staging_local_hosts_credentials_and_partial_origins_are_rejected(self):
        for field in ["apiOrigin", "opsOrigin", "publicSiteOrigin"]:
            for value in ["https://trotxi-api-staging.onrender.com", "http://api.trotxi.com", "https://127.0.0.1",
                          "https://api.invalid", "https://api.trotxi.com/path", "https://user:pass@api.trotxi.com",
                          "https://api.trotxi.com?x=y", "https://api.trotxi.com:443", "https://api.trotxi.com/\n"]:
                with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                    launch.validate(dict(manifest(), **{field: value}))

    def test_mistyped_or_reused_firebase_app_is_rejected(self):
        for field, bad in [("projectId", "trotxi-501218"), ("senderId", "431341307838"), ("senderId", "anything")]:
            values = manifest()
            values["firebase"][field] = bad
            with self.assertRaises(ValueError):
                launch.validate(values)
        for field in ["androidAppId", "iosAppId"]:
            values = manifest()
            values["firebase"]["apps"]["driver"][field] = values["firebase"]["apps"]["commuter"][field]
            with self.assertRaises(ValueError):
                launch.validate(values)

    def test_unsafe_targets_or_missing_fields_refused(self):
        for section, field, value in [("render", "apiPlan", "free"), ("render", "apiServiceId", "srv-d8suhkn7f7vs73bigd40"),
                                       ("database", "host", "dpg-d8sugvv7f7vs73bifff0-a.frankfurt-postgres.render.com"),
                                       ("database", "runtimeRole", "trotxi"), ("database", "workerRole", "trotxi_runtime_production_api")]:
            values = manifest()
            values[section][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                launch.validate(values)
        values = manifest()
        del values["realm"]
        with self.assertRaises(ValueError):
            launch.validate(values)

    def test_manifest_does_not_accept_server_credentials_or_duplicate_fields(self):
        values = manifest()
        values["firebase"]["private_key"] = "must-not-be-here"
        with self.assertRaises(ValueError):
            launch.validate(values)
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "duplicate.json"
            source.write_text('{"schemaVersion":1,"schemaVersion":1}')
            with self.assertRaises(ValueError):
                launch.load(source)
            source.write_text(json.dumps(values))
            result = subprocess.run([sys.executable, str(launch.ROOT / "tool/production_launch.py"), "validate", "--manifest", str(source)],
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn("must-not-be-here", result.stdout + result.stderr)

    def test_policy_install_only_changes_the_review_section_and_refuses_existing_policy(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "apps/trotxi_client/lib/mobile_build_config.dart"
            path.parent.mkdir(parents=True)
            original = "before\n" + launch.START + "\n" + launch.END + "\nafter"
            path.write_text(original)
            values = manifest()
            launch.install_policy(values, root=directory)
            text = path.read_text()
            self.assertTrue(text.startswith("before\n" + launch.START))
            self.assertTrue(text.endswith(launch.END + "\nafter"))
            self.assertIn(values["firebase"]["projectId"], text)
            with self.assertRaises(ValueError):
                launch.install_policy(values, root=directory)

    def test_keys_are_private_distinct_not_printed_and_never_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "private.json"
            keygen.create(path)
            data = json.loads(path.read_text())
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(len(set(data[key] for key in keygen.KEYS)), 9)
            self.assertTrue(all(len(base64.b64decode(data[key])) == 32 for key in keygen.KEYS))
            with self.assertRaises(FileExistsError):
                keygen.create(path)
            path2 = Path(directory) / "link.json"
            path2.symlink_to(path)
            with self.assertRaises(ValueError):
                keygen.create(path2)


if __name__ == "__main__":
    unittest.main()
