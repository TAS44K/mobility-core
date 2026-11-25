"""Reserve a shared build number before the signing matrix, without store uploads.

Run only on main in the manually approved mobile-release environment. The floor
must be checked against BOTH store consoles before enabling the workflow.
Reserved numbers are burned even when packaging fails, including reruns.
"""

import json
import os
import re
import subprocess
from pathlib import Path

from mobile_artifacts import check_version, require


def reserve(number, version, floor, repo, sha):
    check_version(number, version)
    require(re.fullmatch(r"[0-9]{1,4}", floor), "Set the verified store build-number floor first (0 for new listings).")
    require(re.fullmatch(r"[a-f0-9]{40}", sha), "Select the full reviewed commit.")
    result = subprocess.run(["gh", "api", "--hostname", "github.com", f"repos/{repo}/git/matching-refs/tags/mobile-build-"],
                            check=True, capture_output=True)
    refs = json.loads(result.stdout)
    used = [int(floor)]
    for ref in refs:
        match = re.fullmatch(r"refs/tags/mobile-build-([1-9][0-9]{0,3})", ref["ref"])
        require(match, "Unexpected build reservation tag; inspect before releasing.")
        used.append(int(match[1]))
    require(int(number) > max(used), "Build number must exceed every reserved or store-used number.")
    payload = json.dumps({"ref": f"refs/tags/mobile-build-{number}", "sha": sha}).encode()
    subprocess.run(["gh", "api", "--hostname", "github.com", "--method", "POST", f"repos/{repo}/git/refs", "--input", "-"],
                   input=payload, check=True, capture_output=True)


def main():
    require(os.environ.get("GITHUB_REF") == "refs/heads/main" and
            os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch" and
            os.environ.get("GITHUB_RUN_ATTEMPT") == "1", "Start a new manual release run on main.")
    number = os.environ["BUILD_NUMBER"]
    reserve(number, os.environ["VERSION_NAME"], os.environ.get("MOBILE_STORE_BUILD_FLOOR", ""),
            os.environ.get("GITHUB_REPOSITORY", ""), os.environ.get("GITHUB_SHA", ""))
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as output:
        output.write(f"number={number}\n")
    print(f"Reserved mobile build {number}. Never reuse this number, even if packaging fails.")


if __name__ == "__main__":
    try:
        main()
    except ValueError as error:
        raise SystemExit(str(error))
    except Exception:
        raise SystemExit("Build reservation failed. No signed build may proceed.")
