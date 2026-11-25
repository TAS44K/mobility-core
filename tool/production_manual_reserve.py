"""Owner-run build reservation for the controlled manual release path, no signing."""
import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from production_ci_gate import validate, runs_path
from reserve_mobile_build import reserve
from mobile_artifacts import check_version

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = "TROTXI/mobility-core"


def capture(args):
    if args[:2] == ["gh", "api"]:
        args = [*args[:2], "--hostname", "github.com", *args[2:]]
    return subprocess.run(args, cwd=ROOT, check=True, capture_output=True, text=True, timeout=30).stdout.strip()


def check_owner_checkout():
    if any(os.environ.get(key) for key in ["CI", "GITHUB_ACTIONS", "GITHUB_RUN_ID", "GITHUB_EVENT_NAME"]):
        raise ValueError("The owner-run path is local only; CI must use protected release environments.")
    owner = json.loads(capture(["gh", "api", "user"]))
    if owner.get("id") != 106110515:
        raise ValueError("Godfred must authorize the manual release using his own account.")
    remote = capture(["git", "remote", "get-url", "origin"])
    if remote not in ["https://github.com/TROTXI/mobility-core.git", "https://github.com/TROTXI/mobility-core", "git@github.com:TROTXI/mobility-core.git"]:
        raise ValueError("Unexpected repository checkout.")
    if capture(["git", "status", "--porcelain", "--untracked-files=normal"]):
        raise ValueError("Use a clean release checkout without unreviewed source.")
    sha = capture(["git", "rev-parse", "HEAD"])
    tip = capture(["git", "ls-remote", "origin", "refs/heads/main"]).split()
    if not re.fullmatch(r"[a-f0-9]{40}", sha) or len(tip) != 2 or tip[0] != sha:
        raise ValueError("Use the current reviewed main commit.")
    pages = json.loads(capture(["gh", "api", "--paginate", "--slurp",
        runs_path(sha, REPOSITORY)]))
    validate([run for page in pages for run in page["workflow_runs"]], sha, REPOSITORY)
    return sha


def check_reserved_package(number, version):
    """Authorize one local package without reserving or changing any remote state."""
    check_version(number, version)
    sha = check_owner_checkout()
    ref = f"refs/tags/mobile-build-{number}"
    reservation = json.loads(capture(["gh", "api",
        f"repos/{REPOSITORY}/git/ref/tags/mobile-build-{number}"]))
    if (reservation.get("ref") != ref or
            reservation.get("object", {}).get("type") != "commit" or
            reservation.get("object", {}).get("sha") != sha):
        raise ValueError("The build number must already be reserved at this exact main commit.")
    return sha


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--number", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--verified-store-floor", required=True)
    args = parser.parse_args()
    try:
        sha = check_owner_checkout()
        reserve(args.number, args.version, args.verified_store_floor, REPOSITORY, sha)
        print(f"Reserved mobile build {args.number} at the verified main commit. This number is burned even if packaging fails. No signing or upload started.")
    except Exception:
        raise SystemExit("Manual reservation refused. Check the owner identity, clean current-main checkout, complete CI and both stores' build history. If a request was interrupted, inspect reservation tags before trying a new number.")


if __name__ == "__main__":
    main()
