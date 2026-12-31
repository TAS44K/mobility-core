"""Prepare public production inputs. Never creates services or handles server keys."""
import argparse
import ipaddress
import json
import re
from pathlib import Path
from urllib.parse import urlsplit
from production_ci_gate import REPOSITORY_URL

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "ops/production/manifest.template.json"
APPS = {"commuter": "com.trotxi.trotxiCommuter", "driver": "com.trotxi.trotxiDriver"}
START = "  // BEGIN GENERATED PRODUCTION POLICY"
END = "  // END GENERATED PRODUCTION POLICY"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate JSON field.")
        result[key] = value
    return result


def load(path):
    return json.loads(Path(path).read_text(), object_pairs_hook=unique_object)


def shape(value, example, path="manifest"):
    require(isinstance(value, dict) and value.keys() == example.keys(),
            f"Unexpected or missing fields in {path}; use the template and exclude server secrets.")
    for key, expected in example.items():
        item = value[key]
        if isinstance(expected, dict):
            shape(item, expected, f"{path}.{key}")
        elif key == "schemaVersion":
            require(type(item) is int and item == 1, "Unsupported manifest version.")
        else:
            require(isinstance(item, str) and item and item.strip() == item and
                    all(ord(char) >= 32 and ord(char) != 127 for char in item),
                    f"Fill {path}.{key} with the real production value.")


def hostname(value):
    require(re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", value) and
            "." in value and all(label and len(label) <= 63 for label in value.split(".")),
            "Use a public production hostname.")
    try:
        ipaddress.ip_address(value)
    except ValueError:
        pass
    else:
        raise ValueError("Use a DNS hostname, not a literal database or service IP.")
    require(not any(word in value for word in ["staging", "localhost", "d8sugvv7f7vs73bifff0"])
            and not value.endswith((".invalid", ".test", ".example", ".localhost", ".local")),
            "Production cannot use staging, local or placeholder hosts.")


def origin(value):
    parsed = urlsplit(value)
    require(parsed.scheme == "https" and parsed.netloc == parsed.hostname and
            not parsed.path and not parsed.query and not parsed.fragment,
            "Use a bare public HTTPS origin without ports, paths or credentials.")
    hostname(parsed.hostname)


def validate(manifest):
    template = load(TEMPLATE)
    if (isinstance(manifest, dict) and isinstance(manifest.get("database"), dict)
            and "runtimeHost" in manifest["database"]):
        template["database"]["runtimeHost"] = None
    shape(manifest, template)
    for field in ["apiOrigin", "opsOrigin", "publicSiteOrigin"]:
        origin(manifest[field])
    require(len({manifest[field] for field in ["apiOrigin", "opsOrigin", "publicSiteOrigin"]}) == 3,
            "Use separate API, Ops and public legal origins.")
    require(re.fullmatch(r"production-[a-z0-9-]{1,48}", manifest["realm"]),
            "Use a dedicated production-* session realm.")
    require(re.fullmatch(r"[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com", manifest["googleClientId"])
            and not manifest["googleClientId"].startswith("431341307838-"),
            "Use the approved production Google web client.")
    render = manifest["render"]
    require(re.fullmatch(r"srv-[a-z0-9]{16,32}", render["apiServiceId"]) and
            render["apiServiceId"] not in {"srv-d8suhkn7f7vs73bigd40", "srv-daqu7obncjis73bdki4g"},
            "Supply the production Render API service ID.")
    require(manifest["opsOrigin"] == "https://ops.trotxi.com", "Use the approved Cloudflare Ops domain.")
    require(render["region"] in {"frankfurt", "oregon", "ohio", "virginia", "singapore"},
            "Select a supported Render region.")
    require(render["apiPlan"] in {"starter", "standard", "pro"}, "Choose an always-on API plan.")
    db = manifest["database"]
    hostname(db["host"])
    if "runtimeHost" in db:
        private = db["runtimeHost"]
        require(re.fullmatch(r"dpg-[a-z0-9]{16,32}-[a-z]", private) and
                db["host"] == f"{private}.{render['region']}-postgres.render.com",
                "Runtime host must match the approved regional Render database.")
    require(re.fullmatch(r"[a-z][a-z0-9_]{0,62}", db["name"]), "Invalid database name.")
    require(re.fullmatch(r"[a-z][a-z0-9_]{0,62}", db["ownerRole"]), "Invalid database owner role.")
    require(len({db[key] for key in ["ownerRole", "runtimeRole", "workerRole"]}) == 3,
            "Installer, API and worker require distinct database logins.")
    require(all(re.fullmatch(r"trotxi_runtime_[a-z0-9_]{1,40}", db[key])
                for key in ["runtimeRole", "workerRole"]), "Use dedicated restricted runtime roles.")
    firebase = manifest["firebase"]
    require(re.fullmatch(r"[a-z][a-z0-9-]{4,28}[a-z0-9]", firebase["projectId"])
            and firebase["projectId"] != "trotxi-501218" and "staging" not in firebase["projectId"],
            "Use an isolated production Firebase project.")
    require(re.fullmatch(r"[1-9][0-9]{5,19}", firebase["senderId"])
            and firebase["senderId"] != "431341307838", "Use the production Firebase sender.")
    app_ids = []
    for settings in firebase["apps"].values():
        for platform in ["android", "ios"]:
            app_id = settings[platform + "AppId"]
            require(re.fullmatch(r"1:" + firebase["senderId"] + ":" + platform + r":[a-f0-9]{8,64}", app_id),
                    "Firebase app IDs must match the production sender and platform.")
            require(re.fullmatch(r"AIza[0-9A-Za-z_-]{35}", settings[platform + "ApiKey"]),
                    "Supply public Firebase client API keys, never Admin credentials.")
            app_ids.append(app_id)
    require(len(set(app_ids)) == 4, "Each app and platform needs its own Firebase app ID.")
    return manifest


