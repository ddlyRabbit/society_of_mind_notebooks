#!/usr/bin/env bash
set -euo pipefail
# Run real host-native shared reducer, WINK, folder lock and PDFium tests.
# The host PDFium wheel is a test-only dependency, not a tablet runtime.
sdk=$(realpath "$1")
out=$(realpath -m "$2");mkdir -p "$out"
root=$(cd "$(dirname "$0")/.." && pwd)
host="$sdk/sysroots/x86_64-codexsdk-linux"
target=$(find "$sdk/sysroots" -mindepth 1 -maxdepth 1 -type d -name '*remarkable-linux*' -print -quit)
[[ -f "$target/usr/include/fpdfview.h" ]]
mkdir -p "$out/pdfium-headers"; cp "$target"/usr/include/fpdf*.h "$out/pdfium-headers/"
if [[ -z "${PDFIUM_HOST_LIB:-}" ]]; then
 python3 -m pip install --no-cache-dir --target "$out/pdfium" pypdfium2==4.30.0
 PDFIUM_HOST_LIB="$out/pdfium/pypdfium2_raw/libpdfium.so"
fi
PDFIUM_HOST_LIB=$(realpath "$PDFIUM_HOST_LIB")
lib="$host/lib:$host/usr/lib:$(dirname "$PDFIUM_HOST_LIB")"
loader="$host/lib/ld-linux-x86-64.so.2"
flags=(-std=c++17 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$host/usr/include/QtGui" -I"$host/usr/include/QtQml" -I"$host/usr/include/QtNetwork" -I"$out/pdfium-headers" -I"$root/src" -I"$out")
libs=(-L"$host/usr/lib" -lQt6Core -lQt6Qml -lQt6Gui -lQt6Network -lz "$PDFIUM_HOST_LIB" -Wl,--allow-shlib-undefined)
bash "$root/tools/bundle-reducers.sh" "$out/reducers_bundle.h"
"$host/usr/libexec/moc" "$root/src/workspace.h" -o "$out/moc_workspace.cpp"
"$host/usr/libexec/moc" "$root/src/reducer.h" -o "$out/moc_reducer.cpp"
g++ "${flags[@]}" "$root/tests/wire.cpp" "$root/src/wire.cpp" "${libs[@]}" -o "$out/wire-test"
g++ "${flags[@]}" "$root/tests/reducers.cpp" "$root/src/reducer.cpp" "$out/moc_reducer.cpp" "${libs[@]}" -o "$out/reducer-test"
g++ "${flags[@]}" "$root/tests/workspace.cpp" "$root/src/workspace.cpp" "$root/src/wire.cpp" "$root/src/reducer.cpp" "$root/src/pdf.cpp" "$root/src/pagepaint.cpp" "$out/moc_workspace.cpp" "$out/moc_reducer.cpp" "${libs[@]}" -o "$out/workspace-test"
g++ "${flags[@]}" "$root/tests/pdf-test.cpp" "$root/src/pdf.cpp" "${libs[@]}" -o "$out/pdf-test"
node "$root/tests/interoperability.mjs" generate "$out/shared.wink"
"$loader" --library-path "$lib" "$out/wire-test" "$out/shared.wink" "$out/roundtrip.wink"
node "$root/tests/interoperability.mjs" verify "$out/roundtrip.wink"
node "$root/tests/reducer-fixtures.mjs" generate "$out/reducer-fixtures.json"
"$loader" --library-path "$lib" "$out/reducer-test" "$out/reducer-fixtures.json" "$out/reducer-native.json"
node "$root/tests/reducer-fixtures.mjs" verify "$out/reducer-native.json"
python3 "$root/tests/pdf-fixture.py" "$out/original.pdf"
"$loader" --library-path "$lib" "$out/pdf-test" "$out/original.pdf"
"$loader" --library-path "$lib" "$out/workspace-test" "$out/original.pdf"
