#!/usr/bin/env bash
set -euo pipefail
# Runs, not merely cross-compiles, the pure QtCore tests using the x86_64
# host libraries shipped with the exact SDK. No physical-device claim.
sdk=$(realpath "$1")
out=$(realpath -m "$2");mkdir -p "$out"
root=$(cd "$(dirname "$0")/.." && pwd)
host="$sdk/sysroots/x86_64-codexsdk-linux"
g++ -std=c++17 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$root/src" \
 "$root/tests/wire.cpp" "$root/src/wire.cpp" -L"$host/usr/lib" -lQt6Core -lz -Wl,--allow-shlib-undefined -o "$out/wire-test"
"$host/usr/libexec/moc" "$root/src/workspace.h" -o "$out/moc_workspace.cpp"
g++ -std=c++17 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$root/src" \
 "$root/tests/workspace.cpp" "$root/src/workspace.cpp" "$root/src/wire.cpp" "$out/moc_workspace.cpp" -L"$host/usr/lib" -lQt6Core -lz -Wl,--allow-shlib-undefined -o "$out/workspace-test"
loader="$host/lib/ld-linux-x86-64.so.2"
lib="$host/lib:$host/usr/lib"
node "$root/tests/interoperability.mjs" generate "$out/shared.wink"
"$loader" --library-path "$lib" "$out/wire-test" "$out/shared.wink" "$out/roundtrip.wink"
node "$root/tests/interoperability.mjs" verify "$out/roundtrip.wink"
"$loader" --library-path "$lib" "$out/workspace-test"