def mobile_config(manifest, app):
    firebase = manifest["firebase"]
    settings = firebase["apps"][app]
    return {
        "APP_ENVIRONMENT": "production", "API_BASE_URL": manifest["apiOrigin"],
        "PUBLIC_SITE_URL": manifest["publicSiteOrigin"], "API_SESSION_REALM": manifest["realm"],
        "FIREBASE_PROJECT_ID": firebase["projectId"], "FIREBASE_SENDER_ID": firebase["senderId"],
        "FIREBASE_ANDROID_APP_ID": settings["androidAppId"], "FIREBASE_ANDROID_API_KEY": settings["androidApiKey"],
        "FIREBASE_IOS_APP_ID": settings["iosAppId"], "FIREBASE_IOS_API_KEY": settings["iosApiKey"],
        "FIREBASE_IOS_BUNDLE_ID": APPS[app],
    }


def firebase_android(manifest, app):
    firebase = manifest["firebase"]
    settings = firebase["apps"][app]
    return {
        "project_info": {"project_number": firebase["senderId"], "project_id": firebase["projectId"]},
        "client": [{"client_info": {"mobilesdk_app_id": settings["androidAppId"],
                                    "android_client_info": {"package_name": "com.trotxi.trotxi_" + app}},
                    "api_key": [{"current_key": settings["androidApiKey"]}]}],
        "configuration_version": "1",
    }


def policy(manifest):
    def literal(value):
        return "'" + value.replace("\\", "\\\\").replace("'", "\\'").replace("$", r"\$") + "'"
    firebase = manifest["firebase"]
    lines = ["  'production': MobileEnvironmentPolicy("]
    for field, value in [("apiOrigin", manifest["apiOrigin"]), ("publicSiteOrigin", manifest["publicSiteOrigin"]),
                         ("realm", manifest["realm"]), ("firebaseProject", firebase["projectId"]),
                         ("firebaseSender", firebase["senderId"])]:
        lines.append(f"    {field}: {literal(value)},")
    lines.append("    firebaseApps: {")
    for app, bundle in APPS.items():
        settings = firebase["apps"][app]
        lines.extend([f"      'trotxi_{app}': MobileFirebaseAppPolicy(",
                      f"        iosBundleId: {literal(bundle)},",
                      f"        iosAppId: {literal(settings['iosAppId'])},",
                      f"        iosApiKey: {literal(settings['iosApiKey'])},", "      ),"])
    return "\n".join(lines + ["    },", "  ),"])


