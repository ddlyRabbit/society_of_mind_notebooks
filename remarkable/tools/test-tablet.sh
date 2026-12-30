#!/usr/bin/env bash
set -euo pipefail
# Starts the exact program that is packaged, and its tests, with the libraries of that tablet's own software, on an emulated
# processor. Those libraries differ from Qt on a computer: they have no accessibility, for one, and a screen that names it
# does not load. The paper screen, the Marker and the touch panel are not part of this. Only a tablet shows those.
# test-tablet.sh <model> <installed SDK> <build directory>
model=${1:?model};sdk=$(realpath "$2");build=$(realpath "$3")
root=$(cd "$(dirname "$0")/.." && pwd)
case "$model" in rm1|rm2) cpu=arm;; ferrari|chiappa|tatsu) cpu=aarch64;; *) echo 'Unknown model' >&2; exit 2;; esac
python3 - "$sdk/.som-sdk-target.json" "$model" <<'PY'
import json, sys
assert json.load(open(sys.argv[1]))["model"] == sys.argv[2], "SDK is for another model"
PY
system=$(find "$sdk/sysroots" -mindepth 1 -maxdepth 1 -type d -name '*remarkable-linux*' -print -quit)
export QEMU=${QEMU:-qemu-$cpu-static}
home=$(mktemp -d);trap 'rm -rf "$home"' EXIT
on_tablet() {
  local limit=$1;shift
  mkdir -p "$home/$(basename "$1")"
  timeout "$limit" "$QEMU" -L "$system" -E LD_LIBRARY_PATH="$system/lib:$system/usr/lib" -E QT_PLUGIN_PATH="$system/usr/lib/plugins" \
    -E QML_IMPORT_PATH="$system/usr/lib/qml" -E QT_QPA_PLATFORM=offscreen -E QT_QUICK_BACKEND=software -E LC_ALL=C.UTF-8 \
    -E HOME="$home/$(basename "$1")" -E XDG_DATA_HOME= -E XDG_CONFIG_HOME= "$@"
}
log="$home/start.log"
if ! on_tablet 180 "$build/som-notebooks" --check-start >"$log" 2>&1 || grep -E 'failed to load|unavailable|Non-existent|ReferenceError|TypeError' "$log"; then
  cat "$log";echo "::error::Notebooks does not start with the software of $model" >&2;exit 1
fi
echo "Notebooks starts with the software of $model."
on_tablet 300 "$build/typed-text-test" "$root/../web/fonts"
on_tablet 180 "$build/space-test"
on_tablet 300 "$build/open-next-test" "$root/qml/Main.qml"
on_tablet 300 "$build/meeting-place-test" "$root/qml/Main.qml"
