#!/usr/bin/env bash
set -euo pipefail
# Exact published reMarkable software/SDK pair. Never substitute a different
# model sysroot even when the CPU architecture is identical.
model=${1:?model required (rm1, rm2, ferrari, chiappa, tatsu)}
sdk_root=${2:?installed official SDK path required}
out=${3:?out-of-tree build directory required}
case "$model" in rm1|rm2|ferrari|chiappa|tatsu) ;; *) echo 'Unknown model' >&2; exit 2;; esac
[[ $(uname -m) == x86_64 ]] || { echo 'Use the x86_64 SDK host' >&2; exit 2; }
sdk_root=$(realpath "$sdk_root"); out=$(realpath -m "$out")
source_dir=$(cd "$(dirname "$0")/.." && pwd)
[[ "$out" != "$source_dir"* ]] || { echo 'Use an isolated build directory' >&2; exit 2; }
mapfile -t envs < <(find "$sdk_root" -maxdepth 1 -type f -name 'environment-setup-*')
[[ ${#envs[@]} == 1 ]] || { echo 'Expected one environment setup script' >&2; exit 2; }
grep -q '^.*6\.0\.112' "$sdk_root"/version-* || { echo 'Unexpected SDK version' >&2; exit 2; }
# The SDK buildinfo contains the target machine; reject accidental cross-use.
python3 - "$source_dir/tools/targets.json" "$sdk_root/.som-sdk-target.json" "$model" <<'PYSDK'
import json, sys
cfg=json.load(open(sys.argv[1])); actual=json.load(open(sys.argv[2])); model=sys.argv[3]
assert actual=={"model":model,"sha256":cfg["targets"][model]["sha256"],"sdk":cfg["sdk"]}, "SDK model/hash mismatch"
PYSDK
# Yocto expects initial environment variables to be unset.
set +u
source "${envs[0]}"
set -u
cmake -S "$source_dir" -B "$out" -DCMAKE_BUILD_TYPE=Release -DSOM_DRIVE_CLIENT="${SOM_DRIVE_CLIENT:-}"
cmake --build "$out" --parallel "${JOBS:-2}"
file "$out/som-notebooks"
if [[ -n "${SOM_DRIVE_CLIENT:-}" ]]; then python3 "$source_dir/tools/drive-client.py" --inside "$out/som-notebooks" "$SOM_DRIVE_CLIENT"; fi
# Bind the resulting executable to the independently verified SDK identity,
# so packaging an ARM64 (or ARMHF) binary under a different model name fails.
python3 - "$source_dir/tools/targets.json" "$model" "$out" <<'PYBUILD'
import hashlib, json, pathlib, sys
cfg=json.load(open(sys.argv[1])); model=sys.argv[2]; out=pathlib.Path(sys.argv[3])
with (out/"som-notebooks").open("rb") as f:
    digest=hashlib.file_digest(f,"sha256").hexdigest()
(out/"som-build-target.json").write_text(json.dumps({"model":model,"sdk":cfg["sdk"],"software":cfg["software"],"sdkSha256":cfg["targets"][model]["sha256"],"binarySha256":digest},indent=2))
PYBUILD
