#!/usr/bin/env python3
"""Create an explicitly experimental, model-specific candidate; no flashing."""
import argparse, hashlib, json, pathlib, tarfile, tempfile, shutil
here=pathlib.Path(__file__).resolve().parent
cfg=json.loads((here/"targets.json").read_text())
p=argparse.ArgumentParser()
p.add_argument("model",choices=cfg["targets"]);p.add_argument("binary",type=pathlib.Path)
p.add_argument("output",type=pathlib.Path)
a=p.parse_args()
a.output.mkdir(parents=True,exist_ok=True)
raw=a.binary.read_bytes()
proof=json.loads(a.binary.with_name("som-build-target.json").read_text())
digest=hashlib.sha256(raw).hexdigest()
expected={"model":a.model,"sdk":cfg["sdk"],"software":cfg["software"],"sdkSha256":cfg["targets"][a.model]["sha256"],"binarySha256":digest}
if proof!=expected:
    raise SystemExit("Binary/model/SDK provenance mismatch; rebuild the exact target")
assert raw[:4]==b"\x7fELF" and raw[5]==1, "Expected little-endian Linux ELF"
arch=40 if cfg["targets"][a.model]["architecture"]=="armhf" else 183
assert int.from_bytes(raw[18:20],"little")==arch,"ELF does not match target CPU"
name=f"notebooks-remarkable-{a.model}-{cfg['software']}-experimental"
with tempfile.TemporaryDirectory() as tmp:
    stage=pathlib.Path(tmp)/name;stage.mkdir()
    shutil.copy2(a.binary,stage/"som-notebooks")
    (stage/"manifest.json").write_text(json.dumps({"status":"experimental-unverified-on-device","target":a.model,"software":cfg["software"],"sdk":cfg["sdk"],"sha256":digest,"sdkSha256":proof["sdkSha256"]},indent=2))
    shutil.copy2(here/"run-candidate.sh",stage/"run-candidate.sh")
    (stage/"run-candidate.sh").chmod(0o755)
    (stage/"som-notebooks").chmod(0o755)
    with tarfile.open(a.output/(name+".tar.gz"),"w:gz") as ar:ar.add(stage,arcname=name)
print(a.output/(name+".tar.gz"))
