"""Create a NEW environment's purpose keys privately. Never rotate an existing deployment."""
import argparse
import base64
import json
import os
import secrets
import uuid
from pathlib import Path

KEYS = ["ACCESS_SECRET", "CURSOR_SECRET", "PIN_SECRET", "CREDENTIAL_REPLAY_KEY",
        "PROVIDER_ENCRYPTION_KEY", "BOARDING_PROOF_KEY", "DEVICE_KEY", "PAYSTACK_EVIDENCE_KEY",
        "ERASURE_JOURNAL_KEY"]


def create(path):
    path = Path(path)
    root = Path(__file__).resolve().parents[1]
    if not path.is_absolute() or path.resolve().is_relative_to(root) or path.is_symlink():
        raise ValueError("Use a private absolute path outside the repository.")
    # No overwrite, no stdout and no provider/secret-system mutation.
    values = {key: base64.b64encode(secrets.token_bytes(32)).decode() for key in KEYS}
    values.update(MAINTENANCE_USER_ID=str(uuid.uuid4()), ERASURE_JOURNAL_NAMESPACE=str(uuid.uuid4()))
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as stream:
        json.dump(values, stream, indent=2)
        stream.write("\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    try:
        create(args.output)
        print("New environment keys saved privately. Back them up securely before use; never regenerate to repair a deployment.")
    except Exception:
        raise SystemExit("Key creation refused. Choose a new private file outside the repository.")
