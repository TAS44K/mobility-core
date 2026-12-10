"""A one-shot release gate. Pending or failed CI blocks deployment; no polling."""
import json
import os
import re
import subprocess

REPOSITORY = "TAS44K/mobility-core"
REPOSITORY_URL = f"https://github.com/{REPOSITORY}"
REPOSITORY_ID = 1266926403
REQUIRED = {"CI", "Security", "Mobile artifacts"}


def workflow_repository():
    if (os.environ.get("GITHUB_REPOSITORY") != REPOSITORY or
            os.environ.get("GITHUB_REPOSITORY_ID") != str(REPOSITORY_ID)):
        raise ValueError("Unexpected repository.")
    return REPOSITORY


def validate(runs, sha, repository):
    for name in REQUIRED:
        matching = [run for run in runs if run.get("name") == name and run.get("head_sha") == sha
                    and (run.get("event") == "push" or
                         (name == "Mobile artifacts" and run.get("event") == "workflow_dispatch"))
                    and run.get("head_branch") == "main"
                    and (run.get("head_repository") or {}).get("full_name") == repository
                    and (run.get("head_repository") or {}).get("id") == REPOSITORY_ID]
        if not matching:
            raise ValueError("Required main workflows are missing.")
        latest = max(matching, key=lambda run: (run.get("run_number", 0), run.get("run_attempt", 0)))
        if latest.get("status") != "completed" or latest.get("conclusion") != "success":
            raise ValueError("Required main workflows have not passed.")


def runs_path(sha, repository):
    # Include explicit full mobile builds for backend-only main commits. The
    # validator still rejects other branches, revisions, repos and PR events.
    return f"repos/{repository}/actions/runs?head_sha={sha}&per_page=100"


if __name__ == "__main__":
    try:
        sha = os.environ["RELEASE_SHA"]
        repository = workflow_repository()
        if not re.fullmatch(r"[0-9a-f]{40}", sha):
            raise ValueError("Invalid release target.")
        response = subprocess.run(["gh", "api", "--paginate", "--slurp",
            runs_path(sha, repository)],
            check=True, capture_output=True, text=True, timeout=30)
        runs = [run for page in json.loads(response.stdout) for run in page["workflow_runs"]]
        validate(runs, sha, repository)
        print("All three complete main workflows passed for the selected commit.")
    except Exception:
        raise SystemExit("Production release blocked: wait for the selected main commit's full CI and Security workflows, plus a successful push or main-dispatched Mobile artifacts run at that exact commit.")
