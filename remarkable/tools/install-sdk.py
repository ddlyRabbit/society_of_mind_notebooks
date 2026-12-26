#!/usr/bin/env python3
"""Install only the exact known, official SDK in a fresh user-owned directory."""
import argparse, hashlib, json, pathlib, subprocess
cfg=json.loads((pathlib.Path(__file__).resolve().parent/"targets.json").read_text())
p=argparse.ArgumentParser()
p.add_argument("model", choices=cfg["targets"]); p.add_argument("installer", type=pathlib.Path); p.add_argument("destination",type=pathlib.Path)
a=p.parse_args()
assert not a.destination.exists(), "Choose a fresh SDK directory"
with a.installer.open("rb") as f: actual=hashlib.file_digest(f,"sha256").hexdigest()
assert actual==cfg["targets"][a.model]["sha256"], "SDK digest mismatch"
subprocess.run(["bash",str(a.installer.resolve()),"-y","-d",str(a.destination.resolve())],check=True)
(a.destination/".som-sdk-target.json").write_text(json.dumps({"model":a.model,"sha256":actual,"sdk":cfg["sdk"]}))
