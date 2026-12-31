from copy import deepcopy
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import production_ci_gate as ci
import production_environment_check as environment
import production_render_check as render
import production_smoke as smoke
import production_manual_reserve as manual
from test_mobile_production_launch import manifest


class GuardTests(unittest.TestCase):
    def test_manual_release_requires_owner_clean_checkout_current_main_and_complete_ci(self):
        sha = 'a' * 40
        runs = [{"name": name, "head_sha": sha, "event": "push", "head_branch": "main",
                 "head_repository": {"full_name": manual.REPOSITORY, "id": ci.REPOSITORY_ID}, "run_number": 10,
                 "status": "completed", "conclusion": "success"} for name in ci.REQUIRED]
        commands = {
            ('gh', 'api', 'user'): json.dumps({"id": 106110515}),
            ('git', 'remote', 'get-url', 'origin'): f"https://github.com/{manual.REPOSITORY}.git",
            ('git', 'status', '--porcelain', '--untracked-files=normal'): '',
            ('git', 'rev-parse', 'HEAD'): sha,
            ('git', 'ls-remote', 'origin', 'refs/heads/main'): sha + '\trefs/heads/main',
        }
        def capture(args):
            return commands.get(tuple(args), json.dumps([{"workflow_runs": runs}]))
        with patch.dict(os.environ, {}, clear=True), patch.object(manual, 'capture', side_effect=capture) as calls:
            self.assertEqual(manual.check_owner_checkout(), sha)
            self.assertIn(ci.runs_path(sha, manual.REPOSITORY), calls.call_args.args[0])
            next(run for run in runs if run["name"] == "Mobile artifacts")["event"] = "workflow_dispatch"
            self.assertEqual(manual.check_owner_checkout(), sha)
            for command, invalid in [
                (('gh', 'api', 'user'), json.dumps({"id": 1})),
                (('git', 'status', '--porcelain', '--untracked-files=normal'), ' M changed'),
                (('git', 'ls-remote', 'origin', 'refs/heads/main'), 'b' * 40 + '\trefs/heads/main'),
            ]:
                previous = commands[command]
                commands[command] = invalid
                with self.assertRaises(ValueError):
                    manual.check_owner_checkout()
                commands[command] = previous

    def test_only_complete_main_workflows_from_this_repo_allow_release(self):
        sha, repository = 'a' * 40, ci.REPOSITORY
        runs = [{"name": name, "head_sha": sha, "event": "push", "head_branch": "main",
                 "head_repository": {"full_name": repository, "id": ci.REPOSITORY_ID}, "run_number": 10, "run_attempt": 1,
                 "status": "completed", "conclusion": "success"} for name in ci.REQUIRED]
        ci.validate(runs, sha, repository)
        for field, value in [("event", "pull_request"), ("head_branch", "feature"), ("head_sha", 'b' * 40),
                             ("head_repository", {"full_name": "someone/else", "id": ci.REPOSITORY_ID}),
                             ("head_repository", {"full_name": repository, "id": 1}), ("status", "in_progress"),
                             ("conclusion", "failure"), ("conclusion", "cancelled")]:
            bad = deepcopy(runs)
            bad[0][field] = value
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                ci.validate(bad, sha, repository)
        with self.assertRaises(ValueError):
            ci.validate(runs[:-1], sha, repository)
        with self.assertRaises(ValueError):
            ci.validate(runs + [dict(runs[0], run_number=11, conclusion="failure")], sha, repository)

    def test_explicit_full_mobile_run_recovers_backend_only_main_release(self):
        sha, repository = 'a' * 40, ci.REPOSITORY
        runs = [{"name": name, "head_sha": sha, "event": "push", "head_branch": "main",
                 "head_repository": {"full_name": repository, "id": ci.REPOSITORY_ID}, "run_number": 10, "run_attempt": 1,
                 "status": "completed", "conclusion": "success"} for name in ci.REQUIRED]
        mobile = next(run for run in runs if run["name"] == "Mobile artifacts")
        mobile["event"] = "workflow_dispatch"
        ci.validate(runs, sha, repository)
        self.assertNotIn("event=", ci.runs_path(sha, repository))
        self.assertIn("head_sha=" + sha, ci.runs_path(sha, repository))
        for name in ["CI", "Security"]:
            bad = deepcopy(runs)
            next(run for run in bad if run["name"] == name)["event"] = "workflow_dispatch"
            with self.subTest(name=name), self.assertRaises(ValueError):
                ci.validate(bad, sha, repository)
        for change in [{"head_branch": "feature"}, {"head_sha": 'b' * 40},
                       {"head_repository": {"full_name": "someone/else"}},
                       {"status": "in_progress"}, {"conclusion": "failure"}]:
            bad = deepcopy(runs)
            next(run for run in bad if run["name"] == "Mobile artifacts").update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                ci.validate(bad, sha, repository)
        # A failed newer full build cannot fall back to an older success.
        with self.assertRaises(ValueError):
            ci.validate(runs + [dict(mobile, run_number=11, conclusion="failure")], sha, repository)
        # A push failure remains a blocker even if an older manual build passed.
        with self.assertRaises(ValueError):
            ci.validate(runs + [dict(mobile, event="push", run_number=11, conclusion="failure")], sha, repository)

    def test_release_workflow_requires_current_repository_name_and_id(self):
        identity = {"GITHUB_REPOSITORY": ci.REPOSITORY, "GITHUB_REPOSITORY_ID": str(ci.REPOSITORY_ID)}
        with patch.dict(os.environ, identity, clear=True):
            self.assertEqual(ci.workflow_repository(), ci.REPOSITORY)
        for key in identity:
            with self.subTest(key=key), patch.dict(os.environ, {**identity, key: "wrong"}, clear=True):
                with self.assertRaises(ValueError):
                    ci.workflow_repository()

    def test_missing_reviewers_or_weaker_deployment_policy_never_unlocks_credentials(self):
        policy = {"protection_rules": [{"type": "required_reviewers", "prevent_self_review": True,
                    "reviewers": [{"type": "User", "reviewer": {"id": 106110515}}]}],
                  "can_admins_bypass": False, "deployment_branch_policy": {"protected_branches": False, "custom_branch_policies": True}}
        branches = {"branch_policies": [{"name": "main", "type": "branch"}]}
        environment.validate(policy, branches)
        for change in [{"protection_rules": []}, {"can_admins_bypass": True}, {"deployment_branch_policy": None}]:
            with self.assertRaises(ValueError):
                environment.validate(dict(policy, **change), branches)
        weaker = deepcopy(policy)
        weaker["protection_rules"][0]["prevent_self_review"] = False
        with self.assertRaises(ValueError):
            environment.validate(weaker, branches)
        with self.assertRaises(ValueError):
            environment.validate(policy, {"branch_policies": [{"name": "main", "type": "tag"}]})
        with self.assertRaises(ValueError):
            environment.validate(policy, {"branch_policies": branches["branch_policies"] + [{"name": "*", "type": "branch"}]})

    def test_render_config_checks_actual_settings_and_rejects_linked_groups(self):
        values = manifest()
        api = {"type": "web_service", "branch": "main", "repo": ci.REPOSITORY_URL,
               "autoDeploy": "no", "suspended": "not_suspended", "serviceDetails": {"plan": "starter"}}
        runtime = {"SCHEDULER_ENABLED": "false", "RUNTIME_DATABASE_URL": "synthetic-runtime"}
        render.validate_services(values, runtime, api, runtime)
        render.validate_services(values, runtime, dict(api, repo=ci.REPOSITORY_URL + ".git"), runtime)
        for change in [{"serviceDetails": {"plan": "free"}}, {"suspended": "suspended"}, {"autoDeploy": "yes"},
                       {"branch": "feature"}, {"repo": "https://github.com/example/mobility-core"}]:
            with self.assertRaises(ValueError):
                render.validate_services(values, runtime, dict(api, **change), runtime)
        for actual in [dict(runtime, MIGRATION_DATABASE_URL="owner"),
                       dict(runtime, PRODUCTION_WORKER_DATABASE_URL="worker"),
                       dict(runtime, RELEASE_ACTIONS_READ_TOKEN="read"),
                       dict(runtime, PRODUCTION_DATABASE_JSON="database"),
                       dict(runtime, SCHEDULER_ENABLED="true"), {}]:
            with self.assertRaises(ValueError):
                render.validate_services(values, runtime, api, actual)
        targets = {values["render"]["apiServiceId"]}
        render.no_linked_groups([], targets)
        render.no_linked_groups([{"envGroup": {"serviceLinks": [{"id": "srv-unrelated"}]}}], targets)
        with self.assertRaises(ValueError):
            render.no_linked_groups([{"envGroup": {"serviceLinks": [{"id": next(iter(targets))}]}}], targets)

    def test_smoke_checks_revision_legal_pages_and_exact_production_csp(self):
        values, sha = manifest(), 'a' * 40
        template = json.loads((Path(__file__).resolve().parents[2] / "ops/production/ops.template.json").read_text())
        csp = next(h["value"] for h in template["headers"] if h["name"] == "Content-Security-Policy").replace("__API_ORIGIN__", values["apiOrigin"])
        responses = {
            values["apiOrigin"] + "/healthz": (200, {}, b'{}'),
            values["apiOrigin"] + "/readyz": (200, {}, b'{}'),
            values["apiOrigin"] + "/version": (200, {}, json.dumps({"commit": sha}).encode()),
            values["apiOrigin"] + "/docs": (404, {}, b''),
            values["apiOrigin"] + "/docs/json": (404, {}, b''),
            values["opsOrigin"] + "/": (200, {"Content-Security-Policy": csp}, b'Trotxi Operations'),
            values["opsOrigin"] + "/deployment.json": (200, {}, json.dumps({
                "environment": "production", "status": "active", "commit": sha,
                "projectName": "trotxi-ops-prod", "apiOrigin": values["apiOrigin"],
                "opsOrigin": values["opsOrigin"], "googleClientId": values["googleClientId"],
            }).encode()),
        }
        for path in ["terms", "driver-terms", "privacy", "delete-account"]:
            responses[values["publicSiteOrigin"] + "/" + path] = (200, {}, b'<html>Terms Privacy privacy@trotxi.com</html>')
        for path, version in smoke.terms_versions().items():
            responses[values['publicSiteOrigin'] + path] = (200, {}, ('<html>Terms Version ' + version + '</html>').encode())
        smoke.smoke(values, sha, responses.__getitem__)
        for url, response in [
            (values["apiOrigin"] + "/version", (200, {}, b'{"commit":"wrong"}')),
            (values["apiOrigin"] + "/docs", (200, {}, b'API docs')),
            (values["publicSiteOrigin"] + "/privacy", (200, {}, b'<html>homepage</html>')),
            (values["publicSiteOrigin"] + "/terms", (200, {}, b'<html>Terms Version 1999-01-01</html>')),
            (values["opsOrigin"] + "/", (200, {"content-security-policy": "default-src *"}, b'Trotxi Operations')),
            (values["opsOrigin"] + "/deployment.json", (200, {}, b'{"environment":"production","status":"pending"}')),
            (values["opsOrigin"] + "/deployment.json", (200, {}, b'[]')),
        ]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                smoke.smoke(values, sha, dict(responses, **{url: response}).__getitem__)
        metadata_url = values["opsOrigin"] + "/deployment.json"
        original = json.loads(responses[metadata_url][2])
        for field, bad in [("googleClientId", "wrong.apps.googleusercontent.com"),
                           ("apiOrigin", "https://wrong.trotxi.com"), ("commit", "b" * 40)]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                bad_metadata = (200, {}, json.dumps(dict(original, **{field: bad})).encode())
                smoke.check_ops(values, sha, dict(responses, **{metadata_url: bad_metadata}).__getitem__)


if __name__ == "__main__":
    unittest.main()
