"""Download pinned model components only while constructing the image."""
import hashlib
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).parent
MODEL_ROOT = Path(os.environ.get("LTX25_MODEL_ROOT", "/opt/models/LTX-2.5"))


def verify(entry, path, full=False):
    if not path.is_file() or path.stat().st_size != entry["size"]:
        raise RuntimeError("Incomplete baked component: " + entry["group"])
    if full:
        digest = hashlib.sha256()
        with path.open("rb") as source:
            for block in iter(lambda: source.read(8 * 1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != entry["sha256"]:
            raise RuntimeError("Baked component checksum mismatch: " + entry["group"])


def verify_all(full=False):
    entries = json.loads((ROOT / "weights.lock.json").read_text())["files"]
    for entry in entries:
        verify(entry, MODEL_ROOT / entry["target"], full)
    return len(entries)


if __name__ == "__main__":
    try:
        if sys.argv[1] == "verify":
            print("Verified baked components:", verify_all("--full" in sys.argv))
        else:
            from huggingface_hub import hf_hub_download
            token = Path("/run/secrets/hf_token").read_text().strip()
            entries = [e for e in json.loads((ROOT / "weights.lock.json").read_text())["files"] if e["group"] == sys.argv[1]]
            if not entries:
                raise RuntimeError("Unknown component group")
            for entry in entries:
                path = Path(hf_hub_download(entry["repo"], entry["path"], revision=entry["revision"], local_dir=MODEL_ROOT, token=token))
                verify(entry, path, full=True)
                print("Baked verified component", entry["group"], entry["size"], flush=True)
    except Exception as error:
        print("Build component failed:", type(error).__name__, file=sys.stderr)
        sys.exit(1)
