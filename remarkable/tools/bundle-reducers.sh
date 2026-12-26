#!/usr/bin/env bash
set -euo pipefail
source_dir=$(cd "$(dirname "$0")/.." && pwd)
output=$(realpath -m "$1")
mkdir -p "$(dirname "$output")"
temp="$output.js"
if [[ -n "${ESBUILD_BIN:-}" ]]; then
  [[ "$("$ESBUILD_BIN" --version)" == 0.25.12 ]] || { echo "Wrong esbuild version" >&2; exit 2; }
  "$ESBUILD_BIN" "$source_dir/shared/reducers.mjs" --bundle --format=iife --global-name=SoMShared --target=es2017 --platform=neutral --define:URL=SoMUrl --log-override:empty-import-meta=silent --outfile="$temp"
else
  npm --cache "$(dirname "$output")/.npm-cache" exec --yes --package=esbuild@0.25.12 -- esbuild "$source_dir/shared/reducers.mjs" --bundle --format=iife --global-name=SoMShared --target=es2017 --platform=neutral --define:URL=SoMUrl --log-override:empty-import-meta=silent --outfile="$temp"
fi
python3 - "$source_dir/shared/runtime.js" "$temp" "$output" <<'PY'
import pathlib, sys
text = pathlib.Path(sys.argv[1]).read_text() + "\n" + pathlib.Path(sys.argv[2]).read_text()
delim = "SOM_JS_SRC"
assert f'){delim}"' not in text
output = pathlib.Path(sys.argv[3])
body = f'#pragma once\nstatic constexpr const char SoMReducersSource[] = R"{delim}({text}){delim}";\n'
if not output.exists() or output.read_text()!=body:
    output.write_text(body)
PY
rm -f "$temp"
