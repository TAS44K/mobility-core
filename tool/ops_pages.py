"""Prepare Cloudflare Pages assets for production Ops. Never deploys or handles secrets."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from production_launch import ROOT, load, origin, require

PROJECT = "trotxi-ops-prod"
OPS_ORIGIN = "https://ops.trotxi.com"
TEMPLATE = ROOT / "ops/production/ops.pages.template.json"


def validate(config):
    require(isinstance(config, dict) and config.keys() == load(TEMPLATE).keys(),
            "Use the public Ops Pages template; do not include server credentials.")
    require(type(config["schemaVersion"]) is int and config["schemaVersion"] == 1,
            "Unsupported Ops configuration version.")
    require(config["projectName"] == PROJECT and config["opsOrigin"] == OPS_ORIGIN,
            "Use the approved production Ops project and domain.")
    require(isinstance(config["apiOrigin"], str) and config["apiOrigin"] == config["apiOrigin"].strip() and
            all(32 <= ord(char) < 127 for char in config["apiOrigin"]),
            "Supply the approved production API origin without whitespace or control characters.")
    origin(config["apiOrigin"])
    require(config["apiOrigin"] != OPS_ORIGIN, "API and Ops must use separate origins.")
    client = config["googleClientId"]
    require(isinstance(client, str) and
            re.fullmatch(r"[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com", client) and
            not client.startswith("431341307838-"), "Use a dedicated production Google web client.")
    return config


def headers(api=None):
    if api:
        policy = load(ROOT / "ops/production/ops.template.json")["headers"]
        values = {item["name"]: item["value"].replace("__API_ORIGIN__", api)
                  for item in policy if item["path"] == "/*"}
    else:
        values = {"Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; "
                  "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
                  "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"}
    values.update({"Cache-Control": "no-store, no-transform", "X-Robots-Tag": "noindex, nofollow"})
    result = "/*\n" + "".join(f"  {key}: {value}\n" for key, value in values.items())
    if api:
        # Pages combines matching headers. Detach the general no-store policy
        # before assigning immutable caching to Vite's content-hashed assets.
        result += "/assets/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable, no-transform\n"
    return result


def prepare(output, config=None, *, build=True, root=ROOT, revision=None):
    root, output = Path(root), Path(output)
    if config is not None:
        validate(config)
        if revision is None:
            revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
        require(re.fullmatch(r"[a-f0-9]{40}", revision or ""), "Use an exact reviewed source revision.")
    require(not output.exists(), "Choose a new output directory; existing publications are not overwritten.")
    if config is not None:
        if build:
            # Never inherit a staging Vite setting from the caller's environment.
            env = {key: value for key, value in os.environ.items() if not key.startswith("VITE_")}
            env.update(VITE_API_BASE_URL=config["apiOrigin"], VITE_GOOGLE_CLIENT_ID=config["googleClientId"], VITE_OPS_BUILD="1")
            subprocess.run(["pnpm", "--filter", "@trotxi/ops", "run", "build"], cwd=root, env=env, check=True)
        dist = root / "apps/ops/dist"
        require((dist / "index.html").is_file() and (dist / "assets").is_dir(), "Build Ops before packaging.")
        for path in dist.rglob("*"):
            require(not path.is_symlink() and not path.name.startswith(".") and
                    path.suffix not in {".map", ".pem", ".key"} and path.name not in {"_worker.js", "_routes.json", "404.html"},
                    "Unexpected source map, credential, function or fallback in the Ops output.")
        shutil.copytree(dist, output)
        # Pages serves matching public HTML first, then falls back to index.html
        # for client routes. No root 404.html or catch-all redirect is needed.
        (output / "assets/404.html").write_text("<!doctype html><title>Not found</title>Not found\n")
    else:
        output.mkdir(parents=True)
        (output / "index.html").write_text("""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Trotxi Operations</title><link rel="stylesheet" href="/launch.css"></head>
<body><main><span class="brand">Trotxi</span><p class="label">OPERATIONS</p><h1>Getting ready for launch.</h1>
<p>Production access is not available yet.</p><a href="https://www.trotxi.com/">Visit Trotxi</a></main></body></html>
""")
        (output / "launch.css").write_text("""html{color-scheme:light}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f8f6;color:#102119;font:18px/1.6 system-ui,sans-serif;padding:24px}main{width:100%;max-width:620px;background:white;border:1px solid #dce7df;border-radius:28px;padding:clamp(28px,6vw,64px)}.brand{font-size:36px;font-weight:800;color:#058740}.label{font-size:12px;letter-spacing:.18em;color:#607266;margin-top:32px}h1{font-size:clamp(32px,6vw,44px);line-height:1.15;letter-spacing:-.03em}p{color:#53685b}a{display:inline-block;margin-top:20px;color:#058740;font-weight:600;text-underline-offset:5px}
""")
    (output / "_headers").write_text(headers(config["apiOrigin"] if config else None))
    (output / "robots.txt").write_text("User-agent: *\nDisallow: /\n")
    deployment = {"environment": "production", "status": "active" if config else "pending"}
    if config:
        deployment.update(config, commit=revision)
    (output / "deployment.json").write_text(json.dumps(deployment) + "\n")
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--pending", action="store_true", help="Closed launch page: no API calls, Google scripts or sign-in.")
    mode.add_argument("--config", help="Reviewed public production Ops configuration.")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        prepare(args.output, load(args.config) if args.config else None)
        print(f"Prepared {'active dashboard' if args.config else 'closed launch page'} for {PROJECT} at {args.output}.")
    except Exception:
        raise SystemExit("Ops publication blocked. Check the public configuration, build and new output directory; no configuration values are logged.")