def generate(manifest, destination):
    validate(manifest)
    destination = Path(destination)
    require(not destination.exists(), "Output directory already exists; refusing to overwrite it.")
    destination.mkdir(mode=0o700, parents=True)
    def write(name, value):
        path = destination / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value, indent=2) + "\n" if not isinstance(value, str) else value)
    for app in APPS:
        write(f"{app}/production.json", mobile_config(manifest, app))
        write(f"{app}/google-services.json", firebase_android(manifest, app))
    write("mobile-policy.dart.txt", policy(manifest) + "\n")
    write("manifest.json", manifest)
    # A separate generated blueprint is never picked up by the root staging sync.
    runtime = runtime_template(manifest)
    secret_names = [key for key, value in runtime.items() if value == ""]
    env_vars = [{"key": key, "value": value} for key, value in runtime.items() if value != ""]
    env_vars += [{"key": key, "sync": False} for key in secret_names]
    ops = load(ROOT / "ops/production/ops.pages.template.json")
    ops.update(apiOrigin=manifest["apiOrigin"], googleClientId=manifest["googleClientId"])
    write("ops.pages.json", ops)
    write("render.production.json", {"services": [{
        "type": "web", "name": "trotxi-api-prod", "runtime": "docker", "branch": "main",
        "repo": REPOSITORY_URL, "dockerfilePath": "services/api-next/Dockerfile",
        "dockerContext": ".", "plan": manifest["render"]["apiPlan"], "region": manifest["render"]["region"],
        "healthCheckPath": "/readyz", "autoDeploy": False, "envVars": env_vars,
    }]})
    write("runtime.template.json", runtime)
    write("ops.env.public", f"VITE_API_BASE_URL={manifest['apiOrigin']}\nVITE_GOOGLE_CLIENT_ID={manifest['googleClientId']}\nVITE_OPS_BUILD=1\n")


def runtime_template(manifest):
    settings = {"NODE_ENV": "production", "DEPLOYMENT_ENVIRONMENT": "production",
                "RUNTIME_DATABASE_URL": "", "POOL_SIZE": "8", "SCHEDULER_ENABLED": "false",
                "MAINTENANCE_USER_ID": "", "AUTH_PROVIDERS": "google", "ALLOW_LIVE_PAYMENTS": "no",
                "GOOGLE_CLIENT_ID": manifest["googleClientId"], "OPS_ORIGIN": manifest["opsOrigin"],
                "ACCESS_ISSUER": manifest["realm"], "ACCESS_AUDIENCE": "trotxi-clients",
                "TRUST_PROXY": "loopback, linklocal, uniquelocal", "OPERATIONS_EMAIL": "info@trotxi.com",
                "MAP_TILES_URL": "https://tiles.trotxi.com/ghana.pmtiles",
                "MAP_STYLE_URL": "https://tiles.trotxi.com/style.light.json",
                "MAP_STYLE_DARK_URL": "https://tiles.trotxi.com/style.dark.json"}
    for name in ["ACCESS_SECRET", "CURSOR_SECRET", "PIN_SECRET", "CREDENTIAL_REPLAY_KEY",
                 "PROVIDER_ENCRYPTION_KEY", "BOARDING_PROOF_KEY", "DEVICE_KEY", "PAYSTACK_EVIDENCE_KEY",
                 "PAYSTACK_SECRET_KEY", "RESEND_API_KEY", "FIREBASE_SERVICE_ACCOUNT", "MNOTIFY_API_KEY",
                 "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME",
                 "ERASURE_JOURNAL_ACCOUNT_ID", "ERASURE_JOURNAL_ACCESS_KEY_ID", "ERASURE_JOURNAL_SECRET_ACCESS_KEY",
                 "ERASURE_JOURNAL_BUCKET", "ERASURE_JOURNAL_NAMESPACE", "ERASURE_JOURNAL_KEY",
                 "OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_HEADERS"]:
        settings[name] = ""
    return settings


def install_policy(manifest, root=ROOT):
    validate(manifest)
    path = Path(root) / "apps/trotxi_client/lib/mobile_build_config.dart"
    content = path.read_text()
    require(content.count(START) == 1 and content.count(END) == 1, "Policy markers are missing or ambiguous.")
    before, rest = content.split(START)
    _, after = rest.split(END)
    require(not rest.split(END)[0].strip(), "Production policy already exists; review changes manually.")
    path.write_text(before + START + "\n" + policy(manifest) + "\n" + END + after)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["validate", "generate", "install-mobile-policy"])
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--output")
    args = parser.parse_args()
    try:
        manifest = validate(load(args.manifest))
        if args.command == "generate":
            require(args.output, "Choose a new output directory outside version control.")
            generate(manifest, args.output)
        elif args.command == "install-mobile-policy":
            install_policy(manifest)
        print("Production public configuration prepared. No services or credentials changed.")
    except Exception:
        # Avoid echoing malformed source: the operator may have pasted a server key.
        raise SystemExit("Production preparation refused. Fill the public manifest exactly; exclude server credentials and staging values.")


if __name__ == "__main__":
    main()
