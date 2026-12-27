"""Run in installer/. Package only SDK-proven rm1 and rm2 candidates."""
import argparse
import base64
import hashlib
import json
import os
import plistlib
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import zipfile

import macsign

parser = argparse.ArgumentParser()
parser.add_argument("inputs", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--stable", type=int)
args = parser.parse_args()
out = args.output.resolve()
out.mkdir(parents=True, exist_ok=False)
cfg = json.loads(Path("../tools/targets.json").read_text())
key = None
public = ""
if args.stable:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    seed = os.environ.pop("REMARKABLE_SIGNING_SEED")
    key = Ed25519PrivateKey.from_private_bytes(base64.b64decode(seed, validate=True))
    public = key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def compile_go(dest, system, arch, tablet=False):
    flags = f"-s -w -X main.build={args.stable or 0} -X main.publicKey={public}"
    if system=="windows":
        flags += " -H=windowsgui"
    subprocess.run(["go", "build", "-trimpath", "-ldflags", flags,
                    "-tags", "tablet" if tablet else "desktop", "-o", dest, "."],
                   cwd=src, check=True, env=dict(os.environ, GOOS=system,
                   GOARCH=arch, GOARM="7", CGO_ENABLED="0"))


with tempfile.TemporaryDirectory() as tmp:
    src = Path(tmp)
    for name in ["go.mod", "go.sum", "gui.go", "setup.html", "channel.go", "desktop.go", "tablet.go", "shortcut.go"]:
        shutil.copy(name, src)
    kit = src / "kit"
    kit.mkdir()
    (kit / "README").write_text("Notebooks USB")
    payload = out if key else kit
    for model in ["rm1", "rm2"]:
        name = f"notebooks-remarkable-{model}-{cfg['software']}-experimental"
        with tarfile.open(args.inputs / (name + ".tar.gz")) as package:
            meta = json.load(package.extractfile(name + "/manifest.json"))
            data = package.extractfile(name + "/som-notebooks").read()
        if (meta["target"], meta["sdk"], meta["software"], meta["sdkSha256"], meta["sha256"]) != (
                model, cfg["sdk"], cfg["software"], cfg["targets"][model]["sha256"], sha(data)):
            raise ValueError("Incorrect SDK, model or checksum")
        (payload / model).write_bytes(data)
    compile_go(payload / "launcher", "linux", "arm", True)
    for label, system, arch in [("Mac-Apple-Silicon", "darwin", "arm64"),
                                ("Mac-Intel", "darwin", "amd64"),
                                ("Windows-x64", "windows", "amd64"),
                                ("Ubuntu-x64", "linux", "amd64")]:
        binary = src / ("Notebooks-USB.exe" if system == "windows" else "Notebooks-USB")
        compile_go(binary, system, arch)
        prefix = "Notebooks" if key else "Trial-Notebooks"
        with zipfile.ZipFile(out / f"{prefix}-{label}.zip", "w", zipfile.ZIP_DEFLATED) as z:
            z.write("START-HERE.txt")
            z.write("LICENSE-Go.txt")
            if system == "darwin":
                bundle = "Notebooks Setup.app/Contents/"
                info = plistlib.dumps(dict(
                    CFBundleName="Notebooks Setup", CFBundleExecutable=binary.name,
                    CFBundleIdentifier="co.societyofmind.notebooks.usb",
                    CFBundlePackageType="APPL", CFBundleVersion=str(args.stable or 1),
                    CFBundleShortVersionString="1.0." + str(args.stable or 0),
                    LSUIElement=True, NSLocalNetworkUsageDescription="Connect to your reMarkable over its USB network."))
                if arch == "arm64":
                    sealed = macsign.resources()
                    binary.write_bytes(macsign.sign(binary.read_bytes(), "co.societyofmind.notebooks.usb", info, sealed))
                    z.writestr(bundle + "_CodeSignature/CodeResources", sealed)
                z.write(binary, bundle + "MacOS/" + binary.name)
                z.writestr(bundle + "Info.plist", info)
            else:
                z.write(binary, binary.name)

files = {p.name: sha(p.read_bytes()) for p in sorted(out.iterdir())}
(out / "SHA256SUMS").write_text("".join(f"{h}  {name}\n" for name, h in files.items()))
if key:
    raw = json.dumps(dict(Build=args.stable, OS=cfg["sdk"], Files=files)).encode()
    (out / "stable.json").write_text(json.dumps(dict(
        Payload=base64.b64encode(raw).decode(),
        Signature=base64.b64encode(key.sign(raw)).decode())))
