"""Read Render configuration before migration/deploy. Never changes a service."""
import argparse
import json
import os
import urllib.request
from production_launch import load, validate
from production_smoke import NoRedirect


def validate_services(manifest, runtime, api, api_values, ops, ops_values):
    for service, expected_type in [(api, "web_service"), (ops, "static_site")]:
        if service.get("type") != expected_type or service.get("branch") != "main" or \
           service.get("repo", "").removesuffix(".git").lower() != "https://github.com/trotxi/mobility-core" or \
           service.get("autoDeploy") not in [False, "no"] or service.get("suspended") != "not_suspended":
            raise ValueError("Service identity, deployment policy or hosting status mismatch.")
    expected_plan = manifest["render"]["apiPlan"]
    plans = {"starter": {"starter", "0.5c-512mb"}, "standard": {"standard", "1c-2g"}, "pro": {"pro", "2c-4g"}}
    if api.get("serviceDetails", {}).get("plan") not in plans[expected_plan]:
        raise ValueError("Always-on compute has not been configured as approved.")
    for key, expected in runtime.items():
        if not isinstance(expected, str) or api_values.get(key) != expected:
            raise ValueError("Runtime settings differ from the private approved file.")
    forbidden = {"MIGRATION_DATABASE_URL", "DATABASE_URL", "JWT_SECRET", "PRODUCTION_WORKER_DATABASE_URL", "RENDER_API_KEY"}
    if forbidden.intersection(api_values) or any(key.startswith("REPLACEMENT_") for key in api_values):
        raise ValueError("Installer or legacy credentials are present on the API.")
    for key, expected in {"VITE_API_BASE_URL": manifest["apiOrigin"], "VITE_GOOGLE_CLIENT_ID": manifest["googleClientId"], "VITE_OPS_BUILD": "1"}.items():
        if ops_values.get(key) != expected:
            raise ValueError("Ops build settings differ from the approved manifest.")


def get(path):
    request = urllib.request.Request("https://api.render.com/v1/" + path,
        headers={"Authorization": "Bearer " + os.environ["RENDER_API_KEY"]})
    with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as response:
        raw = response.read(1_048_577)
        if len(raw) > 1_048_576:
            raise ValueError("Provider response too large.")
        return json.loads(raw)


def env_values(service):
    records = get(f"services/{service}/env-vars?limit=100")
    # The runtime has fewer than 100 settings. Refuse a truncated page rather than
    # silently ignoring a hidden owner credential or legacy override.
    if not isinstance(records, list) or len(records) >= 100:
        raise ValueError("Unexpected environment inventory.")
    values = {}
    for record in records:
        item = record["envVar"]
        if item["key"] in values:
            raise ValueError("Duplicate environment variable.")
        values[item["key"]] = item["value"]
    return values


def no_linked_groups(groups, services):
    if not isinstance(groups, list) or len(groups) >= 100:
        raise ValueError("Incomplete environment-group inventory.")
    for record in groups:
        links = record["envGroup"]["serviceLinks"]
        if not isinstance(links, list):
            raise ValueError("Unknown environment-group linkage.")
        for link in links:
            service = link.get("id") if isinstance(link, dict) else None
            if not isinstance(service, str) or not service.startswith("srv-"):
                raise ValueError("Cannot prove which service inherits this environment group.")
            if service in services:
                raise ValueError("Production must use directly configured, fully inspected settings.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--runtime-file", required=True)
    args = parser.parse_args()
    try:
        manifest = validate(load(args.manifest))
        runtime = load(args.runtime_file)
        api, ops = (manifest["render"][key] for key in ["apiServiceId", "opsServiceId"])
        no_linked_groups(get("env-groups?limit=100"), {api, ops})
        validate_services(manifest, runtime, get("services/" + api), env_values(api), get("services/" + ops), env_values(ops))
        print("Render targets, always-on hosting and production configuration match. No settings changed.")
    except Exception:
        raise SystemExit("Production deployment blocked: Render services and settings must match the approved inputs before migrations. No provider values are logged.")
