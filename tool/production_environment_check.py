"""Refuse release credentials when GitHub cannot enforce the approved gate."""
import argparse
import json
import os
import subprocess

ENVIRONMENTS = {"production", "mobile-release", "mobile-production-commuter", "mobile-production-driver"}


def validate(environment, branches):
    reviewers = [rule for rule in environment.get("protection_rules", []) if rule.get("type") == "required_reviewers"]
    if len(reviewers) != 1 or reviewers[0].get("prevent_self_review") is not True:
        raise ValueError("Independent approval is not enforced.")
    identities = reviewers[0].get("reviewers", [])
    if len(identities) != 1 or identities[0].get("type") != "User" or identities[0].get("reviewer", {}).get("id") != 106110515:
        raise ValueError("Unexpected approvers.")
    if environment.get("can_admins_bypass") is not False or environment.get("deployment_branch_policy") != {
            "protected_branches": False, "custom_branch_policies": True}:
        raise ValueError("Unsafe deployment policy.")
    policies = branches.get("branch_policies", [])
    if len(policies) != 1 or policies[0].get("name") != "main" or policies[0].get("type") != "branch":
        raise ValueError("Release must be restricted to the main branch alone.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--environment", required=True, choices=sorted(ENVIRONMENTS))
    args = parser.parse_args()
    try:
        if os.environ.get("GITHUB_REPOSITORY") != "TROTXI/mobility-core":
            raise ValueError("Unexpected repository.")
        base = f"repos/TROTXI/mobility-core/environments/{args.environment}"
        def get(path):
            return json.loads(subprocess.run(["gh", "api", path], check=True, capture_output=True,
                                              text=True, timeout=20).stdout)
        validate(get(base), get(base + "/deployment-branch-policies"))
        print("Release approval and main-only deployment protections verified.")
    except Exception:
        raise SystemExit("Release blocked: GitHub must enforce Godfred's approval, prevent self-approval and bypass, and allow only main. Private repositories may require a paid plan. Keep credentials outside GitHub until protection is available; use the controlled manual release procedure.")
