"""Read-only, explicit post-deployment checks. No accounts, sends or charges."""
import argparse
import json
import os
import re
from pathlib import Path
import urllib.error
import urllib.request
from production_launch import load, validate


def terms_versions(root=None):
    root = root or Path(__file__).resolve().parents[1]
    backend = (root / 'services/api-next/src/auth/terms.ts').read_text()
    client = (root / 'apps/trotxi_client/lib/public_information.dart').read_text()
    commuter = re.search(r"currentCommuterTermsVersion = '(\d{4}-\d{2}-\d{2})'", backend).group(1)
    driver = re.search(r"currentDriverTermsVersion = '(\d{4}-\d{2}-\d{2})'", backend).group(1)
    app = re.search(r"currentTermsVersion = '(\d{4}-\d{2}-\d{2})'", client).group(1)
    if app != commuter:
        raise ValueError('App and server terms versions differ.')
    return {"/terms": commuter, "/driver-terms": driver}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url):
    opener = urllib.request.build_opener(NoRedirect)
    try:
        identified_request = urllib.request.Request(url, headers={"User-Agent": "Trotxi-Production-Smoke/1.0"})
        with opener.open(identified_request, timeout=20) as response:
            body = response.read(512_001)
            if len(body) > 512_000:
                raise ValueError("Response too large.")
            return response.status, response.headers, body
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return 404, error.headers, b""
        raise


def check_ops(manifest, sha=None, fetch=request):
    api, ops = manifest["apiOrigin"], manifest["opsOrigin"]
    status, headers, body = fetch(ops + "/")
    csp = next((value for key, value in headers.items() if key.lower() == "content-security-policy"), "")
    expected = load(Path(__file__).resolve().parents[1] / "ops/production/ops.template.json")
    expected_csp = next(item["value"] for item in expected["headers"] if item["name"] == "Content-Security-Policy").replace("__API_ORIGIN__", api)
    if status != 200 or b"Trotxi Operations" not in body or csp != expected_csp:
        raise ValueError("Ops document or production CSP check failed.")
    status, _, body = fetch(ops + "/deployment.json")
    deployed = json.loads(body)
    expected = {"environment": "production", "status": "active", "projectName": "trotxi-ops-prod",
                "apiOrigin": api, "opsOrigin": ops, "googleClientId": manifest["googleClientId"]}
    if sha:
        expected["commit"] = sha
    if status != 200 or not isinstance(deployed, dict) or any(deployed.get(key) != value for key, value in expected.items()):
        raise ValueError("Ops production configuration or revision differs from the approved release.")


def smoke(manifest, sha, fetch=request):
    if not re.fullmatch(r"[a-f0-9]{40}", sha or ""):
        raise ValueError("Expected an exact release commit.")
    api, ops, site = (manifest[key] for key in ["apiOrigin", "opsOrigin", "publicSiteOrigin"])
    versions = terms_versions()
    for path in ["/healthz", "/readyz"]:
        status, _, _ = fetch(api + path)
        if status != 200:
            raise ValueError("API health check failed.")
    status, _, body = fetch(api + "/version")
    if status != 200 or json.loads(body).get("commit") != sha:
        raise ValueError("The intended commit is not live.")
    for path in ["/docs", "/docs/json"]:
        if fetch(api + path)[0] != 404:
            raise ValueError("Production API documentation is exposed.")
    for path, expected in [("/terms", b"Terms"), ("/driver-terms", b"Terms"),
                           ("/privacy", b"Privacy"), ("/delete-account", b"privacy@trotxi.com")]:
        status, _, body = fetch(site + path)
        if status != 200 or expected not in body or b"<html" not in body.lower():
            raise ValueError("Public legal page check failed.")
        if path in versions:
            published = re.search(rb'Version\s+(\d{4}-\d{2}-\d{2})', body)
            if not published or published.group(1).decode() != versions[path]:
                raise ValueError('Published terms and app/server acceptance versions differ.')
    check_ops(manifest, sha, fetch)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    args = parser.parse_args()
    try:
        smoke(validate(load(args.manifest)), os.environ.get("RELEASE_SHA"))
        print("Read-only production checks passed. Real-device, delivery, backup and service-day acceptance remain separate.")
    except Exception:
        raise SystemExit("Production smoke checks failed. Inspect readiness, revision, legal pages and Ops headers; no response bodies are logged.")
