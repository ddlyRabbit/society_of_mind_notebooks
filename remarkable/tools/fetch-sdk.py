#!/usr/bin/env python3
"""Fetch and check the pinned official x86_64 SDK, without installing it."""
import argparse, hashlib, json, pathlib, urllib.request
here = pathlib.Path(__file__).resolve().parent
cfg = json.loads((here / "targets.json").read_text())
p = argparse.ArgumentParser()
p.add_argument("model", choices=cfg["targets"])
p.add_argument("output", type=pathlib.Path)
a = p.parse_args()
name = f"remarkable-production-image-{cfg['sdk']}-{a.model}-public-{cfg['host']}-toolchain.sh"
u = f"https://storage.googleapis.com/remarkable-codex-toolchain/{cfg['software']}/{name}"
a.output.mkdir(parents=True, exist_ok=True)
target = a.output / name
scratch = target.with_suffix(".partial")
digest = hashlib.sha256()
with urllib.request.urlopen(u, timeout=120) as response, scratch.open("wb") as f:
    while data := response.read(1024 * 1024):
        digest.update(data)
        f.write(data)
if digest.hexdigest() != cfg["targets"][a.model]["sha256"]:
    scratch.unlink()
    raise SystemExit("Official SDK checksum did not match pinned SDK")
scratch.replace(target)
print(target)
